import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type TestHarness,
} from '../../test/test-app';
import { PasswordService } from '../auth/password.service';

describe('Phase 1 tenancy, RBAC and invitations (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('rejects a foreign organization header and a foreign outlet header', async () => {
    const tenantA = await registerOwner(harness, 'leak-a');
    const tenantB = await registerOwner(harness, 'leak-b');
    const accessA = `gym_access=${cookieValue(tenantA.response, 'gym_access')}`;
    const accessB = `gym_access=${cookieValue(tenantB.response, 'gym_access')}`;

    const outletsA = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessA);
    const outletsB = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessB);
    expect(outletsA.status).toBe(200);
    expect(outletsB.status).toBe(200);

    const outletAId = bodyData<Array<{ id: string }>>(outletsA)[0]!.id;
    const outletBId = bodyData<Array<{ id: string }>>(outletsB)[0]!.id;

    const foreignOrg = await request(harness.app.getHttpServer())
      .get(`/api/v1/organizations/${tenantA.organizationId}`)
      .set('Cookie', accessA)
      .set('x-organization-id', tenantB.organizationId);
    expect(foreignOrg.status).toBe(403);
    expect((foreignOrg.body as { error: { code: string } }).error.code).toBe(
      'TENANT_ACCESS_DENIED',
    );

    const foreignOutlet = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessA)
      .set('x-outlet-id', outletBId);
    expect(foreignOutlet.status).toBe(403);
    expect((foreignOutlet.body as { error: { code: string } }).error.code).toBe(
      'OUTLET_ACCESS_DENIED',
    );

    const ownOutlet = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessA)
      .set('x-organization-id', tenantA.organizationId)
      .set('x-outlet-id', outletAId);
    expect(ownOutlet.status).toBe(200);

    // The active outlet header validates scope; filtering is an explicit query.
    const secondary = await request(harness.app.getHttpServer())
      .post('/api/v1/outlets')
      .set('Origin', harness.origin)
      .set('Cookie', accessA)
      .send({ name: 'Secondary A', code: `SEC-${randomUUID().slice(0, 8).toUpperCase()}` });
    expect(secondary.status).toBe(201);
    const secondaryId = bodyData<{ id: string }>(secondary).id;

    const filtered = await request(harness.app.getHttpServer())
      .get(`/api/v1/outlets?outletId=${secondaryId}`)
      .set('Cookie', accessA);
    expect(filtered.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(filtered).map((outlet) => outlet.id)).toEqual([
      secondaryId,
    ]);

    const unfiltered = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessA);
    expect(unfiltered.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(unfiltered).map((outlet) => outlet.id)).toEqual(
      expect.arrayContaining([outletAId, secondaryId]),
    );
  });

  it('accepts an invitation into a role and enforces that role on every route', async () => {
    const owner = await registerOwner(harness, 'invite-owner');
    const ownerAccess = `gym_access=${cookieValue(owner.response, 'gym_access')}`;

    const roles = await request(harness.app.getHttpServer())
      .get('/api/v1/roles')
      .set('Cookie', ownerAccess);
    expect(roles.status).toBe(200);
    const trainerRole = bodyData<Array<{ id: string; name: string }>>(roles).find(
      (role) => role.name === 'Trainer',
    );
    expect(trainerRole).toBeDefined();

    const invitedEmail = `trainer-${randomUUID().slice(0, 8)}@example.invalid`;
    const invitation = await request(harness.app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Origin', harness.origin)
      .set('Cookie', ownerAccess)
      .send({ email: invitedEmail, roleId: trainerRole!.id });
    expect(invitation.status).toBe(201);

    const invitationMail = harness.mail.find(
      (mail) => mail.kind === 'invitation' && mail.to === invitedEmail,
    );
    expect(invitationMail).toBeDefined();
    const token = new URL(invitationMail!.url).searchParams.get('token');
    expect(token).toBeTruthy();

    const permVersionKey = `org:${owner.organizationId}:perm:version`;
    const versionBefore = Number((await harness.redis!.client.get(permVersionKey)) ?? 0);

    const accepted = await request(harness.app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Origin', harness.origin)
      .send({ token, name: 'Invited Trainer', password: TEST_PASSWORD });
    expect(accepted.status).toBe(201);

    // Role assignments changed, so cached permissions/outlets must be invalidated.
    const versionAfter = Number((await harness.redis!.client.get(permVersionKey)) ?? 0);
    expect(versionAfter).toBeGreaterThan(versionBefore);

    const member = await harness.owner.organizationUser.findFirst({
      where: { organizationId: owner.organizationId, user: { email: invitedEmail } },
    });
    expect(member).not.toBeNull();
    // Accepting the emailed single-use token proves control of the address.
    const invitedUser = await harness.owner.user.findUnique({ where: { email: invitedEmail } });
    expect(invitedUser?.emailVerifiedAt).toBeTruthy();
    const assignments = await harness.owner.organizationUserRole.findMany({
      where: { organizationUserId: member!.id },
    });
    expect(assignments.map((assignment) => assignment.roleId)).toContain(trainerRole!.id);

    const trainerLogin = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: invitedEmail, password: TEST_PASSWORD });
    expect(trainerLogin.status).toBe(200);
    const trainerAccess = `gym_access=${cookieValue(trainerLogin, 'gym_access')}`;

    const denied = await request(harness.app.getHttpServer())
      .get('/api/v1/roles')
      .set('Cookie', trainerAccess);
    expect(denied.status).toBe(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe('PERMISSION_DENIED');

    expect(
      (await request(harness.app.getHttpServer())
        .get('/api/v1/outlets')
        .set('Cookie', trainerAccess)).status,
    ).toBe(200);
    expect(
      (await request(harness.app.getHttpServer())
        .get(`/api/v1/organizations/${owner.organizationId}`)
        .set('Cookie', trainerAccess)).status,
    ).toBe(200);
  });

  it('keeps cached permissions and outlet lists isolated, including under concurrency', async () => {
    const tenantA = await registerOwner(harness, 'cache-a');
    const tenantB = await registerOwner(harness, 'cache-b');
    const accessA = `gym_access=${cookieValue(tenantA.response, 'gym_access')}`;
    const accessB = `gym_access=${cookieValue(tenantB.response, 'gym_access')}`;

    const bOutlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessB);
    expect(bOutlets.status).toBe(200);
    const bOutletId = bodyData<Array<{ id: string }>>(bOutlets)[0]!.id;

    // Warm B's role permission cache first, then ask the same route as A.
    expect(
      (await request(harness.app.getHttpServer())
        .get('/api/v1/roles')
        .set('Cookie', accessB)).status,
    ).toBe(200);
    const aOutlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessA);
    expect(aOutlets.status).toBe(200);
    const aOutletIds = bodyData<Array<{ id: string }>>(aOutlets).map((outlet) => outlet.id);
    expect(aOutletIds).not.toContain(bOutletId);

    const concurrent = await Promise.all(
      Array.from({ length: 50 }, (_, index) => {
        const useA = index % 2 === 0;
        const target = useA ? tenantA : tenantB;
        const cookie = useA ? accessA : accessB;
        return request(harness.app.getHttpServer())
          .get(`/api/v1/organizations/${target.organizationId}`)
          .set('Cookie', cookie);
      }),
    );
    concurrent.forEach((response, index) => {
      const expectedId = index % 2 === 0 ? tenantA.organizationId : tenantB.organizationId;
      expect(response.status).toBe(200);
      expect(bodyData<{ id: string }>(response).id).toBe(expectedId);
    });
  });

  it('audits a platform user who lacks permission instead of allowing a cross-tenant write', async () => {
    const target = await registerOwner(harness, 'platform-target');
    const passwordService = new PasswordService();
    const platformEmail = `support-${randomUUID().slice(0, 8)}@example.invalid`;
    const platformUser = await harness.owner.platformUser.create({
      data: {
        email: platformEmail,
        name: 'Support Audit Test',
        passwordHash: await passwordService.hash('PlatformPass!789'),
        role: 'SUPPORT',
        mfaEnabled: false,
      },
    });

    const agent = request.agent(harness.app.getHttpServer());
    const login = await agent
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email: platformEmail, password: 'PlatformPass!789' });
    expect(login.status).toBe(200);

    expect(
      (await agent.get('/api/v1/super-admin/organizations').set('Origin', harness.origin)).status,
    ).toBe(200);

    const denied = await agent
      .patch(`/api/v1/super-admin/organizations/${target.organizationId}/suspend`)
      .set('Origin', harness.origin)
      .send({ reason: 'permission-denial-test' });
    expect(denied.status).toBe(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe('PERMISSION_DENIED');

    const auditRows = await harness.owner.auditLog.findMany({
      where: {
        actorType: 'PLATFORM',
        actorId: platformUser.id,
        action: 'platform.access.denied',
      },
    });
    expect(auditRows.length).toBeGreaterThan(0);

    const organization = await harness.owner.organization.findUnique({
      where: { id: target.organizationId },
    });
    expect(organization?.status).toBe('TRIAL');
  });
});
