import type { AuditService } from '../audit/audit.service';
import type { RedisService } from '../cache/redis.service';
import type { AppConfigService } from '../config/config.service';
import type { PrismaService } from '../database/prisma.service';
import type { MailService } from '../mail/mail.service';
import { tokenHash } from './auth.tokens';
import { OtpService, type OtpChallengeRecord } from './otp.service';
import type { WhatsAppAuthClient } from './whatsapp-auth.client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const EMAIL = 'alice@example.invalid';
const INPUT = {
  purpose: 'LOGIN' as const,
  channel: 'EMAIL' as const,
  audience: 'USER' as const,
  contact: EMAIL,
  ip: '127.0.0.1',
  requestId: 'req-otp-1',
};

/** Minimal in-memory Redis stand-in: only the commands OtpService uses. */
class FakeRedis {
  private readonly entries = new Map<string, { value: string; expiresAt: number | null }>();

  async get(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, _mode?: string, seconds?: number): Promise<string> {
    this.entries.set(key, {
      value,
      expiresAt: typeof seconds === 'number' ? Date.now() + seconds * 1000 : null,
    });
    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) if (this.entries.delete(key)) removed += 1;
    return removed;
  }

  async incr(key: string): Promise<number> {
    const current = Number((await this.get(key)) ?? '0') + 1;
    const existing = this.entries.get(key);
    await this.set(key, String(current));
    if (existing?.expiresAt !== undefined && existing.expiresAt !== null) {
      this.entries.get(key)!.expiresAt = existing.expiresAt;
    }
    return current;
  }

  async expire(key: string, seconds: number): Promise<number> {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    entry.expiresAt = Date.now() + seconds * 1000;
    return 1;
  }

  keys(): string[] {
    return [...this.entries.keys()];
  }

  snapshot(): Map<string, string> {
    const values = new Map<string, string>();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt === null || entry.expiresAt > Date.now()) values.set(key, entry.value);
    }
    return values;
  }
}

function createHarness(userExists = true) {
  const redis = new FakeRedis();
  const audit = { write: vi.fn(async (_entry: unknown) => undefined) };
  const mail = { sendEmailOtp: vi.fn(async (_to: string, _code: string, _purpose: string) => undefined) };
  const whatsapp = { sendOtp: vi.fn(async (_phone: string, _code: string) => undefined) };
  const prisma = {
    user: {
      findUnique: vi.fn(async () => (userExists ? { id: USER_ID } : null)),
      findFirst: vi.fn(async () => (userExists ? { id: USER_ID } : null)),
    },
  };
  const config = {
    values: {
      OTP_SECRET: 'test-only-otp-secret-0123456789',
      SESSION_SECRET: 'test-only-session-secret-0123456789',
      OTP_TTL_SECONDS: 300,
      OTP_MAX_ATTEMPTS: 5,
      OTP_RESEND_COOLDOWN_SECONDS: 60,
    },
  } as unknown as AppConfigService;
  const service = new OtpService(
    prisma as unknown as PrismaService,
    { client: redis } as unknown as RedisService,
    audit as unknown as AuditService,
    mail as unknown as MailService,
    whatsapp as unknown as WhatsAppAuthClient,
    config,
  );
  return { service, redis, audit, mail, whatsapp };
}

const lastCode = (mail: ReturnType<typeof createHarness>['mail']): string => {
  const calls = mail.sendEmailOtp.mock.calls;
  return calls[calls.length - 1]![1];
};

const errorCode = (error: unknown): string | undefined =>
  (error as { response?: { code?: string } }).response?.code;

const wrongCode = (code: string): string => (code === '000000' ? '111111' : '000000');

