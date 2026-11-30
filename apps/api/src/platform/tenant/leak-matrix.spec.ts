import { Prisma } from '@prisma/client';
import { createHmac, randomUUID } from 'node:crypto';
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
import { PasswordService } from '../auth/password.service';

/**
 * Executable form of MULTI_TENANCY.md §7. All T1–T22 scenarios are active:
 * later-phase modules are implemented and their scenarios run in this matrix.
 */
describe('T1–T22 tenant leak matrix', () => {
  let harness: TestHarness;
  const metaSecret = 't11-leak-matrix-meta-secret';
  const previousMetaSecret = process.env.META_APP_SECRET;

  beforeAll(async () => {
    // T11 signs a real webhook; the config service parses this at boot time.
    process.env.META_APP_SECRET = metaSecret;
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
    if (previousMetaSecret === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = previousMetaSecret;
  });

  const accessCookie = (response: Response): string =>
    `gym_access=${cookieValue(response, 'gym_access')}`;

  const createMember = async (
    owner: { organizationId: string; response: Response },
    label: string,
    overrides: Partial<{ memberCode: string; name: string; phone: string }> = {},
  ): Promise<{ id: string; memberCode: string; name: string; phone: string }> => {
    const suffix = randomUUID().slice(0, 8);
    const numericSuffix = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
    const payload = {
      memberCode: overrides.memberCode ?? `${label}-${suffix}`.slice(0, 40),
      name: overrides.name ?? `${label} ${suffix}`,
      phone: overrides.phone ?? `+919${numericSuffix}`,
    };
    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(owner.response))
      .send(payload);
    expect(response.status).toBe(201);
    return { id: bodyData<{ id: string }>(response).id, ...payload };
  };

  const connectWhatsApp = async (
    owner: { organizationId: string; response: Response },
    label: string,
  ): Promise<{ id: string; phoneNumberId: string }> => {
    const suffix = randomUUID().slice(0, 12);
    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/integrations/whatsapp/connect')
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(owner.response))
      .send({
        wabaId: `waba_${label}_${suffix}`,
        phoneNumberId: `phone_${label}_${suffix}`,
        accessToken: `EAATOKEN_${suffix}`,
        displayPhone: '+919999999999',
      });
    expect(response.status).toBe(201);
    return bodyData<{ id: string; phoneNumberId: string }>(response);
  };

  it('T1 denies A read access to B member by id', async () => {
    const tenantA = await registerOwner(harness, 't1-a');
    const tenantB = await registerOwner(harness, 't1-b');
    const bMember = await createMember(tenantB, 't1b');

    const response = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${bMember.id}`)
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(404);
    expect((response.body as { error: { code: string } }).error.code).toBe('MEMBER_NOT_FOUND');
  });

  it('T2 denies A updates to B member and leaves B unchanged', async () => {
    const tenantA = await registerOwner(harness, 't2-a');
    const tenantB = await registerOwner(harness, 't2-b');
    const bMember = await createMember(tenantB, 't2b');

    const response = await request(harness.app.getHttpServer())
      .patch(`/api/v1/members/${bMember.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(tenantA.response))
      .send({ name: 'Hijacked by A' });
    expect(response.status).toBe(404);

    const stored = await harness.owner.member.findFirstOrThrow({ where: { id: bMember.id } });
    expect(stored.name).toBe(bMember.name);
  });

  it('T3 denies A deletion of B member and leaves B present', async () => {
    const tenantA = await registerOwner(harness, 't3-a');
    const tenantB = await registerOwner(harness, 't3-b');
    const bMember = await createMember(tenantB, 't3b');

    const response = await request(harness.app.getHttpServer())
      .delete(`/api/v1/members/${bMember.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(404);

    const stored = await harness.owner.member.findFirstOrThrow({ where: { id: bMember.id } });
    expect(stored.deletedAt).toBeNull();
  });

  it('T4 lists only A members for A', async () => {
    const tenantA = await registerOwner(harness, 't4-a');
    const tenantB = await registerOwner(harness, 't4-b');
    const aMembers = await Promise.all([
      createMember(tenantA, 't4a1'),
      createMember(tenantA, 't4a2'),
    ]);
    const bMember = await createMember(tenantB, 't4b');

    const response = await request(harness.app.getHttpServer())
      .get('/api/v1/members?limit=100')
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(200);
    const ids = bodyData<Array<{ id: string }>>(response).map((member) => member.id);
    expect(ids).toEqual(expect.arrayContaining(aMembers.map((member) => member.id)));
    expect(ids).not.toContain(bMember.id);
  });

  it('T5 rejects a tenant id supplied in the request body', async () => {
    const owner = await registerOwner(harness, 't5');
    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/outlets')
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(owner.response))
      .send({ name: 'Foreign body', code: 'FOREIGN', organizationId: randomUUID() });
    expect(response.status).toBe(400);
    expect((response.body as { error: { code: string } }).error.code).toBe(
      'ORGANIZATION_ID_NOT_ALLOWED',
    );
  });

  it('T6 rejects X-Organization-Id for an unjoined organization', async () => {
    const tenantA = await registerOwner(harness, 't6-a');
    const tenantB = await registerOwner(harness, 't6-b');
    const response = await request(harness.app.getHttpServer())
      .get(`/api/v1/organizations/${tenantA.organizationId}`)
      .set('Cookie', accessCookie(tenantA.response))
      .set('x-organization-id', tenantB.organizationId);
    expect(response.status).toBe(403);
    expect((response.body as { error: { code: string } }).error.code).toBe(
      'TENANT_ACCESS_DENIED',
    );
  });

  it('T7 rejects X-Outlet-Id belonging to another organization', async () => {
    const tenantA = await registerOwner(harness, 't7-a');
    const tenantB = await registerOwner(harness, 't7-b');
    const outlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessCookie(tenantB.response));
    const foreignOutletId = bodyData<Array<{ id: string }>>(outlets)[0]!.id;

    const response = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessCookie(tenantA.response))
      .set('x-outlet-id', foreignOutletId);
    expect(response.status).toBe(403);
    expect((response.body as { error: { code: string } }).error.code).toBe(
      'OUTLET_ACCESS_DENIED',
    );
  });

  it('T12 keeps 50 alternating concurrent requests on their own connections', async () => {
    const tenantA = await registerOwner(harness, 't12-a');
    const tenantB = await registerOwner(harness, 't12-b');

    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, index) => {
        const useA = index % 2 === 0;
        const target = useA ? tenantA : tenantB;
        return request(harness.app.getHttpServer())
          .get(`/api/v1/organizations/${target.organizationId}`)
          .set('Cookie', accessCookie(target.response));
      }),
    );
    responses.forEach((response, index) => {
      const expected = index % 2 === 0 ? tenantA.organizationId : tenantB.organizationId;
      expect(response.status).toBe(200);
      expect(bodyData<{ id: string }>(response).id).toBe(expected);
    });
  });

  it('T15 never serves warmed B data to A', async () => {
    const tenantA = await registerOwner(harness, 't15-a');
    const tenantB = await registerOwner(harness, 't15-b');

    const bOutlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessCookie(tenantB.response));
    const bOutletId = bodyData<Array<{ id: string }>>(bOutlets)[0]!.id;
    expect(
      (await request(harness.app.getHttpServer())
        .get('/api/v1/roles')
        .set('Cookie', accessCookie(tenantB.response))).status,
    ).toBe(200);

    const aOutlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', accessCookie(tenantA.response));
    const aIds = bodyData<Array<{ id: string }>>(aOutlets).map((outlet) => outlet.id);
    expect(aIds).not.toContain(bOutletId);
  });

  it('T16 fails closed at the database layer with no tenant context', async () => {
    const id = randomUUID();
    const slug = `rls-fail-${id.slice(0, 8)}`;

    await harness.appRole.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', '', true)`;
      await tx.$executeRaw`SELECT set_config('app.user_id', '', true)`;
      const rows = await tx.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*)::bigint AS count FROM organizations
      `;
      expect(Number(rows[0]?.count)).toBe(0);

      let rejected = false;
      try {
        await tx.$executeRaw`
          INSERT INTO organizations (id, name, slug, "updatedAt")
          VALUES (${id}, 'RLS fail closed', ${slug}, now())
        `;
      } catch {
        rejected = true;
      }
      expect(rejected).toBe(true);
    });
  });

  it('T17 cannot read another tenant row even with an explicit context', async () => {
    const tenantA = await registerOwner(harness, 't17-a');
    const tenantB = await registerOwner(harness, 't17-b');

    await harness.appRole.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${tenantA.organizationId}, true)`;
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM organizations`;
      const ids = rows.map((row) => row.id);
      expect(ids).toContain(tenantA.organizationId);
      expect(ids).not.toContain(tenantB.organizationId);
    });
  });

  it('T18 denies and audits a platform write without permission', async () => {
    const target = await registerOwner(harness, 't18');
    const passwords = new PasswordService();
    const platformEmail = `t18-support-${randomUUID().slice(0, 8)}@example.invalid`;
    const platformUser = await harness.owner.platformUser.create({
      data: {
        email: platformEmail,
        name: 'T18 Support',
        passwordHash: await passwords.hash('PlatformPass!789'),
        role: 'SUPPORT',
        mfaEnabled: false,
      },
    });

    const agent = request.agent(harness.app.getHttpServer());
    expect(
      (await agent
        .post('/api/v1/super-admin/login')
        .set('Origin', harness.origin)
        .send({ email: platformEmail, password: 'PlatformPass!789' })).status,
    ).toBe(200);

    const denied = await agent
      .patch(`/api/v1/super-admin/organizations/${target.organizationId}/suspend`)
      .set('Origin', harness.origin)
      .send({ reason: 't18-leak-matrix' });
    expect(denied.status).toBe(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe('PERMISSION_DENIED');

    const audits = await harness.owner.auditLog.findMany({
      where: {
        actorType: 'PLATFORM',
        actorId: platformUser.id,
        action: 'platform.access.denied',
      },
    });
    expect(audits.length).toBeGreaterThan(0);
  });

  it('T8 rejects B member id in an A membership before any composite FK write', async () => {
    const tenantA = await registerOwner(harness, 't8-a');
    const tenantB = await registerOwner(harness, 't8-b');
    const bMember = await createMember(tenantB, 't8b');
    const planId = randomUUID();
    const versionId = randomUUID();
    await harness.owner.membershipPlan.create({
      data: {
        id: planId,
        organizationId: tenantA.organizationId,
        name: `T8 Plan ${randomUUID().slice(0, 8)}`,
        category: 'MEMBERSHIP',
        durationMonths: 1,
        status: 'ACTIVE',
      },
    });
    await harness.owner.membershipPlanVersion.create({
      data: {
        id: versionId,
        organizationId: tenantA.organizationId,
        planId,
        version: 1,
        price: '999.00',
        taxRate: '0',
      },
    });

    const response = await request(harness.app.getHttpServer())
      .post(`/api/v1/members/${bMember.id}/memberships`)
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(tenantA.response))
      .send({ planVersionId: versionId, startDate: new Date().toISOString().slice(0, 10) });
    expect([400, 404, 409]).toContain(response.status);

    const written = await harness.owner.memberMembership.count({
      where: { organizationId: tenantA.organizationId, memberId: bMember.id },
    });
    expect(written).toBe(0);
  });

  const createInvoice = async (
    owner: { organizationId: string; response: Response },
    amount: string,
  ): Promise<{ id: string; invoiceNumber: string }> => {
    const member = await createMember(owner, 'finance');
    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(owner.response))
      .send({
        memberId: member.id,
        customerName: 'Finance Leak Check',
        items: [{ itemType: 'MANUAL', description: 'Service', unitPrice: amount }],
        issue: true,
      });
    expect(response.status).toBe(201);
    return bodyData<{ id: string; invoiceNumber: string }>(response);
  };

  it('T9 rejects a foreign plan version in an A invoice item', async () => {
    const tenantA = await registerOwner(harness, 't9-a');
    const tenantB = await registerOwner(harness, 't9-b');
    const plan = await harness.owner.membershipPlan.create({
      data: {
        id: randomUUID(),
        organizationId: tenantB.organizationId,
        name: `T9 Plan ${randomUUID().slice(0, 8)}`,
        durationMonths: 1,
      },
    });
    const version = await harness.owner.membershipPlanVersion.create({
      data: {
        id: randomUUID(),
        organizationId: tenantB.organizationId,
        planId: plan.id,
        version: 1,
        price: new Prisma.Decimal('100.00'),
      },
    });

    const response = await request(harness.app.getHttpServer())
      .post('/api/v1/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(tenantA.response))
      .send({
        customerName: 'Hijacked Invoice',
        items: [
          {
            itemType: 'MEMBERSHIP',
            itemId: version.id,
            description: 'Foreign plan version',
            unitPrice: '100.00',
          },
        ],
      });
    expect(response.status).toBe(404);
    expect((response.body as { error: { code: string } }).error.code).toBe(
      'MEMBERSHIP_PLAN_VERSION_NOT_FOUND',
    );
    expect(await harness.owner.invoice.count({ where: { organizationId: tenantA.organizationId } })).toBe(0);
  });

  it('T10 never serves another tenant\'s invoice PDF bytes', async () => {
    const tenantA = await registerOwner(harness, 't10-a');
    const tenantB = await registerOwner(harness, 't10-b');
    const bInvoice = await createInvoice(tenantB, '120.00');

    const response = await request(harness.app.getHttpServer())
      .get(`/api/v1/invoices/${bInvoice.id}/pdf`)
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(404);
    expect(response.headers['content-type']).not.toContain('application/pdf');
    expect(response.body).not.toHaveProperty('data');
  });

  it('T11 routes a webhook for B phone_number_id to B only, never to A', async () => {
    const tenantA = await registerOwner(harness, 't11-a');
    const tenantB = await registerOwner(harness, 't11-b');
    const accountA = await connectWhatsApp(tenantA, 't11a');
    const accountB = await connectWhatsApp(tenantB, 't11b');
    expect(accountA.phoneNumberId).not.toBe(accountB.phoneNumberId);
    const bMember = await createMember(tenantB, 't11b');
    const providerMessageId = `wamid.t11_${randomUUID().slice(0, 8)}`;

    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 't11-entry',
          changes: [
            {
              field: 'messages',
              value: {
                phone_number_id: accountB.phoneNumberId,
                messages: [
                  {
                    id: providerMessageId,
                    from: bMember.phone,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    text: { body: 'T11 tenant routing' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);
    const webhook = await request(harness.app.getHttpServer())
      .post('/api/v1/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', metaSecret).update(body).digest('hex')}`)
      .send(body);
    expect(webhook.status).toBe(201);
    expect(bodyData<{ processed: number; duplicates: number; ignored: number }>(webhook)).toMatchObject({
      processed: 1,
      duplicates: 0,
      ignored: 0,
    });

    // Tenant B owns the conversation, message and webhook event claim.
    expect(
      await harness.owner.whatsAppConversationMessage.count({
        where: { organizationId: tenantB.organizationId, providerMessageId },
      }),
    ).toBe(1);
    expect(
      await harness.owner.whatsAppWebhookEvent.count({
        where: {
          organizationId: tenantB.organizationId,
          accountId: accountB.id,
          eventKey: `message:${providerMessageId}`,
        },
      }),
    ).toBe(1);

    // Tenant A receives no state change and no event claim from B's phone id.
    expect(
      await harness.owner.whatsAppConversationMessage.count({
        where: { organizationId: tenantA.organizationId, providerMessageId },
      }),
    ).toBe(0);
    expect(
      await harness.owner.whatsAppWebhookEvent.count({
        where: { organizationId: tenantA.organizationId },
      }),
    ).toBe(0);
    expect(await harness.owner.whatsAppConversation.count({ where: { organizationId: tenantA.organizationId } })).toBe(0);
  });
  // T13 is active in modules/automation/automation.integration.spec.ts: an event
  // carrying another tenant's entity is rejected before any workflow row is written.

  it('T14 returns 404 for a guessed foreign invoice number', async () => {
    const tenantA = await registerOwner(harness, 't14-a');
    const tenantB = await registerOwner(harness, 't14-b');
    const bInvoice = await createInvoice(tenantB, '130.00');

    const response = await request(harness.app.getHttpServer())
      .get(`/api/v1/invoices/by-number/${encodeURIComponent(bInvoice.invoiceNumber)}`)
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(404);
    expect((response.body as { error: { code: string } }).error.code).toBe('INVOICE_NOT_FOUND');
  });

  it('T19 finance reports contain only the requesting tenant\'s rows', async () => {
    const tenantA = await registerOwner(harness, 't19-a');
    const tenantB = await registerOwner(harness, 't19-b');
    await createInvoice(tenantA, '111.00');
    await createInvoice(tenantB, '999.00');

    const response = await request(harness.app.getHttpServer())
      .get('/api/v1/finance/reports?type=outstanding')
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(200);
    const rows = bodyData<Array<{ net: string }>>(response);
    const total = rows.reduce((sum, row) => sum + Number(row.net), 0);
    expect(total.toFixed(2)).toBe('111.00');

    const ledger = await request(harness.app.getHttpServer())
      .get('/api/v1/finance/ledger')
      .set('Cookie', accessCookie(tenantA.response));
    expect(ledger.status).toBe(200);
    expect(bodyData<unknown[]>(ledger)).toEqual([]);
  });

  it('T20 returns no A member when searching by B member phone', async () => {
    const tenantA = await registerOwner(harness, 't20-a');
    const tenantB = await registerOwner(harness, 't20-b');
    await createMember(tenantA, 't20a');
    const bMember = await createMember(tenantB, 't20b');

    const response = await request(harness.app.getHttpServer())
      .get(`/api/v1/members?search=${encodeURIComponent(bMember.phone)}`)
      .set('Cookie', accessCookie(tenantA.response));
    expect(response.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(response)).toEqual([]);
    expect((response.body as { meta: { total: number } }).meta.total).toBe(0);
  });

  it('T21 denies a foreign tenant read and booking of an A fitness class', async () => {
    const tenantA = await registerOwner(harness, 't21-a');
    const tenantB = await registerOwner(harness, 't21-b');
    const bMember = await createMember(tenantB, 't21b');
    const cookieA = accessCookie(tenantA.response);

    const outlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', cookieA);
    expect(outlets.status).toBe(200);
    const outletId = bodyData<Array<{ id: string }>>(outlets)[0]!.id;

    const created = await request(harness.app.getHttpServer())
      .post('/api/v1/fitness/classes')
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({
        outletId,
        title: `T21 class ${randomUUID().slice(0, 8)}`,
        capacity: 1,
        startAt: new Date(Date.now() + 86_400_000).toISOString(),
        endAt: new Date(Date.now() + 86_400_000 + 3_600_000).toISOString(),
      });
    expect(created.status).toBe(201);
    const classId = bodyData<{ id: string }>(created).id;

    const read = await request(harness.app.getHttpServer())
      .get(`/api/v1/fitness/classes/${classId}`)
      .set('Cookie', accessCookie(tenantB.response));
    expect(read.status).toBe(404);
    expect((read.body as { error: { code: string } }).error.code).toBe('CLASS_NOT_FOUND');

    const booking = await request(harness.app.getHttpServer())
      .post(`/api/v1/fitness/classes/${classId}/bookings`)
      .set('Origin', harness.origin)
      .set('Cookie', accessCookie(tenantB.response))
      .set('Idempotency-Key', randomUUID())
      .send({ memberId: bMember.id });
    expect(booking.status).toBe(404);
    expect((booking.body as { error: { code: string } }).error.code).toBe('CLASS_NOT_FOUND');
    expect(await harness.owner.classBooking.count({ where: { scheduleId: classId } })).toBe(0);
  });

  it('T22 lets a trainer read only explicitly assigned members', async () => {
    const owner = await registerOwner(harness, 't22-owner');
    const cookie = accessCookie(owner.response);
    const assignedMember = await createMember(owner, 't22-assigned');
    const unassignedMember = await createMember(owner, 't22-unassigned');

    const roles = await request(harness.app.getHttpServer())
      .get('/api/v1/roles')
      .set('Cookie', cookie);
    expect(roles.status).toBe(200);
    const trainerRole = bodyData<Array<{ id: string; name: string }>>(roles).find(
      (role) => role.name === 'Trainer',
    );
    expect(trainerRole).toBeDefined();

    const email = `t22-trainer-${randomUUID().slice(0, 8)}@example.invalid`;
    const invitation = await request(harness.app.getHttpServer())
      .post('/api/v1/invitations')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ email, roleId: trainerRole!.id });
    expect(invitation.status).toBe(201);
    const mail = harness.mail.find((item) => item.kind === 'invitation' && item.to === email);
    expect(mail).toBeDefined();
    const token = new URL(mail!.url).searchParams.get('token');

    const accepted = await request(harness.app.getHttpServer())
      .post('/api/v1/invitations/accept')
      .set('Origin', harness.origin)
      .send({ token, name: 'T22 Trainer', password: TEST_PASSWORD });
    expect(accepted.status).toBe(201);
    const login = await request(harness.app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    const trainerCookie = accessCookie(login);

    const orgUser = await harness.owner.organizationUser.findFirstOrThrow({
      where: { organizationId: owner.organizationId, user: { email } },
    });
    const outlets = await request(harness.app.getHttpServer())
      .get('/api/v1/outlets')
      .set('Cookie', cookie);
    const outletId = bodyData<Array<{ id: string }>>(outlets)[0]!.id;
    const staffProfile = await harness.owner.staffProfile.create({
      data: {
        organizationId: owner.organizationId,
        organizationUserId: orgUser.id,
        outletId,
        staffType: 'TRAINER',
      },
    });
    const trainer = await harness.owner.trainer.create({
      data: { organizationId: owner.organizationId, staffProfileId: staffProfile.id },
    });

    const assignment = await request(harness.app.getHttpServer())
      .post(`/api/v1/fitness/trainers/${trainer.id}/assignments`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ memberId: assignedMember.id });
    expect(assignment.status).toBe(201);

    const allowed = await request(harness.app.getHttpServer())
      .get(`/api/v1/fitness/members/${assignedMember.id}`)
      .set('Cookie', trainerCookie);
    expect(allowed.status).toBe(200);

    const denied = await request(harness.app.getHttpServer())
      .get(`/api/v1/fitness/members/${unassignedMember.id}`)
      .set('Cookie', trainerCookie);
    expect(denied.status).toBe(403);
    expect((denied.body as { error: { code: string } }).error.code).toBe('MEMBER_NOT_ASSIGNED');

    const foreign = await registerOwner(harness, 't22-foreign');
    const foreignMember = await createMember(foreign, 't22foreign');
    const crossTenant = await request(harness.app.getHttpServer())
      .post(`/api/v1/fitness/trainers/${trainer.id}/assignments`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ memberId: foreignMember.id });
    expect([400, 404]).toContain(crossTenant.status);
    expect(
      await harness.owner.trainerAssignment.count({
        where: { organizationId: owner.organizationId, memberId: foreignMember.id },
      }),
    ).toBe(0);
  });
});
