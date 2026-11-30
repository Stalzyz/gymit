import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { MailService } from '../../platform/mail/mail.service';
import {
  bodyData,
  cookieValue,
  registerOwner,
  type CapturedMail,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';
import { MembershipPlansModule } from '../membership-plans/membership-plans.module';
import { addDays, addMonths, todayUtc } from './membership-mapping';
import { MembershipsModule } from './memberships.module';

/**
 * The new modules are added to the real module graph here (the application
 * module is integrated separately), so these tests exercise the production
 * guards, RLS, audit and validation chain.
 */
async function createMembershipHarness(): Promise<TestHarness> {
  const mail: CapturedMail[] = [];
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule, MembershipPlansModule, MembershipsModule],
  })
    .overrideProvider(MailService)
    .useValue({
      sendInvitation: async (to: string, _organizationName: string, inviteUrl: string) => {
        mail.push({ kind: 'invitation', to, url: inviteUrl });
      },
      sendPasswordReset: async (to: string, resetUrl: string) => {
        mail.push({ kind: 'reset', to, url: resetUrl });
      },
    })
    .compile();

  const app = moduleRef.createNestApplication();
  const config = configureApp(app);
  await app.init();

  const owner = new PrismaClient({
    datasources: { db: { url: config.values.DATABASE_URL } },
  });
  const appRole = new PrismaClient({
    datasources: { db: { url: config.values.APP_DATABASE_URL } },
  });

  return {
    app,
    owner,
    appRole,
    mail,
    origin: new URL(config.values.WEB_BASE_URL).origin,
    async close() {
      await app.close();
      await owner.$disconnect();
      await appRole.$disconnect();
    },
  };
}

const http = (harness: TestHarness) => request(harness.app.getHttpServer());
const access = (owner: RegisteredOwner): string =>
  `gym_access=${cookieValue(owner.response, 'gym_access')}`;
const errorCode = (response: Response): string =>
  (response.body as { error: { code: string } }).error.code;

async function createMember(
  harness: TestHarness,
  owner: RegisteredOwner,
  label: string,
): Promise<{ id: string }> {
  return harness.owner.member.create({
    data: {
      id: randomUUID(),
      organizationId: owner.organizationId,
      memberCode: `${label}-${randomUUID().slice(0, 8)}`.toUpperCase(),
      name: `${label} Member`,
      phone: '9999999999',
    },
    select: { id: true },
  });
}

async function createPlan(
  harness: TestHarness,
  cookie: string,
  name: string,
): Promise<{ id: string; currentVersion: { id: string } }> {
  const response = await http(harness)
    .post('/api/v1/membership-plans')
    .set('Origin', harness.origin)
    .set('Cookie', cookie)
    .send({ name, category: 'MEMBERSHIP', durationMonths: 12, initialPrice: 1200, taxRate: 0.1 });
  expect(response.status).toBe(201);
  return bodyData(response);
}

async function createMembership(
  harness: TestHarness,
  cookie: string,
  memberId: string,
  planVersionId: string,
): Promise<Response> {
  return http(harness)
    .post(`/api/v1/members/${memberId}/memberships`)
    .set('Origin', harness.origin)
    .set('Cookie', cookie)
    .send({ planVersionId, paidAmount: 1200, autoRenew: true });
}

