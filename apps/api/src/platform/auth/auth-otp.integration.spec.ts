import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type TestHarness,
} from '../../test/test-app';

const http = (harness: TestHarness) => request(harness.app.getHttpServer());

const errorCode = (response: Response): string | undefined =>
  (response.body as { error?: { code?: string } }).error?.code;

interface RegistrationBody {
  user: { id: string; email: string };
  organizations: Array<{ organizationId: string }>;
  verification: {
    challengeId: string;
    maskedDestination: string;
    expiresAt: string;
    resendAt: string;
    channel: 'EMAIL';
  };
  whatsappVerification: { skipped: boolean; challengeId?: string };
}

const register = async (harness: TestHarness, label: string, whatsappNumber?: string) => {
  const suffix = randomUUID().slice(0, 8);
  const email = `${label}-${suffix}@example.invalid`;
  const response = await http(harness)
    .post('/api/v1/auth/register')
    .set('Origin', harness.origin)
    .send({
      name: `${label} ${suffix}`,
      email,
      password: TEST_PASSWORD,
      organizationName: `${label} Gym ${suffix}`,
      ...(whatsappNumber !== undefined ? { whatsappNumber } : {}),
    });
  expect(response.status).toBe(201);
  expect(cookieValue(response, 'gym_access')).toBeUndefined();
  expect(cookieValue(response, 'gym_refresh')).toBeUndefined();
  return { email, response, body: bodyData<RegistrationBody>(response) };
};

const otpCode = (harness: TestHarness, to: string): string => {
  const matches = harness.mail.filter(
    (entry) => entry.kind === 'otp' && entry.to.toLowerCase() === to.toLowerCase(),
  );
  const code = matches[matches.length - 1]?.code;
  expect(code).toMatch(/^[0-9]{6}$/);
  return code!;
};

const verifyOtp = (
  harness: TestHarness,
  challengeId: string,
  code: string,
  extra: Record<string, string> = {},
) =>
  http(harness)
    .post('/api/v1/auth/otp/verify')
    .set('Origin', harness.origin)
    .send({ challengeId, code, ...extra });

const login = (harness: TestHarness, email: string, password = TEST_PASSWORD) =>
  http(harness)
    .post('/api/v1/auth/login')
    .set('Origin', harness.origin)
    .send({ email, password });

const markVerified = (harness: TestHarness, email: string) =>
  harness.owner.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });

/** Registration starts an email challenge, so login tests need a fresh throttle window. */
const clearOtpThrottles = async (harness: TestHarness): Promise<void> => {
  const redis = harness.redis;
  if (!redis) throw new Error('OTP throttle reset requires the shared test harness');
  for (const pattern of ['otp:resend:*', 'otp:rate:*']) {
    const keys = await redis.client.keys(pattern);
    if (keys.length) await redis.client.del(...keys);
  }
};

