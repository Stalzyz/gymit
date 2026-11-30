import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookiePair,
  cookieValue,
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';

const http = (harness: TestHarness) => request(harness.app.getHttpServer());
const errorCode = (response: Response): string =>
  (response.body as { error: { code: string } }).error.code;
const staffCookie = (owner: RegisteredOwner): string =>
  cookiePair(owner.response, 'gym_access') ?? '';
const memberCookies = (response: Response): string =>
  [
    cookiePair(response, 'gym_member_access'),
    cookiePair(response, 'gym_member_refresh'),
  ].filter((value): value is string => value !== undefined).join('; ');

interface MemberView {
  id: string;
  memberCode: string;
  email?: string;
}

interface MemberSession {
  member: { id: string; memberCode: string };
  organization: { id: string; name: string; slug: string };
}

interface QrToken {
  token: string;
  expiresAt: string;
}

interface DeviceView {
  id: string;
  platform: string;
}

describe('Phase 7 member portal (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const outlet = async (ownerCookie: string): Promise<string> => {
    const response = await http(harness).get('/api/v1/outlets').set('Cookie', ownerCookie);
    expect(response.status).toBe(200);
    return bodyData<Array<{ id: string }>>(response)[0]!.id;
  };

  const member = async (
    ownerCookie: string,
    outletId: string,
    email: string,
    index: number,
  ): Promise<MemberView> => {
    const response = await http(harness)
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({
        memberCode: `P7-${randomUUID().slice(0, 6)}-${index}`,
        name: `Portal Member ${index}`,
        email,
        phone: '+919999999999',
        outletId,
      });
    expect(response.status).toBe(201);
    return bodyData<MemberView>(response);
  };

  const invite = async (ownerCookie: string, memberId: string, email: string): Promise<string> => {
    const response = await http(harness)
      .post('/api/v1/member-invitations')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ memberId, email });
    expect(response.status).toBe(201);
    const message = [...harness.mail].reverse().find(
      (item) => item.kind === 'member-invitation' && item.to === email,
    );
    expect(message).toBeDefined();
    const token = new URL(message!.url).searchParams.get('token');
    expect(token).toBeTruthy();
    return token!;
  };

  const accept = async (token: string, password = TEST_PASSWORD): Promise<Response> =>
    http(harness)
      .post('/api/v1/member-invitations/accept')
      .set('Origin', harness.origin)
      .send({ token, password, name: 'Portal Member' });

  it('issues a distinct member-only session and keeps invitations single-use', async () => {
    const owner = await registerOwner(harness, 'portal-auth');
    const ownerCookie = staffCookie(owner);
    const outletId = await outlet(ownerCookie);
    const email = `p7-auth-${randomUUID().slice(0, 8)}@example.invalid`;
    const memberRow = await member(ownerCookie, outletId, email, 1);
    const token = await invite(ownerCookie, memberRow.id, email);

    const accepted = await accept(token);
    expect(accepted.status).toBe(200);
    expect(cookieValue(accepted, 'gym_member_access')).toBeTruthy();
    expect(cookieValue(accepted, 'gym_member_refresh')).toBeTruthy();
    expect(cookieValue(accepted, 'gym_access')).toBeUndefined();
    const cookies = memberCookies(accepted);

    const replay = await accept(token);
    expect(replay.status).toBe(400);
    expect(errorCode(replay)).toBe('MEMBER_INVITATION_INVALID');

    const me = await http(harness)
      .get('/api/v1/member/auth/me')
      .set('Cookie', cookies);
    expect(me.status).toBe(200);
    expect(bodyData<MemberSession>(me).member.id).toBe(memberRow.id);

    const refresh = await http(harness)
      .post('/api/v1/member/auth/refresh')
      .set('Origin', harness.origin)
      .set('Cookie', cookies);
    expect(refresh.status).toBe(200);
    expect(cookieValue(refresh, 'gym_member_access')).toBeTruthy();

    const staffOnMemberRoute = await http(harness)
      .get('/api/v1/member/profile')
      .set('Cookie', ownerCookie);
    expect(staffOnMemberRoute.status).toBe(401);
    expect(errorCode(staffOnMemberRoute)).toBe('MEMBER_AUTH_REQUIRED');

    const memberOnStaffRoute = await http(harness)
      .get('/api/v1/members')
      .set('Cookie', cookies);
    expect(memberOnStaffRoute.status).toBe(401);

    const login = await http(harness)
      .post('/api/v1/member/auth/login')
      .set('Origin', harness.origin)
      .send({ email, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    expect(bodyData<MemberSession>(login).member.id).toBe(memberRow.id);

    const logout = await http(harness)
      .post('/api/v1/member/auth/logout')
      .set('Origin', harness.origin)
      .set('Cookie', memberCookies(login));
    expect(logout.status).toBe(200);
    const afterLogout = await http(harness)
      .get('/api/v1/member/auth/me')
      .set('Cookie', memberCookies(login));
    expect(afterLogout.status).toBe(401);
  });

  it('derives every self-service read and write from the session, never from request fields', async () => {
    const owner = await registerOwner(harness, 'portal-scope');
    const ownerCookie = staffCookie(owner);
    const outletId = await outlet(ownerCookie);
    const emailA = `p7-a-${randomUUID().slice(0, 8)}@example.invalid`;
    const emailB = `p7-b-${randomUUID().slice(0, 8)}@example.invalid`;
    const memberA = await member(ownerCookie, outletId, emailA, 1);
    const memberB = await member(ownerCookie, outletId, emailB, 2);
    const cookieA = memberCookies(await accept(await invite(ownerCookie, memberA.id, emailA)));
    const cookieB = memberCookies(await accept(await invite(ownerCookie, memberB.id, emailB)));

    const profileA = await http(harness)
      .get(`/api/v1/member/profile?memberId=${memberB.id}&organizationId=${randomUUID()}`)
      .set('Cookie', cookieA)
      .set('X-Organization-Id', randomUUID());
    expect(profileA.status).toBe(200);
    expect(bodyData<{ id: string; organization: { id: string } }>(profileA).id).toBe(memberA.id);
    expect(bodyData<{ id: string; organization: { id: string } }>(profileA).organization.id).toBe(
      owner.organizationId,
    );

    const smuggled = await http(harness)
      .post('/api/v1/member/support')
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ subject: 'Hidden member', message: 'This must be rejected', memberId: memberB.id });
    expect(smuggled.status).toBe(400);

    const supportA = await http(harness)
      .post('/api/v1/member/support')
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ subject: 'Only mine A', message: 'Member A support request' });
    expect(supportA.status).toBe(201);
    const supportB = await http(harness)
      .post('/api/v1/member/support')
      .set('Origin', harness.origin)
      .set('Cookie', cookieB)
      .send({ subject: 'Only mine B', message: 'Member B support request' });
    expect(supportB.status).toBe(201);

    const listedSupport = await http(harness)
      .get('/api/v1/member/support')
      .set('Cookie', cookieA);
    expect(listedSupport.status).toBe(200);
    const supportRows = bodyData<Array<{ id: string; subject: string }>>(listedSupport);
    expect(supportRows.some((row) => row.id === bodyData<{ id: string }>(supportB).id)).toBe(false);
    expect(supportRows.every((row) => row.subject.includes('A'))).toBe(true);

    const deviceA = await http(harness)
      .post('/api/v1/member/devices')
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ platform: 'WEB', token: randomUUID() + randomUUID() });
    expect(deviceA.status).toBe(201);
    const deviceB = await http(harness)
      .post('/api/v1/member/devices')
      .set('Origin', harness.origin)
      .set('Cookie', cookieB)
      .send({ platform: 'ANDROID', token: randomUUID() + randomUUID() });
    expect(deviceB.status).toBe(201);

    const foreignRevoke = await http(harness)
      .delete(`/api/v1/member/devices/${bodyData<DeviceView>(deviceB).id}`)
      .set('Origin', harness.origin)
      .set('Cookie', cookieA);
    expect(foreignRevoke.status).toBe(404);
    expect(errorCode(foreignRevoke)).toBe('MEMBER_RESOURCE_NOT_FOUND');

    const ownDevices = await http(harness).get('/api/v1/member/devices').set('Cookie', cookieA);
    expect(bodyData<DeviceView[]>(ownDevices).map((row) => row.id)).toEqual([
      bodyData<DeviceView>(deviceA).id,
    ]);

    const inviteAsMember = await http(harness)
      .post('/api/v1/member-invitations')
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ memberId: memberB.id });
    expect(inviteAsMember.status).toBe(401);
  });

  it('issues a member QR bound to the session member and consumes it exactly once', async () => {
    const owner = await registerOwner(harness, 'portal-qr');
    const ownerCookie = staffCookie(owner);
    const outletId = await outlet(ownerCookie);
    const email = `p7-qr-${randomUUID().slice(0, 8)}@example.invalid`;
    const memberRow = await member(ownerCookie, outletId, email, 1);
    const cookie = memberCookies(await accept(await invite(ownerCookie, memberRow.id, email)));

    // Check-in requires a usable membership; provision it through the staff API.
    const plan = await http(harness)
      .post('/api/v1/membership-plans')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ name: `QR Plan ${randomUUID().slice(0, 6)}`, category: 'MEMBERSHIP', durationMonths: 12, initialPrice: 1000 });
    expect(plan.status).toBe(201);
    const planVersionId = bodyData<{ currentVersion: { id: string } }>(plan).currentVersion.id;
    const assigned = await http(harness)
      .post(`/api/v1/members/${memberRow.id}/memberships`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ planVersionId, paidAmount: 1000 });
    expect(assigned.status).toBe(201);
    const activated = await http(harness)
      .post(`/api/v1/memberships/${bodyData<{ id: string }>(assigned).id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie);
    expect(activated.status).toBe(201);

    const issued = await http(harness).post('/api/v1/member/qr').set('Origin', harness.origin).set('Cookie', cookie).send({
      // A memberId in the body must never influence the signed claims.
      memberId: randomUUID(),
    });
    expect(issued.status).toBe(201);
    const qr = bodyData<QrToken>(issued);
    const claims = JSON.parse(Buffer.from(qr.token.split('.')[0]!, 'base64url').toString()) as {
      memberId: string;
      organizationId: string;
      exp: number;
    };
    expect(claims.memberId).toBe(memberRow.id);
    expect(claims.organizationId).toBe(owner.organizationId);
    expect(claims.exp * 1000).toBeGreaterThan(Date.now());
    expect(claims.exp * 1000).toBeLessThanOrEqual(Date.now() + 61_000);

    const checkIn = await http(harness)
      .post('/api/v1/attendance/qr/check-in')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ token: qr.token });
    expect(checkIn.status).toBe(201);

    const replay = await http(harness)
      .post('/api/v1/attendance/qr/check-in')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ token: qr.token });
    expect(replay.status).toBe(409);
    expect(errorCode(replay)).toBe('QR_TOKEN_REPLAY');
  });

  it('creates renewal checkout records owned only by the signed-in member', async () => {
    const owner = await registerOwner(harness, 'portal-renewal');
    const ownerCookie = staffCookie(owner);
    const outletId = await outlet(ownerCookie);
    const email = `p7-renewal-${randomUUID().slice(0, 8)}@example.invalid`;
    const memberRow = await member(ownerCookie, outletId, email, 1);
    const cookie = memberCookies(await accept(await invite(ownerCookie, memberRow.id, email)));

    const plan = await http(harness)
      .post('/api/v1/membership-plans')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ name: `Portal Plan ${randomUUID().slice(0, 6)}`, category: 'MEMBERSHIP', durationMonths: 12, initialPrice: 1000 });
    expect(plan.status).toBe(201);
    const planVersionId = bodyData<{ currentVersion: { id: string } }>(plan).currentVersion.id;
    const createdMembership = await http(harness)
      .post(`/api/v1/members/${memberRow.id}/memberships`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ planVersionId, paidAmount: 1000 });
    expect(createdMembership.status).toBe(201);

    const checkout = await http(harness)
      .post('/api/v1/member/renewal/checkout')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({});
    expect(checkout.status).toBe(201);
    const result = bodyData<{ invoiceId: string; orderId: string; mode: 'mock' | 'live' }>(checkout);
    expect(result.invoiceId).toBeTruthy();
    expect(result.orderId).toBeTruthy();

    const invoice = await harness.owner.invoice.findUniqueOrThrow({
      where: { id: result.invoiceId },
    });
    expect(invoice.organizationId).toBe(owner.organizationId);
    expect(invoice.memberId).toBe(memberRow.id);
    const payment = await harness.owner.payment.findFirst({
      where: { organizationId: owner.organizationId, invoiceId: result.invoiceId },
    });
    expect(payment?.status).toBe('PENDING');
  });
});