describe('membership plans and membership lifecycle (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createMembershipHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('create → activate → freeze → unfreeze extends expiry by the frozen days', async () => {
    const owner = await registerOwner(harness, 'mem-life');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Gold Annual');
    const member = await createMember(harness, owner, 'LIFE');

    const catalogue = await http(harness)
      .get('/api/v1/membership-plans/catalogue')
      .set('Cookie', cookie);
    expect(catalogue.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(catalogue).map((item) => item.id)).toContain(plan.id);

    const createdResponse = await createMembership(harness, cookie, member.id, plan.currentVersion.id);
    expect(createdResponse.status).toBe(201);
    const created = bodyData<{
      id: string;
      status: string;
      expiryDate: string;
      paidAmount: string;
      frozenDays: number;
      isCheckinAllowed: boolean;
    }>(createdResponse);
    expect(created.status).toBe('PENDING_PAYMENT');
    expect(created.paidAmount).toBe('1200');
    expect(created.frozenDays).toBe(0);
    expect(created.isCheckinAllowed).toBe(false);
    expect(created.expiryDate).toBe(addMonths(todayUtc(), 12).toISOString().slice(0, 10));

    const activated = await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);
    expect(activated.status).toBe(201);
    expect(bodyData<{ status: string; isCheckinAllowed: boolean }>(activated).status).toBe('ACTIVE');
    expect(bodyData<{ isCheckinAllowed: boolean }>(activated).isCheckinAllowed).toBe(true);

    const frozen = await http(harness)
      .post(`/api/v1/memberships/${created.id}/freeze`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'travelling' });
    expect(frozen.status).toBe(201);
    expect(bodyData<{ status: string }>(frozen).status).toBe('FROZEN');

    const freezeRow = await harness.owner.membershipFreeze.findFirst({
      where: { organizationId: owner.organizationId, membershipId: created.id },
    });
    expect(freezeRow).not.toBeNull();
    const simulatedStart = addDays(freezeRow!.startDate, -3);
    await harness.owner.membershipFreeze.update({
      where: { id: freezeRow!.id },
      data: { startDate: simulatedStart, endDate: simulatedStart },
    });
    const expectedFrozenDays = Math.max(
      1,
      Math.ceil((Date.now() - simulatedStart.getTime()) / 86_400_000),
    );

    const unfrozen = await http(harness)
      .post(`/api/v1/memberships/${created.id}/unfreeze`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);
    expect(unfrozen.status).toBe(201);
    const result = bodyData<{
      status: string;
      expiryDate: string;
      frozenDays: number;
    }>(unfrozen);
    expect(result.status).toBe('ACTIVE');
    expect(result.frozenDays).toBe(expectedFrozenDays);
    expect(result.expiryDate).toBe(
      addDays(new Date(`${created.expiryDate}T00:00:00.000Z`), expectedFrozenDays)
        .toISOString()
        .slice(0, 10),
    );

    const detail = await http(harness)
      .get(`/api/v1/memberships/${created.id}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    const detailData = bodyData<{
      freezes: unknown[];
      history: Array<{ eventType: string; actorId: string }>;
    }>(detail);
    expect(detailData.freezes).toHaveLength(1);
    expect(detailData.history.map((entry) => entry.eventType)).toEqual(
      expect.arrayContaining([
        'membership.created',
        'membership.activated',
        'membership.frozen',
        'membership.unfrozen',
      ]),
    );
    expect(detailData.history.every((entry) => entry.actorId.length > 0)).toBe(true);

    const audits = await harness.owner.auditLog.findMany({
      where: { organizationId: owner.organizationId, action: 'membership.unfrozen' },
    });
    expect(audits.length).toBeGreaterThan(0);
  });

  it('rejects cancelling a terminal membership', async () => {
    const owner = await registerOwner(harness, 'mem-cancel');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Cancel Plan');
    const member = await createMember(harness, owner, 'CAN');
    const created = bodyData<{ id: string }>(
      await createMembership(harness, cookie, member.id, plan.currentVersion.id),
    );

    await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);
    const cancelled = await http(harness)
      .post(`/api/v1/memberships/${created.id}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'requested by member' });
    expect(cancelled.status).toBe(201);
    expect(bodyData<{ status: string }>(cancelled).status).toBe('CANCELLED');

    const second = await http(harness)
      .post(`/api/v1/memberships/${created.id}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'again' });
    expect(second.status).toBe(409);
    expect(errorCode(second)).toBe('INVALID_STATE_TRANSITION');
  });

  it('closes the open freeze when a frozen membership is cancelled', async () => {
    const owner = await registerOwner(harness, 'mem-frz-can');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Freeze Cancel Plan');
    const member = await createMember(harness, owner, 'FCA');
    const created = bodyData<{ id: string }>(
      await createMembership(harness, cookie, member.id, plan.currentVersion.id),
    );
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/freeze`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'leave' });

    const cancelled = await http(harness)
      .post(`/api/v1/memberships/${created.id}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'leave extended' });
    expect(cancelled.status).toBe(201);

    const freeze = await harness.owner.membershipFreeze.findFirst({
      where: { organizationId: owner.organizationId, membershipId: created.id },
    });
    expect(freeze?.endDate.toISOString().slice(0, 10)).toBe(todayUtc().toISOString().slice(0, 10));
  });

  it('rejects a second active membership for the same member', async () => {
    const owner = await registerOwner(harness, 'mem-dupe');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Duplicate Plan');
    const member = await createMember(harness, owner, 'DUP');
    const created = bodyData<{ id: string }>(
      await createMembership(harness, cookie, member.id, plan.currentVersion.id),
    );
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);

    const duplicate = await createMembership(harness, cookie, member.id, plan.currentVersion.id);
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate)).toBe('MEMBERSHIP_ALREADY_ACTIVE');
  });

  it('adds plan versions and rejects an invalid price', async () => {
    const owner = await registerOwner(harness, 'mem-version');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Versioned Plan');

    const version = await http(harness)
      .post(`/api/v1/membership-plans/${plan.id}/versions`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ price: 1500, taxRate: 0.05 });
    expect(version.status).toBe(201);
    const versionData = bodyData<{ version: number; price: string }>(version);
    expect(versionData.version).toBe(2);
    expect(versionData.price).toBe('1500');

    const versions = await http(harness)
      .get(`/api/v1/membership-plans/${plan.id}/versions`)
      .set('Cookie', cookie);
    expect(bodyData<unknown[]>(versions)).toHaveLength(2);

    const invalid = await http(harness)
      .post(`/api/v1/membership-plans/${plan.id}/versions`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ price: -1 });
    expect(invalid.status).toBe(400);
  });

  it('renews an active membership from the later of today and its expiry', async () => {
    const owner = await registerOwner(harness, 'mem-renew');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Renew Plan');
    const member = await createMember(harness, owner, 'REN');
    const created = bodyData<{ id: string; expiryDate: string }>(
      await createMembership(harness, cookie, member.id, plan.currentVersion.id),
    );
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);

    const renewed = await http(harness)
      .post(`/api/v1/memberships/${created.id}/renew`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ paidAmount: 1500, autoRenew: false });
    expect(renewed.status).toBe(201);
    const result = bodyData<{ status: string; expiryDate: string; paidAmount: string }>(renewed);
    expect(result.status).toBe('ACTIVE');
    expect(result.paidAmount).toBe('1500');
    expect(result.expiryDate).toBe(
      addMonths(new Date(`${created.expiryDate}T00:00:00.000Z`), 12).toISOString().slice(0, 10),
    );
  });

  it('renews a cancelled membership by starting a fresh membership today', async () => {
    const owner = await registerOwner(harness, 'mem-renew-new');
    const cookie = access(owner);
    const plan = await createPlan(harness, cookie, 'Renew Fresh Plan');
    const member = await createMember(harness, owner, 'RFR');
    const created = bodyData<{ id: string }>(
      await createMembership(harness, cookie, member.id, plan.currentVersion.id),
    );
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/activate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie);
    await http(harness)
      .post(`/api/v1/memberships/${created.id}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ reason: 'expired' });

    const renewed = await http(harness)
      .post(`/api/v1/memberships/${created.id}/renew`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ paidAmount: 1200 });
    expect(renewed.status).toBe(201);
    const result = bodyData<{ id: string; status: string; startDate: string }>(renewed);
    expect(result.id).not.toBe(created.id);
    expect(result.status).toBe('ACTIVE');
    expect(result.startDate).toBe(todayUtc().toISOString().slice(0, 10));

    const list = await http(harness)
      .get(`/api/v1/members/${member.id}/memberships`)
      .set('Cookie', cookie);
    expect(bodyData<unknown[]>(list)).toHaveLength(2);
  });

  it('T8: org A cannot use a member or plan version owned by org B', async () => {
    const tenantA = await registerOwner(harness, 'mem-t8-a');
    const tenantB = await registerOwner(harness, 'mem-t8-b');
    const cookieA = access(tenantA);
    const planA = await createPlan(harness, cookieA, 'Plan A');
    const memberB = await createMember(harness, tenantB, 'FOREIGN');

    const foreignMember = await createMembership(harness, cookieA, memberB.id, planA.currentVersion.id);
    expect(foreignMember.status).toBe(404);
    expect(errorCode(foreignMember)).toBe('MEMBER_NOT_FOUND');

    const foreignList = await http(harness)
      .get(`/api/v1/members/${memberB.id}/memberships`)
      .set('Cookie', cookieA);
    expect(foreignList.status).toBe(404);
    expect(errorCode(foreignList)).toBe('MEMBER_NOT_FOUND');

    const memberA = await createMember(harness, tenantA, 'LOCAL');
    const planB = await createPlan(harness, access(tenantB), 'Plan B');
    const foreignVersion = await createMembership(harness, cookieA, memberA.id, planB.currentVersion.id);
    expect(foreignVersion.status).toBe(404);
    expect(errorCode(foreignVersion)).toBe('PLAN_VERSION_NOT_FOUND');

    const rows = await harness.owner.memberMembership.count({
      where: { organizationId: tenantA.organizationId },
    });
    expect(rows).toBe(0);
  });
});