describe('OTP-backed authentication (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('rejects unverified password login, then unlocks it with the email OTP', async () => {
    const { email, body } = await register(harness, 'otp-verify');

    const blocked = await login(harness, email);
    expect(blocked.status).toBe(403);
    expect(errorCode(blocked)).toBe('EMAIL_VERIFICATION_REQUIRED');

    expect(body.verification.channel).toBe('EMAIL');
    expect(body.verification.maskedDestination).toContain('***');
    expect(Date.parse(body.verification.expiresAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(body.verification.resendAt)).toBeGreaterThan(Date.now());

    const verified = await verifyOtp(harness, body.verification.challengeId, otpCode(harness, email));
    expect(verified.status).toBe(200);

    const unlocked = await login(harness, email);
    expect(unlocked.status).toBe(200);
    expect(cookieValue(unlocked, 'gym_access')).toBeTruthy();
  });

  it('issues a normal staff session from a passwordless email OTP', async () => {
    const { email } = await register(harness, 'otp-login');
    await markVerified(harness, email);
    await clearOtpThrottles(harness);

    const requested = await http(harness)
      .post('/api/v1/auth/otp/request')
      .set('Origin', harness.origin)
      .send({ audience: 'STAFF', channel: 'EMAIL', purpose: 'PASSWORDLESS_LOGIN', email });
    expect(requested.status).toBe(200);
    const challenge = bodyData<{ challengeId: string; maskedDestination: string; resendAt: string }>(
      requested,
    );
    expect(challenge.maskedDestination).toContain('***');
    expect(challenge.resendAt).toBeTruthy();

    const verified = await verifyOtp(harness, challenge.challengeId, otpCode(harness, email));
    expect(verified.status).toBe(200);
    const access = cookieValue(verified, 'gym_access');
    expect(access).toBeTruthy();

    const me = await http(harness)
      .get('/api/v1/auth/me')
      .set('Cookie', `gym_access=${access}`);
    expect(me.status).toBe(200);
    expect(bodyData<{ user: { email: string } }>(me).user.email).toBe(email);
  });

  it('increments attempts on a wrong code, rejects the fifth and keeps codes single-use', async () => {
    const { email } = await register(harness, 'otp-attempts');
    await markVerified(harness, email);
    await clearOtpThrottles(harness);
    const requested = await http(harness)
      .post('/api/v1/auth/otp/request')
      .set('Origin', harness.origin)
      .send({ audience: 'STAFF', channel: 'EMAIL', purpose: 'PASSWORDLESS_LOGIN', email });
    expect(requested.status).toBe(200);
    const { challengeId } = bodyData<{ challengeId: string }>(requested);
    const code = otpCode(harness, email);
    const bad = String((Number(code) + 1) % 1_000_000).padStart(6, '0');

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await verifyOtp(harness, challengeId, bad);
      expect(response.status).toBe(400);
      expect(errorCode(response)).toBe('OTP_INVALID');
    }
    const fifth = await verifyOtp(harness, challengeId, bad);
    expect(fifth.status).toBe(400);
    expect(errorCode(fifth)).toBe('OTP_TOO_MANY_ATTEMPTS');
    const correctAfterLockout = await verifyOtp(harness, challengeId, code);
    expect(errorCode(correctAfterLockout)).toBe('OTP_INVALID');

    const single = await register(harness, 'otp-single');
    const first = await verifyOtp(
      harness,
      single.body.verification.challengeId,
      otpCode(harness, single.email),
    );
    expect(first.status).toBe(200);
    const replay = await verifyOtp(
      harness,
      single.body.verification.challengeId,
      otpCode(harness, single.email),
    );
    expect(replay.status).toBe(400);
    expect(errorCode(replay)).toBe('OTP_ALREADY_USED');
  });

  it('enforces the resend cooldown immediately after a challenge is issued', async () => {
    const { body } = await register(harness, 'otp-cooldown');
    const resent = await http(harness)
      .post('/api/v1/auth/otp/resend')
      .set('Origin', harness.origin)
      .send({ challengeId: body.verification.challengeId });
    expect(resent.status).toBe(429);
    expect(errorCode(resent)).toBe('OTP_RESEND_COOLDOWN');
  });

  it('registers with WhatsApp skipped when the provider is unavailable', async () => {
    const whatsappNumber = `+1555${randomUUID().replace(/[^0-9]/g, '').slice(0, 7)}`;
    const { email, body } = await register(harness, 'otp-wa-skip', whatsappNumber);
    expect(body.whatsappVerification).toEqual({ skipped: true });
    expect(body.verification.channel).toBe('EMAIL');

    const stored = await harness.owner.user.findUnique({
      where: { email },
      select: { whatsappNumber: true, emailVerifiedAt: true },
    });
    expect(stored?.whatsappNumber).toBe(whatsappNumber);
    expect(stored?.emailVerifiedAt).toBeNull();

    const verified = await verifyOtp(harness, body.verification.challengeId, otpCode(harness, email));
    expect(verified.status).toBe(200);
    expect((await login(harness, email)).status).toBe(200);
  });

  it('rejects member WhatsApp login when the number was never verified', async () => {
    const owner = await registerOwner(harness, 'otp-member-wa');
    const phone = `+1666${randomUUID().replace(/[^0-9]/g, '').slice(0, 7)}`;
    await harness.owner.member.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        memberCode: `WA-${randomUUID().slice(0, 8)}`,
        name: 'Unverified WhatsApp member',
        phone,
        whatsappNumber: phone,
        email: `wa-member-${randomUUID().slice(0, 8)}@example.invalid`,
        status: 'ACTIVE',
      },
    });

    const requested = await http(harness)
      .post('/api/v1/member/auth/otp/request')
      .set('Origin', harness.origin)
      .send({
        audience: 'MEMBER',
        channel: 'WHATSAPP',
        purpose: 'WHATSAPP_LOGIN',
        whatsappNumber: phone,
      });
    expect(requested.status).toBe(403);
    expect(errorCode(requested)).toBe('WHATSAPP_NUMBER_NOT_VERIFIED');
  });
});
