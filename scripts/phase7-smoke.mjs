// Live HTTP smoke for Phase 7. Requires a running API, member PWA, real
// Postgres, Redis and SMTP (Mailpit). It creates throwaway organizations and
// members through the public API and asserts persistence directly with Prisma.
// Usage: corepack pnpm smoke:phase7 (loads .env via scripts/with-env.mjs).
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const PWA_BASE = process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const MEMBER_ORIGIN = process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100';
const MAILPIT = process.env.MAILPIT_WEB ?? 'http://localhost:8025';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;

const jars = new Map([
  ['staff', new Map()],
  ['memberA', new Map()],
  ['memberB', new Map()],
  ['other', new Map()],
  ['anon', new Map()],
]);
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
    jarName = 'staff',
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
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(rawBody !== undefined
      ? { body: rawBody }
      : body === undefined
        ? {}
        : { body: JSON.stringify(body) }),
  });
  rememberCookies(jarName, response);
  const payload = await response.json();
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} → ${expect}`, {
      status: response.status,
      payload,
    });
  }
  if (code !== undefined) {
    assert(payload.error?.code === code, `${method} ${path} error ${code}`, payload);
  }
  if (check) check(payload.data ?? payload);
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

async function fetchText(path, options = {}) {
  const response = await fetch(`${PWA_BASE}${path}`, options);
  const text = await response.text();
  return { status: response.status, text, response };
}

async function invitationToken(email) {
  const inbox = await (await fetch(`${MAILPIT}/api/v1/messages`)).json();
  const message = (inbox.messages ?? [])
    .filter((item) => item.To?.some((to) => to.Address?.toLowerCase() === email.toLowerCase()))
    .filter((item) => /member portal invitation/i.test(item.Subject ?? ''))
    .sort((a, b) => Date.parse(b.Created) - Date.parse(a.Created))[0];
  assert(Boolean(message), `Mailpit received the member invitation for ${email}`);
  const detail = await (await fetch(`${MAILPIT}/api/v1/message/${message.ID}`)).json();
  assert(detail.Text?.includes(MEMBER_ORIGIN), 'invitation link points to the member PWA');
  const token = detail.Text?.match(/[?&]token=([^\s&]+)/)?.[1];
  assert(Boolean(token), 'invitation link carries a single-use token');
  return decodeURIComponent(token);
}

async function webhook(body, signature, eventId) {
  const response = await fetch(`${BASE}/api/v1/webhooks/razorpay`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-razorpay-signature': signature,
      'x-razorpay-event-id': eventId,
    },
    body,
  });
  return { status: response.status, payload: await response.json() };
}

const prisma = new PrismaClient();
const suffix = randomUUID().slice(0, 8);
const password = 'MemberSmoke-Passphrase-2026';
const staffPassword = 'SmokeTest-Passphrase-2026';

try {
  console.log(`Phase 7 live smoke against ${BASE} and ${PWA_BASE}`);
  assert(Boolean(WEBHOOK_SECRET), 'RAZORPAY_WEBHOOK_SECRET is configured');

  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  // --- Tenant + member provisioning -----------------------------------------
  const registered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 7 Smoke Owner',
    email: `smoke7-owner-${suffix}@example.invalid`,
    password: staffPassword,
    organizationName: `Smoke Org 7 ${suffix}`,
  }, {
    expect: 201,
    check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
  });
  const orgId = registered.payload.data.organizations[0].organizationId;
  await verifyAndLogin(registered.payload.data.user.email, staffPassword, { jarName: 'staff' });
  const outlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200 });
  const outletId = outlets.payload.data[0]?.id;
  assert(Boolean(outletId), 'owner has an outlet');

  const emailA = `smoke7-a-${suffix}@example.invalid`;
  const emailB = `smoke7-b-${suffix}@example.invalid`;
  const memberA = await call('POST', '/api/v1/members', {
    memberCode: `P7A-${suffix}`,
    name: 'Portal Member A',
    email: emailA,
    phone: '+919900000001',
    outletId,
  }, { expect: 201 });
  const memberB = await call('POST', '/api/v1/members', {
    memberCode: `P7B-${suffix}`,
    name: 'Portal Member B',
    email: emailB,
    phone: '+919900000002',
    outletId,
  }, { expect: 201 });
  const memberAId = memberA.payload.data.id;
  const memberBId = memberB.payload.data.id;
  assert(Boolean(memberAId && memberBId), 'two real member rows created');

  // --- Staff-issued invitations ---------------------------------------------
  await call('POST', '/api/v1/member-invitations', { memberId: memberAId }, { expect: 201 });
  await call('POST', '/api/v1/member-invitations', { memberId: memberBId }, { expect: 201 });
  const tokenA = await invitationToken(emailA);
  const tokenB = await invitationToken(emailB);
  assert(tokenA !== tokenB, 'invitations use different single-use tokens');

  const acceptedA = await call('POST', '/api/v1/member-invitations/accept', {
    token: tokenA,
    password,
    name: 'Portal Member A',
  }, { jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 200 });
  const acceptedB = await call('POST', '/api/v1/member-invitations/accept', {
    token: tokenB,
    password,
    name: 'Portal Member B',
  }, { jarName: 'memberB', origin: MEMBER_ORIGIN, expect: 200 });
  assert(acceptedA.payload.data.member.id === memberAId, 'member A invitation linked to member A');
  assert(acceptedB.payload.data.member.id === memberBId, 'member B invitation linked to member B');
  assert(acceptedA.payload.data.organization.id === orgId, 'member session has the issuing tenant');

  const memberCookies = acceptedA.response.headers.getSetCookie();
  assert(
    memberCookies.some((item) => /^gym_member_access=/.test(item) && /HttpOnly/i.test(item)),
    'member access cookie is httpOnly',
  );
  assert(
    memberCookies.some((item) => /^gym_member_refresh=/.test(item) && /HttpOnly/i.test(item)),
    'member refresh cookie is httpOnly',
  );
  assert(!JSON.stringify(acceptedA.payload).includes(tokenA), 'accept response never returns the invite token');
  assert(!JSON.stringify(acceptedA.payload).includes(password), 'accept response never returns the password');

  const replay = await call('POST', '/api/v1/member-invitations/accept', {
    token: tokenA,
    password,
  }, { jarName: 'anon', origin: MEMBER_ORIGIN, expect: 400, code: 'MEMBER_INVITATION_INVALID' });
  void replay;

  const inviteA = await prisma.memberInvitation.findFirstOrThrow({
    where: { organizationId: orgId, memberId: memberAId, status: 'ACCEPTED' },
  });
  assert(inviteA.tokenHash !== tokenA, 'invitation token stored only as a hash');
  const linked = await prisma.member.findUniqueOrThrow({ where: { id: memberAId } });
  assert(Boolean(linked.userId), 'member row is linked to a real portal user');

  // --- Distinct member sessions and CSRF ------------------------------------
  await call('GET', '/api/v1/member/auth/me', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.member.id === memberAId, 'member /auth/me resolves the session member'),
  });
  await call('POST', '/api/v1/member/auth/login', { email: emailA, password }, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.member.id === memberAId, 'password login resolves the same member'),
  });
  await call('GET', '/api/v1/member/profile', undefined, {
    jarName: 'staff',
    expect: 401,
    code: 'MEMBER_AUTH_REQUIRED',
  });
  await call('GET', '/api/v1/members', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 401,
  });
  await call('POST', '/api/v1/member/support', { subject: 'Cross origin', message: 'Must be rejected' }, {
    jarName: 'memberA',
    origin: 'https://evil.example',
    expect: 403,
    code: 'CSRF_FAILED',
  });

  // --- Member A cannot act as member B --------------------------------------
  const foreignOrgId = randomUUID();
  await call('GET', `/api/v1/member/profile?memberId=${memberBId}&organizationId=${foreignOrgId}`, undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    headers: { 'X-Organization-Id': foreignOrgId, 'X-Outlet-Id': randomUUID() },
    expect: 200,
    check: (data) => {
      assert(data.id === memberAId, 'query/header memberId smuggling still returns member A');
      assert(data.organization.id === orgId, 'header tenant smuggling cannot change the member org');
    },
  });
  await call('POST', '/api/v1/member/support', {
    subject: 'Hidden owner',
    message: 'This memberId must not be accepted',
    memberId: memberBId,
  }, { jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 400 });

  const supportA = await call('POST', '/api/v1/member/support', {
    subject: 'Member A request',
    message: 'Only member A should see this request',
  }, { jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 201 });
  const supportB = await call('POST', '/api/v1/member/support', {
    subject: 'Member B request',
    message: 'Only member B should see this request',
  }, { jarName: 'memberB', origin: MEMBER_ORIGIN, expect: 201 });
  assert(supportA.payload.data.memberId === undefined, 'support response exposes no foreign member id');
  const supportList = await call('GET', '/api/v1/member/support', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => {
      assert(data.some((row) => row.id === supportA.payload.data.id), 'member A sees own support request');
      assert(!data.some((row) => row.id === supportB.payload.data.id), 'member A cannot see member B support');
    },
  });
  void supportList;
  const supportDb = await prisma.memberSupportRequest.findUniqueOrThrow({
    where: { id: supportA.payload.data.id },
  });
  assert(supportDb.memberId === memberAId && supportDb.organizationId === orgId, 'support row is owned by member A');

  // --- Real tenant-scoped device registration -------------------------------
  const deviceToken = `smoke-device-${randomUUID()}-${randomUUID()}`;
  const deviceA = await call('POST', '/api/v1/member/devices', {
    platform: 'WEB',
    token: deviceToken,
  }, { jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 201 });
  await call('POST', '/api/v1/member/devices', {
    platform: 'ANDROID',
    token: `smoke-device-${randomUUID()}-${randomUUID()}`,
  }, { jarName: 'memberB', origin: MEMBER_ORIGIN, expect: 201 });
  await call('DELETE', `/api/v1/member/devices/${deviceA.payload.data.id}`, undefined, {
    jarName: 'memberB',
    origin: MEMBER_ORIGIN,
    expect: 404,
    code: 'MEMBER_RESOURCE_NOT_FOUND',
  });
  await call('GET', '/api/v1/member/devices', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.length === 1 && data[0].id === deviceA.payload.data.id, 'member A sees only own device'),
  });
  const deviceDb = await prisma.memberDevice.findUniqueOrThrow({ where: { id: deviceA.payload.data.id } });
  assert(deviceDb.tokenHash !== deviceToken, 'raw push token is never stored');

  // --- Notifications are scoped to the member -------------------------------
  const noticeA = await prisma.notificationMessage.create({
    data: {
      organizationId: orgId,
      memberId: memberAId,
      channel: 'EMAIL',
      recipient: emailA,
      purpose: 'UTILITY',
      status: 'SENT',
    },
  });
  await prisma.notificationMessage.create({
    data: {
      organizationId: orgId,
      memberId: memberBId,
      channel: 'EMAIL',
      recipient: emailB,
      purpose: 'UTILITY',
      status: 'SENT',
    },
  });
  await call('GET', '/api/v1/member/notifications', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => {
      assert(data.some((row) => row.id === noticeA.id), 'member A sees own notification');
      assert(data.length === 1, 'member A notification list has no member B rows');
    },
  });

  // --- Self-service reads are real and member-scoped ------------------------
  await call('GET', '/api/v1/member/card', undefined, {
    jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 200,
    check: (data) => assert(data.member.id === memberAId, 'member card resolves the session member'),
  });
  for (const path of ['/api/v1/member/membership', '/api/v1/member/workouts', '/api/v1/member/diet', '/api/v1/member/progress', '/api/v1/member/classes']) {
    await call('GET', path, undefined, { jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 200 });
  }
  const referral = await call('POST', '/api/v1/member/referrals', { invitedEmail: `friend-${suffix}@example.invalid` }, {
    jarName: 'memberA', origin: MEMBER_ORIGIN, expect: 201,
  });
  const referralDb = await prisma.memberReferral.findUniqueOrThrow({ where: { id: referral.payload.data.id } });
  assert(referralDb.memberId === memberAId, 'referral link is tracked for member A');

  // --- Membership, short-lived QR and one-time check-in ---------------------
  const plan = await call('POST', '/api/v1/membership-plans', {
    name: `Portal Plan ${suffix}`,
    category: 'MEMBERSHIP',
    durationMonths: 12,
    initialPrice: 1000,
  }, { expect: 201 });
  const planVersionId = plan.payload.data.currentVersion.id;
  const assigned = await call('POST', `/api/v1/members/${memberAId}/memberships`, {
    planVersionId,
    paidAmount: 1000,
  }, { expect: 201 });
  await call('POST', `/api/v1/memberships/${assigned.payload.data.id}/activate`, undefined, { expect: 201 });

  const qr = await call('POST', '/api/v1/member/qr', { memberId: memberBId }, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 201,
  });
  const claims = JSON.parse(Buffer.from(qr.payload.data.token.split('.')[0], 'base64url').toString());
  assert(claims.memberId === memberAId, 'body memberId cannot alter signed QR claims');
  assert(claims.organizationId === orgId, 'QR is bound to the member tenant');
  assert(claims.exp * 1000 - Date.now() <= 61_000, 'member QR TTL is at most 60 seconds');
  await call('POST', '/api/v1/attendance/qr/check-in', { token: qr.payload.data.token }, { expect: 201 });
  await call('POST', '/api/v1/attendance/qr/check-in', { token: qr.payload.data.token }, {
    expect: 409,
    code: 'QR_TOKEN_REPLAY',
  });
  const expiring = await call('POST', '/api/v1/member/qr', {}, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 201,
  });
  const expiringClaims = JSON.parse(
    Buffer.from(expiring.payload.data.token.split('.')[0], 'base64url').toString(),
  );
  const lifetimeMs = expiringClaims.exp * 1000 - Date.now();
  assert(lifetimeMs > 0 && lifetimeMs <= 61_000, 'fresh member QR is short-lived');
  await new Promise((resolve) => setTimeout(resolve, lifetimeMs + 1200));
  await call('POST', '/api/v1/attendance/qr/check-in', { token: expiring.payload.data.token }, {
    expect: 401,
    code: 'QR_TOKEN_EXPIRED',
  });
  await call('GET', '/api/v1/member/attendance', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.some((row) => row.method === 'QR'), 'member sees the QR check-in'),
  });

  // --- Renewal checkout reuses the signed Phase 3 gateway path ---------------
  const checkout = await call('POST', '/api/v1/member/renewal/checkout', {}, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 201,
    check: (data) => {
      assert(data.mode === 'mock', 'local checkout uses the mock gateway');
      assert(Boolean(data.orderId && data.invoiceId), 'checkout returns order and invoice ids');
    },
  });
  const payment = await prisma.payment.findFirstOrThrow({
    where: { organizationId: orgId, gatewayOrderId: checkout.payload.data.orderId },
  });
  const captureBody = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: `pay_${randomUUID()}`,
          order_id: payment.gatewayOrderId,
          amount: Math.round(Number(checkout.payload.data.amount) * 100),
          status: 'captured',
        },
      },
      notes: { organizationId: randomUUID() },
    },
  });
  const signature = createHmac('sha256', WEBHOOK_SECRET).update(captureBody).digest('hex');
  const eventId = `evt_${randomUUID()}`;
  const firstCapture = await webhook(captureBody, signature, eventId);
  assert(firstCapture.status === 201, 'signed renewal webhook accepted', firstCapture);
  assert(firstCapture.payload.data.duplicate === false, 'first renewal capture changes state');
  const replayCapture = await webhook(captureBody, signature, eventId);
  assert(replayCapture.payload.data.duplicate === true, 'webhook replay is reported duplicate');
  const captured = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
  assert(captured.status === 'CAPTURED', 'renewal payment captured in the database');
  const paidInvoice = await prisma.invoice.findUniqueOrThrow({ where: { id: checkout.payload.data.invoiceId } });
  assert(paidInvoice.memberId === memberAId, 'renewal invoice belongs to member A');
  await call('GET', '/api/v1/member/invoices', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.some((row) => row.id === paidInvoice.id), 'member sees the renewal invoice'),
  });
  await call('GET', '/api/v1/member/payments', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    expect: 200,
    check: (data) => assert(data.some((row) => row.id === payment.id), 'member sees the captured payment'),
  });

  // --- Same-origin BFF keeps httpOnly cookies invisible to JavaScript --------
  const bffMe = await fetch(`${PWA_BASE}/api/member/api/v1/member/auth/me`, {
    headers: {
      Accept: 'application/json',
      Origin: MEMBER_ORIGIN,
      Cookie: cookieHeader('memberA'),
    },
  });
  const bffPayload = await bffMe.json();
  assert(bffMe.status === 200, 'member PWA BFF proxies an authenticated read', bffPayload);
  assert(bffPayload.data.member.id === memberAId, 'BFF reads the same member session');
  assert(bffMe.headers.get('cache-control') === 'no-store', 'BFF responses are never cached');
  assert(!Object.keys(bffPayload.data).includes('accessToken'), 'BFF response contains no token');
  const blockedBff = await fetch(`${PWA_BASE}/api/member/api/v1/members`, {
    headers: { Accept: 'application/json', Origin: MEMBER_ORIGIN, Cookie: cookieHeader('staff') },
  });
  assert(blockedBff.status === 404, 'BFF allowlist blocks staff API paths');

  // --- Installable PWA and offline shell only --------------------------------
  const manifestResult = await fetchText('/manifest.webmanifest');
  assert(manifestResult.status === 200, 'PWA manifest is served');
  const manifest = JSON.parse(manifestResult.text);
  assert(manifest.display === 'standalone' && manifest.start_url === '/', 'manifest is installable');
  assert(
    manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png') &&
      manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png'),
    'Android install icons are present',
  );
  const appleIcon = await fetch(`${PWA_BASE}/apple-touch-icon.png`);
  assert(appleIcon.status === 200, 'iOS apple-touch-icon is served');
  const home = await fetchText('/');
  assert(home.status === 200, 'member PWA renders');
  assert(home.text.includes('/manifest.webmanifest'), 'PWA registers its manifest');
  assert(!home.text.includes('gym_member_access'), 'server-rendered HTML contains no member cookie');
  assert(!home.text.includes(emailA), 'server-rendered HTML contains no member email');
  const offline = await fetchText('/offline');
  assert(offline.status === 200, 'offline shell is served');
  assert(!offline.text.includes(emailA), 'offline shell contains no member data');
  const sw = await fetchText('/sw.js');
  assert(sw.status === 200, 'service worker is served from the app root');
  assert(sw.text.includes("self.addEventListener('install'"), 'service worker installs an offline shell');
  assert(sw.text.includes("'/manifest.webmanifest'"), 'service worker pre-caches the manifest');
  assert(!sw.text.includes('/api/'), 'service worker never caches API routes');
  assert(!sw.text.includes('member/auth'), 'service worker never caches auth routes');

  // --- Cross-tenant staff cannot invite a foreign member --------------------
  const other = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 7 Other Owner',
    email: `smoke7-other-${suffix}@example.invalid`,
    password: staffPassword,
    organizationName: `Other Org 7 ${suffix}`,
  }, { jarName: 'other', expect: 201 });
  await verifyAndLogin(other.payload.data.user.email, staffPassword, { jarName: 'other' });
  const otherOrgId = other.payload.data.organizations[0].organizationId;
  const headerLeak = await call('GET', '/api/v1/member/profile', undefined, {
    jarName: 'memberA',
    origin: MEMBER_ORIGIN,
    headers: { 'X-Organization-Id': otherOrgId },
    expect: 200,
    check: (data) => assert(data.organization.id === orgId, 'foreign X-Organization-Id is ignored'),
  });
  void headerLeak;
  await call('POST', '/api/v1/member-invitations', { memberId: memberAId }, {
    jarName: 'other',
    expect: 404,
  });

  console.log(`\nPhase 7 smoke passed ${pass} assertions`);
} finally {
  await prisma.$disconnect();
}
