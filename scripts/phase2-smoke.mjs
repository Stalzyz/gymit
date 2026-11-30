// Live HTTP smoke for Phase 2. Requires a running API with real Postgres/Redis.
// Usage: corepack pnpm smoke:phase2   (loads .env via scripts/with-env.mjs)
// Creates one throwaway organization and its records; never uses seeded demo data.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const jar = new Map();
const prisma = new PrismaClient();
let pass = 0;

function assert(condition, label, detail) {
  if (!condition) throw new Error(`FAIL ${label}${detail ? `: ${JSON.stringify(detail)}` : ''}`);
  pass += 1;
  console.log(`  ok ${label}`);
}

async function call(method, path, body, { expect, code, check } = {}) {
  const headers = { Accept: 'application/json', Origin: ORIGIN };
  if (jar.size) headers.Cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const index = pair.indexOf('=');
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  const payload = await response.json();
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} → ${expect}`, { status: response.status, payload });
  }
  if (code !== undefined) {
    assert(payload.error?.code === code, `${method} ${path} error ${code}`, payload);
  }
  if (check) check(payload.data ?? payload);
  return { status: response.status, payload };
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

const suffix = randomUUID().slice(0, 8);
const digits = BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-9);
const email = `smoke-${suffix}@example.invalid`;
const password = 'SmokeTest-Passphrase-2026';

console.log(`Phase 2 live smoke against ${BASE}`);
await call('GET', '/health', undefined, {
  expect: 200,
  check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
});

const registered = await call('POST', '/api/v1/auth/register', {
  name: 'Phase 2 Smoke',
  email,
  password,
  organizationName: `Smoke Org ${suffix}`,
}, {
  expect: 201,
  check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
});
const org = registered.payload.data.organizations[0];
await verifyAndLogin(email, password);
assert(jar.has('gym_access'), 'access cookie issued');

await call('GET', '/api/v1/auth/me', undefined, {
  expect: 200,
  check: (data) => assert(data.organizations?.[0]?.organizationId === org.organizationId, 'auth/me org matches'),
});

const outlets = await call('GET', '/api/v1/outlets', undefined, {
  expect: 200,
  check: (data) => assert(Array.isArray(data) && data.length >= 1, 'default outlet exists'),
});
const outletId = outlets.payload.data[0].id;

const member = await call('POST', '/api/v1/members', {
  memberCode: `SM-${suffix}`,
  name: 'Smoke Member',
  phone: `+919${digits}`,
  outletId,
}, {
  expect: 201,
  check: (data) => assert(data.status === 'ACTIVE', 'member created active'),
});
const memberId = member.payload.data.id;

await call('GET', `/api/v1/members/${memberId}/profile`, undefined, {
  expect: 404,
  code: 'MEMBER_PROFILE_NOT_FOUND',
});
await call('PATCH', `/api/v1/members/${memberId}/profile`, { goals: 'Strength', medicalNotes: 'None' }, {
  expect: 200,
});
await call('GET', `/api/v1/members/${memberId}/profile`, undefined, {
  expect: 200,
  check: (data) => assert(data.goals === 'Strength', 'profile GET returns saved goals'),
});

const plan = await call('POST', '/api/v1/membership-plans', {
  name: `Smoke Plan ${suffix}`,
  category: 'MEMBERSHIP',
  durationMonths: 1,
  initialPrice: 1999,
  taxRate: 0.18,
}, {
  expect: 201,
  check: (data) => assert(data.currentVersion?.version === 1, 'plan version 1 created'),
});
const planVersionId = plan.payload.data.currentVersion.id;
const planId = plan.payload.data.id;
await call('POST', `/api/v1/membership-plans/${planId}/versions`, {
  price: 2499,
  effectiveFrom: new Date(Date.now() + 86400000).toISOString(),
}, {
  expect: 201,
  check: (data) => assert(data.version === 2, 'immutable plan version 2 created'),
});
await call('GET', '/api/v1/membership-plans/catalogue', undefined, {
  expect: 200,
  check: (data) => assert(Array.isArray(data) && data.some((row) => row.id === planId), 'catalogue includes plan'),
});

const membership = await call('POST', `/api/v1/members/${memberId}/memberships`, {
  planVersionId,
  paidAmount: 1999,
}, {
  expect: 201,
  check: (data) => assert(data.status === 'PENDING_PAYMENT', 'new membership is PENDING_PAYMENT'),
});
const membershipId = membership.payload.data.id;

await call('POST', `/api/v1/memberships/${membershipId}/activate`, {}, {
  expect: 201,
  check: (data) => assert(data.status === 'ACTIVE', 'activate → ACTIVE'),
});
await call('POST', `/api/v1/memberships/${membershipId}/freeze`, { reason: 'Smoke travel' }, {
  expect: 201,
  check: (data) => assert(data.status === 'FROZEN', 'freeze → FROZEN'),
});
const unfrozen = await call('POST', `/api/v1/memberships/${membershipId}/unfreeze`, {}, {
  expect: 201,
  check: (data) => assert(data.status === 'ACTIVE', 'unfreeze → ACTIVE'),
});
await call('GET', `/api/v1/memberships/${membershipId}`, undefined, {
  expect: 200,
  check: (data) => assert(
    Array.isArray(data.freezes) && data.freezes.length === 1 &&
      Array.isArray(data.history) && data.history.length >= 3,
    'detail includes freezes + history',
  ),
});
assert(unfrozen.payload.data.expiryDate >= membership.payload.data.expiryDate, 'freeze extends expiry');
await call('GET', '/api/v1/memberships/expiring?days=30', undefined, { expect: 200 });

const checkedIn = await call('POST', '/api/v1/attendance/check-in', {
  memberId,
  outletId,
  method: 'MANUAL',
}, {
  expect: 201,
  check: (data) => assert(data.memberId === memberId && data.checkOut === null, 'manual check-in recorded'),
});
await call('POST', '/api/v1/attendance/check-in', { memberId, outletId, method: 'MANUAL' }, {
  expect: 409,
  check: (payload) => assert(
    payload.error?.code === 'DUPLICATE_CHECK_IN',
    'duplicate active check-in blocked',
    payload.error,
  ),
});
await call('POST', '/api/v1/attendance/check-out', { memberId }, {
  expect: 201,
  check: (data) => assert(
    data.id === checkedIn.payload.data.id && data.checkOut !== null,
    'check-out closes same record',
  ),
});
await call('GET', '/api/v1/attendance/inside', undefined, { expect: 200 });
await call('GET', '/api/v1/attendance/report', undefined, { expect: 200 });

const qr = await call('POST', '/api/v1/attendance/qr/token', { memberId }, {
  expect: 201,
  check: (data) => assert(typeof data.token === 'string' && data.token.length > 10, 'signed QR token issued'),
});
const token = qr.payload.data.token;
await call('POST', '/api/v1/attendance/qr/verify', { token }, {
  expect: 201,
  check: (data) => assert(
    data.memberId === memberId && data.organizationId === org.organizationId,
    'QR verifies claims',
  ),
});
await call('POST', '/api/v1/attendance/qr/check-in', { token }, {
  expect: 201,
  check: (data) => assert(data.method === 'QR', 'QR check-in recorded'),
});
await call('POST', '/api/v1/attendance/qr/check-in', { token }, {
  expect: 409,
  code: 'QR_TOKEN_REPLAY',
});
await call('POST', '/api/v1/attendance/check-out', { memberId }, { expect: 201 });

const device = await call('POST', '/api/v1/attendance/devices', {
  outletId,
  deviceIdentifier: `SMOKE-${suffix}`,
  provider: 'MOCK',
  credentials: { secret: 'smoke-only' },
}, {
  expect: 201,
  check: (data) => assert(data.provider === 'MOCK', 'mock device created'),
});
const deviceId = device.payload.data.id;
await call('POST', `/api/v1/attendance/devices/${deviceId}/test`, {}, { expect: 201 });
const eventBody = {
  eventId: randomUUID(),
  payload: { memberId, method: 'BIOMETRIC' },
};
await call('POST', `/api/v1/attendance/devices/${deviceId}/events`, eventBody, {
  expect: 201,
  check: (data) => assert(data.method === 'BIOMETRIC', 'device event check-in recorded'),
});
await call('POST', `/api/v1/attendance/devices/${deviceId}/events`, eventBody, {
  expect: 200,
  check: (data) => assert(
    data.duplicate === true,
    'device event replay returns stored result with duplicate:true',
  ),
});
await call('POST', '/api/v1/attendance/check-out', { memberId }, { expect: 201 });

await call('POST', '/api/v1/members', {
  organizationId: org.organizationId,
  memberCode: `SM-${suffix}-X`,
  name: 'Smuggle',
  phone: `+919${digits.slice(1)}`,
}, {
  expect: 400,
  code: 'ORGANIZATION_ID_NOT_ALLOWED',
});

const docs = await call('GET', '/api/docs-json', undefined, { expect: 200 });
const paths = Object.keys(docs.payload.paths ?? {});
for (const path of [
  '/api/v1/members',
  '/api/v1/membership-plans',
  '/api/v1/memberships/{id}/activate',
  '/api/v1/attendance/qr/check-in',
  '/api/v1/attendance/devices/{id}/events',
]) {
  assert(paths.includes(path), `OpenAPI exposes ${path}`);
}

console.log(`Phase 2 live smoke passed: ${pass} assertions`);
await prisma.$disconnect();