describe('OtpService (in-memory Redis, mocked audit/mail)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores only HMAC hashes and opaque challenge hashes in Redis', async () => {
    const h = createHarness();
    const challenge = await h.service.request(INPUT);
    const code = lastCode(h.mail);
    const challengeHash = tokenHash(challenge.challengeId);
    const raw = await h.redis.get(`otp:challenge:${challengeHash}`);

    expect(raw).toBeTruthy();
    const record = JSON.parse(raw!) as OtpChallengeRecord;
    expect(record.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.codeHash).not.toBe(code);
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(record).toMatchObject({
      purpose: 'LOGIN',
      channel: 'EMAIL',
      audience: 'USER',
      contact: EMAIL,
      userId: USER_ID,
      attempts: 0,
      consumedAt: null,
      dummy: false,
    });
    expect(record.destinationMasked).not.toContain(EMAIL);
    expect(record.destinationMasked).toContain('***');

    for (const value of h.redis.snapshot().values()) expect(value).not.toContain(code);
    expect(h.redis.keys().join(' ')).not.toContain(challenge.challengeId);
    expect(await h.redis.get(`otp:recipient:LOGIN:EMAIL:${record.recipientHash}`)).toBe(challengeHash);
    expect(await h.redis.get(`otp:resend:${record.recipientHash}`)).toBe(challengeHash);
    expect(await h.redis.get(`otp:rate:${record.recipientHash}:127.0.0.1`)).toBe('1');
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.requested' }));
  });

  it('consumes a challenge once and reports a second verification as used', async () => {
    const h = createHarness();
    const challenge = await h.service.request(INPUT);
    const code = lastCode(h.mail);

    const result = await h.service.verify(challenge.challengeId, code, INPUT.ip);
    expect(result.verified).toBe(true);
    expect(result.userId).toBe(USER_ID);

    await expect(h.service.verify(challenge.challengeId, code, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_ALREADY_USED' },
    });
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.verified' }));
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.failed' }));
  });

  it('rejects an expired challenge before accepting its code', async () => {
    const h = createHarness();
    const challenge = await h.service.request(INPUT);
    const code = lastCode(h.mail);
    const key = `otp:challenge:${tokenHash(challenge.challengeId)}`;
    const raw = await h.redis.get(key);

    // Keep the Redis key alive but move the logical expiry into the past.
    await h.redis.set(key, raw!, 'EX', 900);
    vi.advanceTimersByTime(301_000);

    await expect(h.service.verify(challenge.challengeId, code, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_EXPIRED' },
    });
    expect(await h.redis.get(key)).toBeNull();
  });

  it('allows at most five failed verification attempts', async () => {
    const h = createHarness();
    const challenge = await h.service.request(INPUT);
    const code = lastCode(h.mail);
    const bad = wrongCode(code);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await expect(h.service.verify(challenge.challengeId, bad, INPUT.ip)).rejects.toMatchObject({
        response: { code: 'OTP_INVALID' },
      });
      const record = JSON.parse(
        (await h.redis.get(`otp:challenge:${tokenHash(challenge.challengeId)}`))!,
      ) as OtpChallengeRecord;
      expect(record.attempts).toBe(attempt);
      expect(record.codeHash).not.toContain(code);
    }
    await expect(h.service.verify(challenge.challengeId, bad, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_TOO_MANY_ATTEMPTS' },
    });
    await expect(h.service.verify(challenge.challengeId, code, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_INVALID' },
    });
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.failed' }));
  });

  it('enforces the resend cooldown and rotates the code on a permitted resend', async () => {
    const h = createHarness();
    const first = await h.service.request(INPUT);
    const firstCode = lastCode(h.mail);

    await expect(h.service.resend(first.challengeId, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_RESEND_COOLDOWN' },
    });
    expect(h.mail.sendEmailOtp).toHaveBeenCalledTimes(1);
    expect(h.audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.otp.rate_limited' }),
    );

    vi.advanceTimersByTime(61_000);
    const resent = await h.service.resend(first.challengeId, INPUT.ip);
    expect(resent.challengeId).toBe(first.challengeId);
    expect(h.mail.sendEmailOtp).toHaveBeenCalledTimes(2);
    const secondCode = lastCode(h.mail);

    await expect(h.service.verify(first.challengeId, firstCode, INPUT.ip)).rejects.toMatchObject({
      response: { code: 'OTP_INVALID' },
    });
    await expect(h.service.verify(first.challengeId, secondCode, INPUT.ip)).resolves.toMatchObject({
      verified: true,
    });
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.resent' }));
  });

  it('limits sends to five per recipient and IP in fifteen minutes', async () => {
    const h = createHarness();
    for (let send = 0; send < 5; send += 1) {
      vi.advanceTimersByTime(61_000);
      await h.service.request(INPUT);
    }
    vi.advanceTimersByTime(61_000);
    const blocked = await h.service.request(INPUT).catch((error: unknown) => error);
    expect(errorCode(blocked)).toBe('RATE_LIMITED');
    expect(h.mail.sendEmailOtp).toHaveBeenCalledTimes(5);
    expect(h.audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'auth.otp.rate_limited' }),
    );
  });

  it('creates a non-delivering but structurally identical challenge for unknown recipients', async () => {
    const h = createHarness(false);
    const challenge = await h.service.request(INPUT);
    const record = JSON.parse(
      (await h.redis.get(`otp:challenge:${tokenHash(challenge.challengeId)}`))!,
    ) as OtpChallengeRecord;

    expect(record.dummy).toBe(true);
    expect(record.userId).toBeNull();
    expect(record.destinationMasked).toContain('***');
    expect(challenge.destinationMasked).toBe(record.destinationMasked);
    expect(h.mail.sendEmailOtp).not.toHaveBeenCalled();
    expect(h.audit.write).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.otp.requested' }));
    await expect(
      h.service.verify(challenge.challengeId, '123456', INPUT.ip),
    ).rejects.toMatchObject({ response: { code: 'OTP_INVALID' } });
  });
});
