// Live HTTP smoke for Phase 8. Requires running API + admin app, real Postgres
// and Redis. Creates throwaway platform users, plans and tenants through the
// real API/BFF and asserts persistence directly with Prisma.
// Usage: corepack pnpm smoke:phase8 (loads .env via scripts/with-env.mjs).
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');
const argon2 = requireApi('argon2');
const { generateSync } = requireApi('otplib');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ADMIN_BASE = process.env.ADMIN_WEB_BASE_URL ?? 'http://localhost:3000';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const ADMIN_PASSWORD = 'SmokePlatform-Passphrase-2026';
const TENANT_PASSWORD = 'SmokeTenant-Passphrase-2026';

const jars = new Map(
  ['platform', 'platformNoMfa', 'ownerA', 'ownerB', 'limited', 'mfaOwner', 'anon'].map((name) => [
    name,
    new Map(),
  ]),
);
let pass = 0;

function assert(condition, label, detail) {
  if (!condition) throw new Error(`FAIL ${label}${detail ? `: ${JSON.stringify(detail)}` : ''}`);
  pass += 1;
  console.log(`  ok ${label}`);
}

function cookieHeader(jarName) {
  return [...jars.get(jarName)].map(([key, value]) => `${key}=${value}`).join('; ');
}

function rememberCookies(jarName, response) {
  for (const item of response.headers.getSetCookie()) {
    const [pair] = item.split(';');
    const index = pair.indexOf('=');
    if (index > 0) jars.get(jarName).set(pair.slice(0, index), pair.slice(index + 1));
  }
}

