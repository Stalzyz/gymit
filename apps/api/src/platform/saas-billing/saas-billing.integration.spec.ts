import { createHmac, randomUUID } from 'node:crypto';
import { generateSync } from 'otplib';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';
import { PasswordService } from '../auth/password.service';

const WEBHOOK_SECRET = 'phase8-platform-webhook-secret';
const PLATFORM_PASSWORD = 'PlatformPass!789';
// Webhook event ids are deduped in the database, so every test run needs fresh ones.
const RUN_ID = randomUUID().slice(0, 8);
const eventId = (label: string) => `evt_phase8_${label}_${RUN_ID}`;

interface PlatformActor {
  id: string;
  email: string;
  cookie: string;
}

interface Checkout {
  invoiceId: string;
  invoiceNumber: string;
  orderId: string;
  amount: number;
  amountMinor: number;
}

/**
 * Phase 8 gates against the real module: Postgres, Redis, session cookies,
 * guards, platform Razorpay webhook and the RLS backstop. Only outbound mail is
 * stubbed by the shared test harness.
 */
describe('Phase 8 SaaS billing, platform admin and MFA (real Postgres + Redis)', () => {
  let harness: TestHarness;
  let previousSecret: string | undefined;
  let admin: PlatformActor;
  let support: PlatformActor;
  let owner: RegisteredOwner;
  let otherOwner: RegisteredOwner;
  let planId: string;
  let restrictivePlanId: string;
  let couponCode: string;
  let subscriptionId: string;
  let primaryCheckout: Checkout;

  beforeAll(async () => {
    previousSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    harness = await createTestHarness();

    const createPlatformActor = async (role: 'SUPER_ADMIN' | 'SUPPORT'): Promise<PlatformActor> => {
      const password = new PasswordService();
      const email = `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@example.invalid`;
      const user = await harness.owner.platformUser.create({
        data: {
          email,
          name: `${role} Phase 8`,
          passwordHash: await password.hash(PLATFORM_PASSWORD),
          role,
          mfaEnabled: false,
        },
      });
      const login = await http()
        .post('/api/v1/super-admin/login')
        .set('Origin', harness.origin)
        .send({ email, password: PLATFORM_PASSWORD });
      expect(login.status).toBe(200);
      return { id: user.id, email, cookie: cookieValue(login, 'gym_platform') ?? '' };
    };

    admin = await createPlatformActor('SUPER_ADMIN');
    support = await createPlatformActor('SUPPORT');

    // Super Admin MFA is mandatory for every guarded route; setup/enable are exempt.
    const setup = await http()
      .post('/api/v1/super-admin/mfa/setup')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({});
    expect(setup.status).toBe(201);
    const secret = bodyData<{ secret: string }>(setup).secret;
    const enable = await http()
      .post('/api/v1/super-admin/mfa/enable')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ code: generateSync({ secret }) });
    expect(enable.status).toBe(201);

    owner = await registerOwner(harness, 'phase8-primary');
    otherOwner = await registerOwner(harness, 'phase8-other');

    const plan = await http()
      .post('/api/v1/super-admin/plans')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({
        name: `Phase 8 Growth ${randomUUID().slice(0, 8)}`,
        priceMonthly: 999,
        priceQuarterly: 2700,
        priceYearly: 9900,
        trialDays: 14,
        graceDays: 7,
        featuresJson: ['members', 'fitness', 'automation', 'email', 'whatsapp'],
        limitsJson: { members: 100, outlets: 10 },
      });
    expect(plan.status).toBe(201);
    planId = bodyData<{ id: string }>(plan).id;

    const restrictive = await http()
      .post('/api/v1/super-admin/plans')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({
        name: `Phase 8 Starter ${randomUUID().slice(0, 8)}`,
        priceMonthly: 99,
        trialDays: 0,
        graceDays: 7,
        featuresJson: [],
        limitsJson: { members: 0 },
      });
    expect(restrictive.status).toBe(201);
    restrictivePlanId = bodyData<{ id: string }>(restrictive).id;

    couponCode = `PHASE8${randomUUID().slice(0, 6).toUpperCase()}`;
    const coupon = await http()
      .post('/api/v1/super-admin/coupons')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ code: couponCode, percentOff: 10, maxRedemptions: 5 });
    expect(coupon.status).toBe(201);

    const subscription = await http()
      .post('/api/v1/super-admin/subscriptions')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ organizationId: owner.organizationId, planId, trialDays: 0, couponCode });
    expect(subscription.status).toBe(201);
    subscriptionId = bodyData<{ id: string }>(subscription).id;
  });

  afterAll(async () => {
    await harness.close();
    if (previousSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousSecret;
  });

  const http = () => request(harness.app.getHttpServer());
  const platformCookie = (cookie: string) => `gym_platform=${cookie}`;
  const access = (tenant: RegisteredOwner) => `gym_access=${cookieValue(tenant.response, 'gym_access')}`;
  const errorCode = (response: Response): string =>
    (response.body as { error?: { code?: string } }).error?.code ?? '';

  const webhook = async (
    event: string,
    eventId: string,
    checkout: Checkout,
    options: { secret?: string; amount?: number } = {},
  ): Promise<Response> => {
    const payload = JSON.stringify({
      event,
      payload: {
        payment: {
          entity: {
            id: `pay_${eventId}`,
            order_id: checkout.orderId,
            amount: options.amount ?? checkout.amountMinor,
            status: event === 'payment.captured' ? 'captured' : 'failed',
          },
        },
      },
    });
    const secret = options.secret ?? WEBHOOK_SECRET;
    return http()
      .post('/api/v1/webhooks/razorpay/platform')
      .set('Origin', harness.origin)
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', createHmac('sha256', secret).update(payload).digest('hex'))
      .set('x-razorpay-event-id', eventId)
      .send(payload);
  };

  const checkoutFor = async (subscription: string): Promise<Checkout> => {
    const response = await http()
      .post(`/api/v1/super-admin/subscriptions/${subscription}/checkout`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ interval: 'MONTHLY' });
    expect(response.status).toBe(200);
    return bodyData<Checkout>(response);
  };

  const createMember = async (tenant: RegisteredOwner, label: string): Promise<Response> => {
    const suffix = randomUUID().slice(0, 8);
    const digits = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
    return http()
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({
        memberCode: `${label}-${suffix}`.slice(0, 40),
        name: `${label} ${suffix}`,
        phone: `+919${digits}`,
      });
  };

  it('requires mandatory MFA for Super Admin, audits denials and leaves SUPPORT read-only', async () => {
    const email = `super-no-mfa-${randomUUID().slice(0, 8)}@example.invalid`;
    const user = await harness.owner.platformUser.create({
      data: {
        email,
        name: 'No MFA Super Admin',
        passwordHash: await new PasswordService().hash(PLATFORM_PASSWORD),
        role: 'SUPER_ADMIN',
        mfaEnabled: false,
      },
    });
    const login = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email, password: PLATFORM_PASSWORD });
    expect(login.status).toBe(200);
    const noMfaCookie = cookieValue(login, 'gym_platform') ?? '';

    const denied = await http()
      .get('/api/v1/super-admin/organizations')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(noMfaCookie));
    expect(denied.status).toBe(403);
    expect(errorCode(denied)).toBe('MFA_REQUIRED');
    const denialAudit = await harness.owner.auditLog.findFirst({
      where: { actorType: 'PLATFORM', actorId: user.id, action: 'platform.access.denied' },
      orderBy: { createdAt: 'desc' },
    });
    expect(denialAudit?.reason).toBe('Super Admin MFA is required');

    // SUPPORT has no MFA gate but cannot manage subscriptions.
    const supportRead = await http()
      .get('/api/v1/super-admin/organizations')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(support.cookie));
    expect(supportRead.status).toBe(200);
    const supportWrite = await http()
      .get('/api/v1/super-admin/plans')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(support.cookie));
    expect(supportWrite.status).toBe(403);
    expect(errorCode(supportWrite)).toBe('PERMISSION_DENIED');

    // Login accepts a TOTP code after MFA is enabled and burns recovery codes once.
    const setup = await http()
      .post('/api/v1/super-admin/mfa/setup')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(noMfaCookie))
      .send({});
    expect(setup.status).toBe(201);
    const secret = bodyData<{ secret: string }>(setup).secret;
    const enable = await http()
      .post('/api/v1/super-admin/mfa/enable')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(noMfaCookie))
      .send({ code: generateSync({ secret }) });
    expect(enable.status).toBe(201);
    const recoveryCodes = bodyData<{ recoveryCodes: string[] }>(enable).recoveryCodes;
    expect(recoveryCodes.length).toBeGreaterThan(0);

    const passwordOnly = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email, password: PLATFORM_PASSWORD });
    expect(passwordOnly.status).toBe(401);

    const withCode = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email, password: PLATFORM_PASSWORD, code: generateSync({ secret }) });
    expect(withCode.status).toBe(200);

    const withRecovery = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email, password: PLATFORM_PASSWORD, recoveryCode: recoveryCodes[0] });
    expect(withRecovery.status).toBe(200);
    const reused = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email, password: PLATFORM_PASSWORD, recoveryCode: recoveryCodes[0] });
    expect(reused.status).toBe(401);
  });

  it('creates plans, coupons and subscriptions with audited lifecycle transitions', async () => {
    const plans = await http()
      .get('/api/v1/super-admin/plans')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(plans.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(plans).map((row) => row.id)).toContain(planId);

    const coupons = await http()
      .get('/api/v1/super-admin/coupons')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(coupons.status).toBe(200);
    const coupon = bodyData<Array<{ code: string; redemptions: number }>>(coupons).find(
      (row) => row.code === couponCode,
    );
    expect(coupon).toMatchObject({ redemptions: 1 });

    const subscriptions = await http()
      .get(`/api/v1/super-admin/subscriptions?organizationId=${owner.organizationId}`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(subscriptions.status).toBe(200);
    const subscription = bodyData<Array<{ id: string; status: string; couponId: string }>>(
      subscriptions,
    ).find((row) => row.id === subscriptionId);
    expect(subscription).toMatchObject({ status: 'ACTIVE' });
    expect(subscription?.couponId).toBeTruthy();

    const duplicate = await http()
      .post('/api/v1/super-admin/subscriptions')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ organizationId: owner.organizationId, planId });
    expect(duplicate.status).toBe(409);
    expect(errorCode(duplicate)).toBe('SUBSCRIPTION_EXISTS');

    const cancel = await http()
      .post(`/api/v1/super-admin/subscriptions/${subscriptionId}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-lifecycle-test' });
    expect(cancel.status).toBe(200);
    expect(bodyData<{ cancelAtPeriodEnd: boolean }>(cancel).cancelAtPeriodEnd).toBe(true);

    const resume = await http()
      .post(`/api/v1/super-admin/subscriptions/${subscriptionId}/resume`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-lifecycle-test' });
    expect(resume.status).toBe(200);
    expect(bodyData<{ cancelAtPeriodEnd: boolean }>(resume).cancelAtPeriodEnd).toBe(false);

    const audit = await harness.owner.auditLog.findMany({
      where: { action: { in: ['platform.subscription.created', 'platform.subscription.cancel_scheduled'] } },
    });
    expect(audit.length).toBeGreaterThanOrEqual(2);
  });

  it('creates an INR platform checkout and isolates tenant billing reads', async () => {
    primaryCheckout = await checkoutFor(subscriptionId);
    expect(primaryCheckout).toMatchObject({ currency: 'INR', gateway: 'mock' });
    expect(primaryCheckout.amount).toBe(899.1);
    expect(primaryCheckout.amountMinor).toBe(89910);

    const invoice = await http()
      .get(`/api/v1/super-admin/invoices/${primaryCheckout.invoiceId}`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(invoice.status).toBe(200);
    expect(bodyData<{ status: string; currency: string }>(invoice)).toMatchObject({
      status: 'OPEN',
      currency: 'INR',
    });

    const tenantInvoices = await http()
      .get('/api/v1/billing/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(tenantInvoices.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(tenantInvoices).some((row) => row.id === primaryCheckout.invoiceId)).toBe(
      true,
    );

    const otherInvoices = await http()
      .get('/api/v1/billing/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', access(otherOwner));
    expect(otherInvoices.status).toBe(200);
    expect(
      bodyData<Array<{ id: string }>>(otherInvoices).some((row) => row.id === primaryCheckout.invoiceId),
    ).toBe(false);

    const ledgerBefore = await harness.owner.platformLedgerEntry.count({
      where: { subscriptionInvoiceId: primaryCheckout.invoiceId },
    });
    expect(ledgerBefore).toBe(0);
  });

  it('verifies signed Razorpay renewal webhooks, posts ledger revenue and dedupes events', async () => {
    const badSignature = await http()
      .post('/api/v1/webhooks/razorpay/platform')
      .set('Origin', harness.origin)
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'deadbeef')
      .set('x-razorpay-event-id', eventId('bad_signature'))
      .send({ event: 'payment.captured', payload: {} });
    expect(badSignature.status).toBe(401);
    expect(errorCode(badSignature)).toBe('WEBHOOK_SIGNATURE_INVALID');

    const mismatch = await webhook('payment.captured', eventId('amount_mismatch'), primaryCheckout, {
      amount: primaryCheckout.amountMinor + 1,
    });
    expect(mismatch.status).toBe(400);
    expect(errorCode(mismatch)).toBe('WEBHOOK_AMOUNT_MISMATCH');

    const captured = await webhook('payment.captured', eventId('captured'), primaryCheckout);
    expect(captured.status).toBe(200);
    expect(bodyData<{ processed: boolean; status: string }>(captured)).toMatchObject({
      processed: true,
      status: 'ACTIVE',
    });

    const replay = await webhook('payment.captured', eventId('captured'), primaryCheckout);
    expect(replay.status).toBe(200);
    expect(bodyData<{ duplicate: boolean }>(replay).duplicate).toBe(true);

    const invoice = await harness.owner.subscriptionInvoice.findUnique({
      where: { id: primaryCheckout.invoiceId },
    });
    expect(invoice?.status).toBe('PAID');
    expect(invoice?.razorpayPaymentId).toBe(`pay_${eventId('captured')}`);

    const ledger = await harness.owner.platformLedgerEntry.findMany({
      where: { subscriptionInvoiceId: primaryCheckout.invoiceId },
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({
      entryType: 'CHARGE',
      currency: 'INR',
      organizationId: owner.organizationId,
    });

    const revenue = await http()
      .get('/api/v1/super-admin/revenue')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(revenue.status).toBe(200);
    expect(bodyData<{ collectedInWindow: number; activeSubscriptions: number }>(revenue).collectedInWindow).toBeGreaterThanOrEqual(
      899,
    );

    const webhookAudit = await harness.owner.auditLog.findFirst({
      where: {
        action: 'platform.subscription.webhook_payment.captured',
        targetId: subscriptionId,
        reason: `Razorpay event ${eventId('captured')}`,
      },
    });
    expect(webhookAudit?.organizationId).toBe(owner.organizationId);
  });

  it('allows writes during grace with a warning and blocks them once grace expires', async () => {
    const checkout = await checkoutFor(subscriptionId);
    const failed = await webhook('payment.failed', eventId('failed'), checkout);
    expect(failed.status).toBe(200);
    expect(bodyData<{ status: string }>(failed).status).toBe('PAST_DUE');

    const invoice = await harness.owner.subscriptionInvoice.findUnique({ where: { id: checkout.invoiceId } });
    expect(invoice?.status).toBe('FAILED');

    const warned = await createMember(owner, 'grace');
    expect(warned.status).toBe(201);
    expect(warned.headers['x-subscription-warning']).toBeTruthy();

    await harness.owner.subscription.update({
      where: { id: subscriptionId },
      data: { graceEndsAt: new Date(Date.now() - 60_000) },
    });

    const blocked = await createMember(owner, 'expired');
    expect(blocked.status).toBe(403);
    expect(errorCode(blocked)).toBe('SUBSCRIPTION_INACTIVE');

    const readMembers = await http()
      .get('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(readMembers.status).toBe(200);

    const readInvoices = await http()
      .get('/api/v1/billing/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(readInvoices.status).toBe(200);

    const readUsage = await http()
      .get('/api/v1/billing/usage')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(readUsage.status).toBe(200);
  });

  it('enforces plan entitlements and usage limits per route', async () => {
    const limited = await registerOwner(harness, 'phase8-limited');
    const subscription = await http()
      .post('/api/v1/super-admin/subscriptions')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ organizationId: limited.organizationId, planId: restrictivePlanId, trialDays: 0 });
    expect(subscription.status).toBe(201);

    const fitness = await http()
      .get('/api/v1/fitness/trainers')
      .set('Origin', harness.origin)
      .set('Cookie', access(limited));
    expect(fitness.status).toBe(403);
    expect(errorCode(fitness)).toBe('ENTITLEMENT_REQUIRED');

    const member = await createMember(limited, 'limit');
    expect(member.status).toBe(403);
    expect(errorCode(member)).toBe('ENTITLEMENT_LIMIT_EXCEEDED');
  });

  it('keeps platform usage accounting isolated and audited', async () => {
    const recorded = await http()
      .post('/api/v1/super-admin/usage')
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ organizationId: owner.organizationId, metric: 'members', quantity: 7 });
    expect(recorded.status).toBe(200);

    const dashboard = await http()
      .get(`/api/v1/super-admin/usage?organizationId=${owner.organizationId}`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(dashboard.status).toBe(200);
    expect(bodyData<Record<string, number>>(dashboard).members).toBeGreaterThanOrEqual(7);

    const tenantUsage = await http()
      .get('/api/v1/billing/usage')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(bodyData<Array<{ metric: string; quantity: number }>>(tenantUsage)).toEqual(
      expect.arrayContaining([expect.objectContaining({ metric: 'members', quantity: 7 })]),
    );

    const otherUsage = await http()
      .get('/api/v1/billing/usage')
      .set('Origin', harness.origin)
      .set('Cookie', access(otherOwner));
    expect(bodyData<Array<{ organizationId: string }>>(otherUsage).some(
      (row) => row.organizationId === owner.organizationId,
    )).toBe(false);

    const audit = await harness.owner.auditLog.findFirst({
      where: { action: 'platform.usage.recorded', organizationId: owner.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.actorType).toBe('PLATFORM');
    expect(audit?.actorId).toBe(admin.id);

    await expect(
      harness.appRole.$queryRaw`SELECT id FROM platform_ledger_entries LIMIT 1`,
    ).rejects.toThrow();
    await expect(harness.appRole.$queryRaw`SELECT id FROM coupons LIMIT 1`).rejects.toThrow();
  });

  it('uses a 90-day audited retention window before export and purge', async () => {
    const tenant = await registerOwner(harness, 'phase8-retention');
    const softDelete = await http()
      .post(`/api/v1/super-admin/organizations/${tenant.organizationId}/soft-delete`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-retention-test' });
    expect(softDelete.status).toBe(200);
    expect(bodyData<{ retentionDays: number; deletedAt: string }>(softDelete).retentionDays).toBe(90);

    const earlyPurge = await http()
      .post(`/api/v1/super-admin/organizations/${tenant.organizationId}/purge`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-retention-test' });
    expect(earlyPurge.status).toBe(409);
    expect(errorCode(earlyPurge)).toBe('RETENTION_WINDOW_ACTIVE');

    const exported = await http()
      .get(`/api/v1/super-admin/organizations/${tenant.organizationId}/export`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie));
    expect(exported.status).toBe(200);
    expect(bodyData<{ organization: { id: string } }>(exported).organization.id).toBe(tenant.organizationId);

    await harness.owner.organization.update({
      where: { id: tenant.organizationId },
      data: { retentionExpiresAt: new Date(Date.now() - 60_000) },
    });
    const purged = await http()
      .post(`/api/v1/super-admin/organizations/${tenant.organizationId}/purge`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-retention-elapsed' });
    expect(purged.status).toBe(200);
    expect(bodyData<{ purged: boolean }>(purged).purged).toBe(true);
    expect(await harness.owner.organization.findUnique({ where: { id: tenant.organizationId } })).toBeNull();

    const actions = await harness.owner.auditLog.findMany({
      where: {
        organizationId: tenant.organizationId,
        action: {
          in: [
            'platform.organization.soft_deleted',
            'platform.organization.exported',
            'platform.organization.purged',
          ],
        },
      },
    });
    expect(actions.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        'platform.organization.soft_deleted',
        'platform.organization.exported',
        'platform.organization.purged',
      ]),
    );
  });

  it('purges a tenant with ISSUED invoices and POSTED journals without weakening immutability', async () => {
    // Disposable tenant: its issued invoice and posted journal are exactly the
    // rows whose immutability triggers used to block the cascade purge (R1).
    const tenant = await registerOwner(harness, 'phase8-purge-immutable');

    const draft = await http()
      .post('/api/v1/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({
        customerName: 'Purge Test Customer',
        items: [
          {
            itemType: 'MANUAL',
            description: 'Immutable invoice line',
            quantity: '1',
            unitPrice: '250.00',
            taxRate: '0',
          },
        ],
      });
    expect(draft.status).toBe(201);
    const invoiceId = bodyData<{ id: string }>(draft).id;

    const issued = await http()
      .post(`/api/v1/invoices/${invoiceId}/issue`)
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({});
    expect(issued.status).toBe(201);
    expect(bodyData<{ status: string }>(issued).status).toBe('ISSUED');

    // Expense creation posts a balanced journal entry through the tenant service.
    const expense = await http()
      .post('/api/v1/expenses')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({
        amount: '250.00',
        date: new Date().toISOString().slice(0, 10),
        paymentMethod: 'CASH',
        description: 'Immutable posted journal',
      });
    expect(expense.status).toBe(201);

    const journal = await harness.owner.journalEntry.findFirst({
      where: { organizationId: tenant.organizationId, status: 'POSTED' },
    });
    expect(journal).not.toBeNull();
    const journalId = journal!.id;
    expect(
      await harness.owner.journalLine.count({ where: { journalEntryId: journalId } }),
    ).toBeGreaterThan(0);
    expect(await harness.owner.invoiceItem.count({ where: { invoiceId } })).toBeGreaterThan(0);

    // The immutability triggers are still live for normal flows outside purge.
    await expect(
      harness.owner.invoice.update({ where: { id: invoiceId }, data: { notes: 'tampered' } }),
    ).rejects.toThrow(/issued invoices are immutable/);
    await expect(harness.owner.invoice.delete({ where: { id: invoiceId } })).rejects.toThrow(
      /issued invoices are immutable/,
    );
    await expect(
      harness.owner.journalEntry.update({ where: { id: journalId }, data: { status: 'DRAFT' } }),
    ).rejects.toThrow(/posted journal entries are immutable/);
    await expect(
      harness.owner.journalLine.deleteMany({ where: { journalEntryId: journalId } }),
    ).rejects.toThrow(/lines of a posted journal entry are immutable/);

    const softDelete = await http()
      .post(`/api/v1/super-admin/organizations/${tenant.organizationId}/soft-delete`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-purge-immutable' });
    expect(softDelete.status).toBe(200);

    await harness.owner.organization.update({
      where: { id: tenant.organizationId },
      data: { retentionExpiresAt: new Date(Date.now() - 60_000) },
    });

    const purged = await http()
      .post(`/api/v1/super-admin/organizations/${tenant.organizationId}/purge`)
      .set('Origin', harness.origin)
      .set('Cookie', platformCookie(admin.cookie))
      .send({ reason: 'phase8-purge-immutable-retention-elapsed' });
    expect(purged.status).toBe(200);
    expect(bodyData<{ purged: boolean }>(purged).purged).toBe(true);

    expect(await harness.owner.organization.findUnique({ where: { id: tenant.organizationId } })).toBeNull();
    expect(await harness.owner.invoice.findMany({ where: { organizationId: tenant.organizationId } })).toEqual([]);
    expect(await harness.owner.invoiceItem.findMany({ where: { organizationId: tenant.organizationId } })).toEqual([]);
    expect(
      await harness.owner.journalEntry.findMany({ where: { organizationId: tenant.organizationId } }),
    ).toEqual([]);
    expect(
      await harness.owner.journalLine.findMany({ where: { organizationId: tenant.organizationId } }),
    ).toEqual([]);
    expect(await harness.owner.expense.findMany({ where: { organizationId: tenant.organizationId } })).toEqual([]);

    // The audit row survives the tenant deletion because audit_logs has no FK
    // to organizations, and records the authorised purge and its row counts.
    const purgeAudit = await harness.owner.auditLog.findFirst({
      where: { action: 'platform.organization.purged', organizationId: tenant.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    expect(purgeAudit).toMatchObject({
      actorType: 'PLATFORM',
      actorId: admin.id,
      reason: expect.stringContaining('phase8-purge-immutable-retention-elapsed'),
    });
    expect(purgeAudit?.reason).toMatch(/invoices=1/);
    expect(purgeAudit?.reason).toMatch(/journalEntries=1/);

    const triggerState = await harness.owner.$queryRaw<Array<{ name: string; enabled: string }>>`
      SELECT t.tgname AS name, t.tgenabled::text AS enabled
      FROM pg_trigger t
      WHERE t.tgname IN (
        'invoices_issued_immutable',
        'invoice_items_frozen_after_issue',
        'journal_entries_posted_immutable',
        'journal_lines_posted_immutable'
      )
    `;
    expect(triggerState).toHaveLength(4);
    expect(triggerState.every((row) => row.enabled === 'O')).toBe(true);
  });

  it('makes owner MFA optional with single-use recovery codes and explicit disable', async () => {
    const tenant = await registerOwner(harness, 'phase8-owner-mfa');
    const setup = await http()
      .post('/api/v1/auth/mfa/setup')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant));
    expect(setup.status).toBe(200);
    const secret = bodyData<{ secret: string }>(setup).secret;

    const enable = await http()
      .post('/api/v1/auth/mfa/enable')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({ code: generateSync({ secret }) });
    expect(enable.status).toBe(200);
    const recoveryCodes = bodyData<{ recoveryCodes: string[] }>(enable).recoveryCodes;
    expect(recoveryCodes.length).toBeGreaterThan(0);

    const passwordOnly = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: tenant.email, password: 'StrongPassword!123' });
    expect(passwordOnly.status).toBe(401);

    const withCode = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: tenant.email, password: 'StrongPassword!123', code: generateSync({ secret }) });
    expect(withCode.status).toBe(200);

    const withRecovery = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: tenant.email, password: 'StrongPassword!123', recoveryCode: recoveryCodes[0] });
    expect(withRecovery.status).toBe(200);

    const reused = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: tenant.email, password: 'StrongPassword!123', recoveryCode: recoveryCodes[0] });
    expect(reused.status).toBe(401);

    const disable = await http()
      .post('/api/v1/auth/mfa/disable')
      .set('Origin', harness.origin)
      .set('Cookie', access(tenant))
      .send({ code: generateSync({ secret }) });
    expect(disable.status).toBe(200);
    expect(bodyData<{ disabled: boolean }>(disable).disabled).toBe(true);

    const afterDisable = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: tenant.email, password: 'StrongPassword!123' });
    expect(afterDisable.status).toBe(200);
  });

  it('revokes the platform session on sign-out', async () => {
    const login = await http()
      .post('/api/v1/super-admin/login')
      .set('Origin', harness.origin)
      .send({ email: support.email, password: PLATFORM_PASSWORD });
    expect(login.status).toBe(200);
    const cookie = platformCookie(cookieValue(login, 'gym_platform') ?? '');

    const logout = await http()
      .post('/api/v1/super-admin/logout')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({});
    expect(logout.status).toBe(200);
    expect(bodyData<{ loggedOut: true }>(logout).loggedOut).toBe(true);

    const afterLogout = await http()
      .get('/api/v1/super-admin/organizations')
      .set('Cookie', cookie);
    expect(afterLogout.status).toBe(401);
  });
});
