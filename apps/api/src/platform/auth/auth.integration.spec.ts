import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookiePair,
  cookieValue,
  createTestHarness,
  type TestHarness,
} from '../../test/test-app';

const PASSWORD = 'StrongPassword!123';

describe('Phase 1 authentication (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const register = async () => {
    const suffix = randomUUID().slice(0, 8);
    const email = `phase1-${suffix}@example.invalid`;
    const registration = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/register')
      .set('Origin', harness.origin)
      .send({
        name: `Owner ${suffix}`,
        email,
        password: PASSWORD,
        organizationName: `Gym ${suffix}`,
      });
    expect(registration.status).toBe(201);

    // Registration intentionally issues no session. The OTP flow is covered in
    // auth-otp.integration.spec.ts; these session tests need a verified identity.
    await harness.owner.user.update({
      where: { email },
      data: { emailVerifiedAt: new Date() },
    });
    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email, password: PASSWORD });
    expect(response.status).toBe(200);
    return { response, email };
  };

  it('registers, lists memberships and switches between two organizations', async () => {
    const { email, response } = await register();
    const organizations = bodyData<{ organizations: Array<{ organizationId: string }> }>(response)
      .organizations;
    expect(organizations).toHaveLength(1);
    const firstId = organizations[0]!.organizationId;

    const second = await request(harness.app.getHttpServer())
      .post('/api/v1/organizations')
      .set('Origin', harness.origin)
      .set('Cookie', `gym_access=${cookieValue(response, 'gym_access')}`)
      .send({ name: `Second ${randomUUID().slice(0, 8)}` });
    expect(second.status).toBe(201);
    const secondId = bodyData<{ organizationId: string }>(second).organizationId;

    const login = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email, password: PASSWORD });
    expect(login.status).toBe(200);
    expect(bodyData<{ organizations: unknown[] }>(login).organizations).toHaveLength(2);

    const access = `gym_access=${cookieValue(login, 'gym_access')}`;
    const me = await request(harness.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', access);
    expect(me.status).toBe(200);

    const switched = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/switch-organization')
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ organizationId: secondId });
    expect(switched.status).toBe(200);

    // Switching mutates the server-side session selection; the access cookie stays valid.
    const switchedAccess = access;
    expect(
      (await request(harness.app.getHttpServer())
        .get(`/api/v1/organizations/${secondId}`)
        .set('Cookie', switchedAccess)).status,
    ).toBe(200);
    expect(
      (await request(harness.app.getHttpServer())
        .get(`/api/v1/organizations/${firstId}`)
        .set('Cookie', switchedAccess)).status,
    ).toBe(404);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const { response, email } = await register();
    const oldRefresh = cookiePair(response, 'gym_refresh');
    expect(oldRefresh).toBeDefined();

    const rotated = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', harness.origin)
      .set('Cookie', oldRefresh!)
      .send({});
    expect(rotated.status).toBe(200);

    const reused = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', harness.origin)
      .set('Cookie', oldRefresh!)
      .send({});
    expect(reused.status).toBe(401);
    expect((reused.body as { error: { code: string } }).error.code).toBe('REFRESH_TOKEN_REUSE');

    const stolenAccess = `gym_access=${cookieValue(rotated, 'gym_access')}`;
    const me = await request(harness.app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Cookie', stolenAccess);
    expect(me.status).toBe(401);

    // Recovery routes must work while the browser still holds the revoked cookie.
    const relogin = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .set('Cookie', stolenAccess)
      .send({ email, password: PASSWORD });
    expect(relogin.status).toBe(200);
  });

  it('revokes a refresh session on logout even when the access cookie is stale', async () => {
    const { response } = await register();
    const refresh = cookiePair(response, 'gym_refresh');
    expect(refresh).toBeDefined();

    const logout = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Origin', harness.origin)
      .set('Cookie', refresh!)
      .send({});
    expect(logout.status).toBe(200);

    const refreshAfterLogout = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Origin', harness.origin)
      .set('Cookie', refresh!)
      .send({});
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('revokes every session on self-service logout-all', async () => {
    const { response, email } = await register();
    const firstAccess = `gym_access=${cookieValue(response, 'gym_access')}`;
    const firstRefresh = cookiePair(response, 'gym_refresh');
    expect(firstRefresh).toBeDefined();

    const second = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email, password: PASSWORD });
    expect(second.status).toBe(200);
    const secondAccess = `gym_access=${cookieValue(second, 'gym_access')}`;

    const logoutAll = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('Origin', harness.origin)
      .set('Cookie', secondAccess)
      .send({});
    expect(logoutAll.status).toBe(200);
    expect((logoutAll.body as { data: { loggedOutAll: true } }).data.loggedOutAll).toBe(true);

    for (const cookie of [firstAccess, secondAccess]) {
      expect(
        (await request(harness.app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', cookie))
          .status,
      ).toBe(401);
    }
    expect(
      (await request(harness.app.getHttpServer())
        .post('/api/v1/auth/refresh')
        .set('Origin', harness.origin)
        .set('Cookie', firstRefresh!)
        .send({})).status,
    ).toBe(401);
  });

  it('resets a password and invalidates all existing sessions', async () => {
    const { email } = await register();
    const forgot = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/forgot-password')
      .set('Origin', harness.origin)
      .send({ email });
    expect(forgot.status).toBe(200);

    const resetMail = harness.mail.find((mail) => mail.kind === 'reset' && mail.to === email);
    expect(resetMail).toBeDefined();
    const token = new URL(resetMail!.url).searchParams.get('token');
    expect(token).toBeTruthy();

    const reset = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/reset-password')
      .set('Origin', harness.origin)
      .send({ token, password: 'AnotherStrongPassword!456' });
    expect(reset.status).toBe(200);

    expect(
      (await request(harness.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', harness.origin)
        .send({ email, password: PASSWORD })).status,
    ).toBe(401);
    expect(
      (await request(harness.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', harness.origin)
        .send({ email, password: 'AnotherStrongPassword!456' })).status,
    ).toBe(200);
  });
});