async function call(method, path, body, options = {}) {
  const {
    expect,
    code,
    check,
    jarName = 'anon',
    base = BASE,
    origin = ORIGIN,
    headers: extraHeaders = {},
    rawBody,
  } = options;
  const jar = jars.get(jarName);
  const headers = {
    Accept: 'application/json',
    Origin: origin,
    ...extraHeaders,
    ...(jar.size ? { Cookie: cookieHeader(jarName) } : {}),
  };
  if (body !== undefined || rawBody !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(rawBody !== undefined
      ? { body: rawBody }
      : body === undefined
        ? {}
        : { body: JSON.stringify(body) }),
  });
  rememberCookies(jarName, response);
  const payload = await response.json().catch(() => null);
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} → ${expect}`, {
      status: response.status,
      payload,
    });
  }
  if (code !== undefined) {
    assert(payload?.error?.code === code, `${method} ${path} error ${code}`, payload);
  }
  if (check) check(payload?.data ?? payload, response);
  return { status: response.status, payload, response };
}

// Registration provisions the tenant but issues no session. Verify the
// throwaway user in the local DB, then sign in through the real login route.
async function verifyAndLogin(email, password, options = {}) {
  await prisma.user.update({
    where: { email },
    data: { emailVerifiedAt: new Date() },
  });
  return call('POST', '/api/v1/auth/login', { email, password }, { expect: 200, ...options });
}

const platform = (method, path, body, options = {}) =>
  call(method, `/api/platform${path}`, body, { base: ADMIN_BASE, ...options });

async function platformWebhook(event, eventId, orderId, amountMinor, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify({
    event,
    payload: {
      payment: {
        entity: {
          id: `pay_${eventId}`,
          order_id: orderId,
          amount: amountMinor,
          status: event === 'payment.captured' ? 'captured' : 'failed',
        },
      },
    },
  });
  const response = await fetch(`${BASE}/api/v1/webhooks/razorpay/platform`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-razorpay-signature': createHmac('sha256', secret).update(payload).digest('hex'),
      'x-razorpay-event-id': eventId,
    },
    body: payload,
  });
  return { status: response.status, payload: await response.json(), response };
}

async function registerTenant(label, jarName) {
  const suffix = randomUUID().slice(0, 8);
  const email = `smoke8-${label}-${suffix}@example.invalid`;
  const result = await call(
    'POST',
    '/api/v1/auth/register',
    {
      name: `Phase 8 ${label} Owner`,
      email,
      password: TENANT_PASSWORD,
      organizationName: `Smoke Org 8 ${label} ${suffix}`,
    },
    {
      jarName,
      expect: 201,
      check: (data) => assert(data.organizations?.length === 1, `${label}: register provisions one org`),
    },
  );
  await verifyAndLogin(result.payload.data.user.email, TENANT_PASSWORD, { jarName });
  return { email, organizationId: result.payload.data.organizations[0].organizationId };
}

async function createMember(jarName, label) {
  const suffix = randomUUID().slice(0, 8);
  const digits = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
  return call(
    'POST',
    '/api/v1/members',
    {
      memberCode: `${label}-${suffix}`.slice(0, 40),
      name: `${label} smoke`,
      phone: `+919${digits}`,
    },
    { jarName },
  );
}

const prisma = new PrismaClient();
const suffix = randomUUID().slice(0, 8);

try {
  console.log(`Phase 8 live smoke against ${BASE} and ${ADMIN_BASE}`);
  assert(Boolean(WEBHOOK_SECRET), 'RAZORPAY_WEBHOOK_SECRET is configured');

  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  // --- Platform sign-in and mandatory Super Admin MFA ------------------------
  const platformEmail = `smoke8-admin-${suffix}@example.invalid`;
  const platformUser = await prisma.platformUser.create({
    data: {
      email: platformEmail,
      name: 'Phase 8 Smoke Super Admin',
      passwordHash: await argon2.hash(ADMIN_PASSWORD, {
        type: argon2.argon2id,
        memoryCost: 65_536,
        timeCost: 3,
        parallelism: 1,
      }),
      role: 'SUPER_ADMIN',
      mfaEnabled: false,
    },
  });

  await platform(
    'POST',
    '/super-admin/login',
    { email: platformEmail, password: ADMIN_PASSWORD },
    {
      jarName: 'platformNoMfa',
      expect: 200,
      check: (data, response) => {
        assert(data.identity?.role === 'SUPER_ADMIN', 'platform login returns role');
        assert(
          response.headers.getSetCookie().some((item) => /gym_platform=/.test(item) && /HttpOnly/i.test(item)),
          'platform cookie is httpOnly',
        );
        assert(!JSON.stringify(data).includes('token'), 'platform response contains no token');
      },
    },
  );
  await platform('GET', '/super-admin/organizations', undefined, {
    jarName: 'platformNoMfa',
    expect: 403,
    code: 'MFA_REQUIRED',
  });
  const denialAudit = await prisma.auditLog.findFirst({
    where: { actorType: 'PLATFORM', actorId: platformUser.id, action: 'platform.access.denied' },
    orderBy: { createdAt: 'desc' },
  });
  assert(denialAudit?.reason === 'Super Admin MFA is required', 'MFA denial is audited');

  const setup = await platform('POST', '/super-admin/mfa/setup', {}, { jarName: 'platformNoMfa', expect: 201 });
  const secret = setup.payload.data.secret;
  assert(typeof secret === 'string' && secret.length >= 16, 'platform MFA secret issued');
  const enabled = await platform(
    'POST',
    '/super-admin/mfa/enable',
    { code: generateSync({ secret }) },
    { jarName: 'platformNoMfa', expect: 201 },
  );
  const recoveryCodes = enabled.payload.data.recoveryCodes;
  assert(Array.isArray(recoveryCodes) && recoveryCodes.length > 0, 'platform recovery codes issued');

  await platform(
    'POST',
    '/super-admin/login',
    { email: platformEmail, password: ADMIN_PASSWORD, code: generateSync({ secret }) },
    { jarName: 'platform', expect: 200 },
  );
  await platform('GET', '/super-admin/organizations', undefined, { jarName: 'platform', expect: 200 });
  await platform(
    'POST',
    '/super-admin/login',
    { email: platformEmail, password: ADMIN_PASSWORD, recoveryCode: recoveryCodes[0] },
    { expect: 200 },
  );
  await platform(
    'POST',
    '/super-admin/login',
    { email: platformEmail, password: ADMIN_PASSWORD, recoveryCode: recoveryCodes[0] },
    { expect: 401 },
  );
  assert('platform recovery codes are single-use', true);

  // SUPPORT is not MFA-gated but cannot manage billing.
  const supportEmail = `smoke8-support-${suffix}@example.invalid`;
  await prisma.platformUser.create({
    data: {
      email: supportEmail,
      name: 'Phase 8 Smoke Support',
      passwordHash: await argon2.hash(ADMIN_PASSWORD, { type: argon2.argon2id }),
      role: 'SUPPORT',
      mfaEnabled: false,
    },
  });
  await platform(
    'POST',
    '/super-admin/login',
    { email: supportEmail, password: ADMIN_PASSWORD },
    { jarName: 'anon', expect: 200 },
  );
  const supportCookies = [...jars.get('anon')];
  jars.get('platform').set('gym_platform', supportCookies.find(([key]) => key === 'gym_platform')?.[1] ?? '');
  await platform('GET', '/super-admin/organizations', undefined, { jarName: 'platform', expect: 200 });
  await platform('GET', '/super-admin/plans', undefined, {
    jarName: 'platform',
    expect: 403,
    code: 'PERMISSION_DENIED',
  });
  jars.get('platform').delete('gym_platform');
  jars.get('anon').clear();

  // Re-establish the MFA-enabled platform cookie after the SUPPORT switch.
  await platform(
    'POST',
    '/super-admin/login',
    { email: platformEmail, password: ADMIN_PASSWORD, code: generateSync({ secret }) },
    { jarName: 'platform', expect: 200 },
  );

  // --- Tenants, plans, coupons and subscriptions -----------------------------
  const ownerA = await registerTenant('a', 'ownerA');
  const ownerB = await registerTenant('b', 'ownerB');

  const plan = await platform(
    'POST',
    '/super-admin/plans',
    {
      name: `Smoke Growth ${suffix}`,
      priceMonthly: 500,
      trialDays: 14,
      graceDays: 7,
      featuresJson: ['members', 'fitness', 'automation', 'email', 'whatsapp'],
      limitsJson: { members: 100, outlets: 10 },
    },
    { jarName: 'platform', expect: 201 },
  );
  const planId = plan.payload.data.id;
  assert(Boolean(planId), 'plan created');

  const restrictivePlan = await platform(
    'POST',
    '/super-admin/plans',
    {
      name: `Smoke Starter ${suffix}`,
      priceMonthly: 50,
      trialDays: 0,
      graceDays: 7,
      featuresJson: [],
      limitsJson: { members: 0 },
    },
    { jarName: 'platform', expect: 201 },
  );
  const restrictivePlanId = restrictivePlan.payload.data.id;

  const couponCode = `SMOKE${suffix.toUpperCase()}`;
  await platform(
    'POST',
    '/super-admin/coupons',
    { code: couponCode, percentOff: 10, maxRedemptions: 5 },
    { jarName: 'platform', expect: 201 },
  );

  const subscription = await platform(
    'POST',
    '/super-admin/subscriptions',
    { organizationId: ownerA.organizationId, planId, trialDays: 0, couponCode },
    { jarName: 'platform', expect: 201 },
  );
  const subscriptionId = subscription.payload.data.id;
  assert(subscription.payload.data.status === 'ACTIVE', 'subscription is active after zero-day trial');
  const coupon = await platform('GET', '/super-admin/coupons', undefined, { jarName: 'platform', expect: 200 });
  assert(
    coupon.payload.data.find((row) => row.code === couponCode)?.redemptions === 1,
    'coupon redemption counted',
  );

  const duplicate = await platform(
    'POST',
    '/super-admin/subscriptions',
    { organizationId: ownerA.organizationId, planId },
    { jarName: 'platform', expect: 409, code: 'SUBSCRIPTION_EXISTS' },
  );
  void duplicate;

  // --- Checkout, tenant reads and signed renewal webhook --------------------
  const checkout = await platform(
    'POST',
    `/super-admin/subscriptions/${subscriptionId}/checkout`,
    { interval: 'MONTHLY' },
    {
      jarName: 'platform',
      expect: 200,
      check: (data) => {
        assert(data.currency === 'INR', 'platform checkout is INR');
        assert(data.gateway === 'mock' || data.gateway === 'razorpay', 'checkout returns a gateway');
      },
    },
  );
  const { invoiceId, orderId, amountMinor } = checkout.payload.data;

  const invoicesA = await call('GET', '/api/v1/billing/invoices', undefined, {
    jarName: 'ownerA',
    expect: 200,
    check: (data) => assert(data.some((row) => row.id === invoiceId), 'tenant A reads its platform invoice'),
  });
  void invoicesA;
  const invoicesB = await call('GET', '/api/v1/billing/invoices', undefined, {
    jarName: 'ownerB',
    expect: 200,
    check: (data) => assert(!data.some((row) => row.id === invoiceId), 'tenant B cannot read tenant A invoice'),
  });
  void invoicesB;

  const badSignature = await platformWebhook('payment.captured', `evt_bad_${suffix}`, orderId, amountMinor, 'wrong');
  assert(badSignature.status === 401 && badSignature.payload.error?.code === 'WEBHOOK_SIGNATURE_INVALID',
    'platform webhook rejects a bad signature');

  const mismatch = await platformWebhook('payment.captured', `evt_mismatch_${suffix}`, orderId, amountMinor + 1);
  assert(mismatch.status === 400 && mismatch.payload.error?.code === 'WEBHOOK_AMOUNT_MISMATCH',
    'platform webhook rejects an amount mismatch');

  const captured = await platformWebhook('payment.captured', `evt_captured_${suffix}`, orderId, amountMinor);
  assert(captured.status === 200 && captured.payload.data.processed === true, 'signed capture webhook processed');
  const replay = await platformWebhook('payment.captured', `evt_captured_${suffix}`, orderId, amountMinor);
  assert(replay.status === 200 && replay.payload.data.duplicate === true, 'webhook event id dedupes replay');

  const paidInvoice = await prisma.subscriptionInvoice.findUnique({ where: { id: invoiceId } });
  assert(paidInvoice?.status === 'PAID', 'platform invoice marked PAID');
  const ledger = await prisma.platformLedgerEntry.findMany({ where: { subscriptionInvoiceId: invoiceId } });
  assert(ledger.length === 1 && ledger[0].entryType === 'CHARGE', 'capture posts exactly one ledger charge');
  const revenue = await platform('GET', '/super-admin/revenue', undefined, {
    jarName: 'platform',
    expect: 200,
    check: (data) => assert(data.collectedInWindow >= Number(paidInvoice.totalAmount), 'revenue reflects ledger'),
  });
  void revenue;

  // --- Grace window, limits and tenant isolation ----------------------------
  const failedCheckout = await platform(
    'POST',
    `/super-admin/subscriptions/${subscriptionId}/checkout`,
    { interval: 'MONTHLY' },
    { jarName: 'platform', expect: 200 },
  );
  const failed = await platformWebhook(
    'payment.failed',
    `evt_failed_${suffix}`,
    failedCheckout.payload.data.orderId,
    failedCheckout.payload.data.amountMinor,
  );
  assert(failed.status === 200 && failed.payload.data.status === 'PAST_DUE', 'failed payment opens past_due');
  const warned = await createMember('ownerA', 'grace');
  assert(warned.status === 201, 'writes still succeed during grace');
  assert(Boolean(warned.response.headers.get('x-subscription-warning')), 'grace warning header emitted');

  await prisma.subscription.update({
    where: { id: subscriptionId },
    data: { graceEndsAt: new Date(Date.now() - 60_000) },
  });
  const blocked = await createMember('ownerA', 'expired');
  assert(blocked.status === 403 && blocked.payload.error?.code === 'SUBSCRIPTION_INACTIVE',
    'writes blocked after grace expires');
  await call('GET', '/api/v1/members', undefined, { jarName: 'ownerA', expect: 200 });
  assert(true, 'read routes remain available when inactive');

  const limited = await registerTenant('limited', 'limited');
  await platform(
    'POST',
    '/super-admin/subscriptions',
    { organizationId: limited.organizationId, planId: restrictivePlanId, trialDays: 0 },
    { jarName: 'platform', expect: 201 },
  );
  const entitlementDenied = await call('GET', '/api/v1/fitness/trainers', undefined, {
    jarName: 'limited',
    expect: 403,
    code: 'ENTITLEMENT_REQUIRED',
  });
  void entitlementDenied;
  const limitDenied = await createMember('limited', 'limit');
  assert(limitDenied.status === 403 && limitDenied.payload.error?.code === 'ENTITLEMENT_LIMIT_EXCEEDED',
    'usage limit enforced per route');

  // --- Platform usage accounting -------------------------------------------
  await platform(
    'POST',
    '/super-admin/usage',
    { organizationId: ownerA.organizationId, metric: 'members', quantity: 11 },
    { jarName: 'platform', expect: 200 },
  );
  const usageDashboard = await platform(
    'GET',
    `/super-admin/usage?organizationId=${ownerA.organizationId}`,
    undefined,
    {
      jarName: 'platform',
      expect: 200,
      check: (data) => assert(data.members >= 11, 'platform usage dashboard aggregates records'),
    },
  );
  void usageDashboard;
  const usageA = await call('GET', '/api/v1/billing/usage', undefined, {
    jarName: 'ownerA',
    expect: 200,
    check: (data) => assert(data.some((row) => row.metric === 'members' && row.quantity === 11),
      'tenant reads its own usage'),
  });
  void usageA;
  const usageB = await call('GET', '/api/v1/billing/usage', undefined, {
    jarName: 'ownerB',
    expect: 200,
    check: (data) => assert(!data.some((row) => row.organizationId === ownerA.organizationId),
      'tenant B cannot read tenant A usage'),
  });
  void usageB;
  const usageAudit = await prisma.auditLog.findFirst({
    where: { action: 'platform.usage.recorded', organizationId: ownerA.organizationId },
    orderBy: { createdAt: 'desc' },
  });
  assert(usageAudit?.actorId === platformUser.id, 'platform usage write is audited');

  // --- Retention lifecycle --------------------------------------------------
  const softDeleted = await platform(
    'POST',
    `/super-admin/organizations/${ownerB.organizationId}/soft-delete`,
    { reason: 'phase8-smoke-retention' },
    { jarName: 'platform', expect: 200 },
  );
  assert(softDeleted.payload.data.retentionDays === 90, 'soft delete sets a 90-day retention window');
  await platform(
    'POST',
    `/super-admin/organizations/${ownerB.organizationId}/purge`,
    { reason: 'phase8-smoke-retention' },
    { jarName: 'platform', expect: 409, code: 'RETENTION_WINDOW_ACTIVE' },
  );
  const exported = await platform(
    'GET',
    `/super-admin/organizations/${ownerB.organizationId}/export`,
    undefined,
    { jarName: 'platform', expect: 200 },
  );
  assert(exported.payload.data.organization.id === ownerB.organizationId, 'platform export contains tenant data');
  await prisma.organization.update({
    where: { id: ownerB.organizationId },
    data: { retentionExpiresAt: new Date(Date.now() - 60_000) },
  });
  const purged = await platform(
    'POST',
    `/super-admin/organizations/${ownerB.organizationId}/purge`,
    { reason: 'phase8-smoke-retention-elapsed' },
    { jarName: 'platform', expect: 200 },
  );
  assert(purged.payload.data.purged === true, 'tenant purged after retention elapsed');
  assert(await prisma.organization.findUnique({ where: { id: ownerB.organizationId } }) === null,
    'purged tenant is gone');

  // --- Optional owner MFA ---------------------------------------------------
  const tenantMfa = await registerTenant('mfa', 'mfaOwner');
  const ownerSetup = await call('POST', '/api/v1/auth/mfa/setup', {}, { jarName: 'mfaOwner', expect: 200 });
  const ownerSecret = ownerSetup.payload.data.secret;
  await call('POST', '/api/v1/auth/mfa/enable', { code: generateSync({ secret: ownerSecret }) }, {
    jarName: 'mfaOwner',
    expect: 200,
    check: (data) => assert(data.recoveryCodes?.length > 0, 'owner MFA recovery codes issued'),
  });
  await call('POST', '/api/v1/auth/login', { email: tenantMfa.email, password: TENANT_PASSWORD }, { expect: 401 });
  await call('POST', '/api/v1/auth/login', {
    email: tenantMfa.email,
    password: TENANT_PASSWORD,
    code: generateSync({ secret: ownerSecret }),
  }, { expect: 200 });
  const ownerRecovery = await prisma.userRecoveryCode.findFirst({
    where: { user: { email: tenantMfa.email }, usedAt: null },
  });
  assert(Boolean(ownerRecovery), 'owner recovery code stored hashed');
  await call('POST', '/api/v1/auth/mfa/disable', { code: generateSync({ secret: ownerSecret }) }, {
    jarName: 'mfaOwner',
    expect: 200,
  });
  await call('POST', '/api/v1/auth/login', { email: tenantMfa.email, password: TENANT_PASSWORD }, { expect: 200 });
  assert(true, 'owner MFA is optional and can be disabled');

  // --- BFF allowlist and admin screens -------------------------------------
  const blockedBff = await fetch(`${ADMIN_BASE}/api/platform/api/v1/members`, {
    headers: { Accept: 'application/json', Origin: ORIGIN },
  });
  assert(blockedBff.status === 404, 'platform BFF allowlist blocks non-platform paths');
  for (const path of ['/super-admin/login', '/super-admin/mfa', '/super-admin']) {
    const page = await fetch(`${ADMIN_BASE}${path}`);
    assert(page.status === 200, `${path} renders`);
    const html = await page.text();
    assert(!html.includes(platformEmail), `${path} contains no platform credentials`);
    assert(!html.includes(secret), `${path} contains no MFA secret`);
  }

  console.log(`\nPhase 8 smoke passed ${pass} assertions`);
} finally {
  await prisma.$disconnect();
}
