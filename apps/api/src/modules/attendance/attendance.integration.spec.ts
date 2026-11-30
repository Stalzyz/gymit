import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  type TestHarness,
} from '../../test/test-app';
import { QrService } from './qr.service';

const errorCode = (response: Response): string =>
  (response.body as { error?: { code?: string } }).error?.code ?? '';

describe('Phase 2 attendance, signed QR and mock devices (real Postgres + Redis)', () => {
  let harness: TestHarness;
  let cookie: string;
  let organizationId: string;
  let outletId: string;

  beforeAll(async () => {
    harness = await createTestHarness();
    const owner = await registerOwner(harness, 'attendance-owner');
    organizationId = owner.organizationId;
    cookie = `gym_access=${cookieValue(owner.response, 'gym_access')}`;

    const outlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', cookie);
    expect(outlets.status).toBe(200);
    outletId = bodyData<Array<{ id: string }>>(outlets)[0]!.id;
  });

  afterAll(async () => {
    await harness.close();
  });

  const createMember = async (label: string, withMembership = true): Promise<string> => {
    const suffix = randomUUID().slice(0, 8);
    const created = await request(harness.app.getHttpServer())
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({
        memberCode: `ATT-${suffix.toUpperCase()}`,
        name: `${label} ${suffix}`,
        phone: '9876543210',
        outletId,
      });
    expect(created.status).toBe(201);
    const memberId = bodyData<{ id: string }>(created).id;
    if (!withMembership) return memberId;

    // Fixture setup only: route handlers never use the schema-owner connection.
    const plan = await harness.owner.membershipPlan.create({
      data: {
        id: randomUUID(),
        organizationId,
        name: `Attendance plan ${suffix}`,
        category: 'MEMBERSHIP',
        durationMonths: 1,
        status: 'ACTIVE',
      },
    });
    const version = await harness.owner.membershipPlanVersion.create({
      data: {
        id: randomUUID(),
        organizationId,
        planId: plan.id,
        version: 1,
        price: 0,
        taxRate: 0,
        effectiveFrom: new Date(),
      },
    });
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    await harness.owner.memberMembership.create({
      data: {
        id: randomUUID(),
        organizationId,
        memberId,
        planId: plan.id,
        planVersionId: version.id,
        startDate: today,
        expiryDate: new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000),
        status: 'ACTIVE',
        paidAmount: 0,
        autoRenew: false,
        frozenDays: 0,
      },
    });
    return memberId;
  };

  const post = async (path: string, body: Record<string, unknown>): Promise<Response> =>
    request(harness.app.getHttpServer())
      .post(`/api/v1/attendance${path}`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send(body);

  it('blocks a duplicate open check-in, closes it, and reports attendance', async () => {
    const memberId = await createMember('duplicate');
    const first = await post('/check-in', { memberId, outletId });
    expect(first.status).toBe(201);
    const firstId = bodyData<{ id: string }>(first).id;

    const duplicate = await post('/check-in', { memberId, outletId });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate)).toBe('DUPLICATE_CHECK_IN');

    const closed = await post('/check-out', { memberId });
    expect(closed.status).toBe(201);
    expect(bodyData<{ checkOut: string | null }>(closed).checkOut).not.toBeNull();

    const noOpen = await post('/check-out', { memberId });
    expect(noOpen.status).toBe(404);
    expect(errorCode(noOpen)).toBe('NO_OPEN_CHECK_IN');

    const reopened = await post('/check-in', { memberId, outletId });
    expect(reopened.status).toBe(201);
    const reopenedId = bodyData<{ id: string }>(reopened).id;
    expect(reopenedId).not.toBe(firstId);

    const inside = await request(harness.app.getHttpServer())
      .get('/api/v1/attendance/inside')
      .set('Cookie', cookie);
    expect(inside.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(inside).map((row) => row.id)).toContain(reopenedId);

    const listed = await request(harness.app.getHttpServer())
      .get(`/api/v1/attendance?memberId=${memberId}&page=1&limit=10`)
      .set('Cookie', cookie);
    expect(listed.status).toBe(200);
    expect(bodyData<unknown[]>(listed)).toHaveLength(2);
    expect((listed.body as { meta: { total: number } }).meta.total).toBe(2);

    const from = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const to = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const report = await request(harness.app.getHttpServer())
      .get(`/api/v1/attendance/report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
      .set('Cookie', cookie);
    expect(report.status).toBe(200);
    const row = bodyData<Array<{ memberId: string; checkIns: number; totalMinutes: number }>>(report).find(
      (entry) => entry.memberId === memberId,
    );
    expect(row).toBeDefined();
    expect(row!.checkIns).toBe(2);
    expect(row!.totalMinutes).toBeGreaterThanOrEqual(0);
  });

  it('verifies a QR token without consuming it, then rejects replay', async () => {
    const memberId = await createMember('qr');
    const issued = await post('/qr/token', { memberId });
    expect(issued.status).toBe(201);
    const token = bodyData<{ token: string; expiresAt: string }>(issued).token;
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);

    const verified = await post('/qr/verify', { token });
    expect(verified.status).toBe(201);
    expect(bodyData<{ memberId: string; member: { id: string } }>(verified)).toMatchObject({
      memberId,
      member: { id: memberId },
    });

    // Verify did not burn the nonce: the subsequent check-in must still work.
    const checkedIn = await post('/qr/check-in', { token });
    expect(checkedIn.status).toBe(201);
    expect(bodyData<{ memberId: string; method: string }>(checkedIn)).toMatchObject({
      memberId,
      method: 'QR',
    });

    const replay = await post('/qr/check-in', { token });
    expect(replay.status).toBe(409);
    expect(errorCode(replay)).toBe('QR_TOKEN_REPLAY');

    // Change the first signature character: the last base64url character only
    // carries padding bits, so flipping it can decode to the same bytes.
    const [payloadPart, signaturePart] = token.split('.') as [string, string];
    const tampered = `${payloadPart}.${signaturePart[0] === 'A' ? 'B' : 'A'}${signaturePart.slice(1)}`;
    const badSignature = await post('/qr/verify', { token: tampered });
    expect(badSignature.status).toBe(401);
    expect(errorCode(badSignature)).toBe('QR_TOKEN_INVALID');

    const qr = harness.app.get(QrService);
    const expired = qr.sign({
      organizationId,
      memberId,
      nonce: randomUUID(),
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    const expiredResponse = await post('/qr/check-in', { token: expired });
    expect(expiredResponse.status).toBe(401);
    expect(errorCode(expiredResponse)).toBe('QR_TOKEN_EXPIRED');
  });

  it('enforces membership and member existence before writing attendance', async () => {
    const memberId = await createMember('unready', false);
    const blocked = await post('/check-in', { memberId, outletId });
    expect(blocked.status).toBe(422);
    expect(errorCode(blocked)).toBe('MEMBERSHIP_NOT_CHECKIN_READY');

    const missing = await post('/check-in', { memberId: randomUUID(), outletId });
    expect(missing.status).toBe(404);
    expect(errorCode(missing)).toBe('MEMBER_NOT_FOUND');

    const records = await request(harness.app.getHttpServer())
      .get(`/api/v1/attendance?memberId=${memberId}`)
      .set('Cookie', cookie);
    expect(records.status).toBe(200);
    expect(bodyData<unknown[]>(records)).toHaveLength(0);
  });

  it('tests the mock adapter, rejects organizationId, and deduplicates device events', async () => {
    const created = await post('/devices', {
      outletId,
      deviceIdentifier: `MOCK-${randomUUID().slice(0, 8)}`,
      provider: 'MOCK',
      credentials: { secret: 'unit-test-secret' },
    });
    expect(created.status).toBe(201);
    const device = bodyData<{ id: string }>(created);

    const tested = await post(`/devices/${device.id}/test`, {});
    expect(tested.status).toBe(201);
    expect(bodyData<{ ok: boolean; provider: string; latencyMs: number; message: string }>(tested)).toMatchObject({
      ok: true,
      provider: 'MOCK',
    });
    expect(bodyData<{ latencyMs: number }>(tested).latencyMs).toBeGreaterThanOrEqual(0);

    const rejected = await post('/devices', {
      outletId,
      deviceIdentifier: `BAD-${randomUUID().slice(0, 8)}`,
      organizationId,
    });
    expect(rejected.status).toBe(400);
    expect(errorCode(rejected)).toBe('ORGANIZATION_ID_NOT_ALLOWED');

    const devices = await request(harness.app.getHttpServer())
      .get('/api/v1/attendance/devices')
      .set('Cookie', cookie);
    expect(devices.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(devices).map((item) => item.id)).toContain(device.id);

    const memberId = await createMember('device');
    const eventId = randomUUID();
    const firstEvent = await post(`/devices/${device.id}/events`, {
      eventId,
      payload: { memberId, method: 'BIOMETRIC' },
    });
    expect(firstEvent.status).toBe(201);
    expect(bodyData<{ memberId: string; method: string }>(firstEvent)).toMatchObject({
      memberId,
      method: 'BIOMETRIC',
    });
    const firstRecordId = bodyData<{ id: string }>(firstEvent).id;

    const repeated = await post(`/devices/${device.id}/events`, {
      eventId,
      payload: { memberId, method: 'BIOMETRIC' },
    });
    expect(repeated.status).toBe(200);
    expect(bodyData<{ id: string; duplicate: boolean }>(repeated)).toMatchObject({
      id: firstRecordId,
      duplicate: true,
    });

    const unreadyId = await createMember('device-unready', false);
    const failedEventId = randomUUID();
    const failed = await post(`/devices/${device.id}/events`, {
      eventId: failedEventId,
      payload: { memberId: unreadyId },
    });
    expect(failed.status).toBe(422);
    expect(errorCode(failed)).toBe('MEMBERSHIP_NOT_CHECKIN_READY');

    const failedAgain = await post(`/devices/${device.id}/events`, {
      eventId: failedEventId,
      payload: { memberId: unreadyId },
    });
    expect(failedAgain.status).toBe(422);
    expect(errorCode(failedAgain)).toBe('MEMBERSHIP_NOT_CHECKIN_READY');

    const unreadyRecords = await request(harness.app.getHttpServer())
      .get(`/api/v1/attendance?memberId=${unreadyId}`)
      .set('Cookie', cookie);
    expect(bodyData<unknown[]>(unreadyRecords)).toHaveLength(0);
  });
});
