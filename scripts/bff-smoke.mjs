// Browser-path smoke test: every request goes through the admin BFF on :3000,
// exactly as the Next.js forms do. Requires a running admin + API and the
// Docker Postgres. Creates one throwaway tenant; never uses demo data.
//
// Usage: corepack pnpm smoke:bff
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

if (process.env.NODE_ENV === 'production') {
  throw new Error('smoke:bff refuses to run with NODE_ENV=production');
}

const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const prisma = new PrismaClient();
const jar = new Map();
let pass = 0;
const failures = [];

function assert(condition, label, detail) {
  if (condition) {
    pass += 1;
    console.log(`  ok ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label}`, detail ?? '');
  }
}

async function call(method, path, body, { expect } = {}) {
  const headers = { Accept: 'application/json', Origin: ORIGIN };
  if (jar.size) headers.Cookie = [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'manual',
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [pair] = cookie.split(';');
    const separator = pair.indexOf('=');
    if (separator > 0) jar.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = text;
  }
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} -> ${expect}`, {
      status: response.status,
      payload,
    });
  }
  return { status: response.status, payload };
}

const suffix = randomUUID().slice(0, 8);
const email = `bff-${suffix}@example.invalid`;
const password = 'BffSmoke-Passphrase-2026';

console.log(`BFF smoke against ${ORIGIN}`);
const registered = await call('POST', '/api/auth/register', {
  name: 'BFF Smoke Owner',
  email,
  password,
  organizationName: `BFF Gym ${suffix}`,
});
assert(registered.status === 201, 'register through BFF 201', registered);

// Registration intentionally issues no session until the email is verified.
await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
const login = await call('POST', '/api/auth/login', { email, password });
assert(login.status === 200, 'login through BFF 200', login);
assert(jar.has('gym_access'), 'httpOnly access cookie issued');

const me = await call('GET', '/api/auth/me');
assert(me.status === 200, 'auth/me through BFF 200', me);
const organizationId = me.payload?.data?.organizations?.[0]?.organizationId;
const userId = me.payload?.data?.user?.id;
assert(Boolean(organizationId), 'session contains organization', me.payload);

const outlets = await call('GET', '/api/tenant/api/v1/outlets');
assert(
  outlets.status === 200 && Array.isArray(outlets.payload?.data) && outlets.payload.data.length > 0,
  'typed tenant path reaches outlets',
  outlets,
);
const outletId = outlets.payload?.data?.[0]?.id;

const memberCode = `BFF-${suffix}`;
const member = await call('POST', '/api/tenant/api/v1/members', {
  memberCode,
  name: 'BFF Smoke Member',
  phone: '9876500011',
  outletId,
});
assert(member.status === 201, 'create member through BFF 201', member);
const memberId = member.payload?.data?.id;
assert(Boolean(memberId), 'member id returned');

const memberList = await call(
  'GET',
  `/api/tenant/api/v1/members?search=${encodeURIComponent(memberCode)}`,
);
assert(
  memberList.status === 200 &&
    memberList.payload?.data?.some((item) => item.id === memberId),
  'created member appears in list',
  memberList,
);

const profile = await call('PATCH', `/api/tenant/api/v1/members/${memberId}/profile`, {
  emergencyContactName: 'BFF Contact',
  goals: 'strength',
});
assert(profile.status === 200, 'member profile saves through BFF', profile);

const settings = await call('PATCH', `/api/tenant/api/v1/organizations/${organizationId}`, {
  address: '1 BFF Street',
  email: 'owner@example.invalid',
  website: 'https://example.invalid',
});
assert(settings.status === 200, 'organization settings save through BFF', settings);

const plan = await call('POST', '/api/tenant/api/v1/membership-plans', {
  name: `BFF Plan ${suffix}`,
  category: 'MEMBERSHIP',
  durationMonths: 1,
  initialPrice: 1500,
});
assert(plan.status === 201, 'create membership plan through BFF 201', plan);

const candidates = await call('GET', '/api/tenant/api/v1/fitness/trainers/candidates');
assert(
  candidates.status === 200 && Array.isArray(candidates.payload?.data),
  'trainer candidate picker loads',
  candidates,
);
const ownerCandidate = candidates.payload?.data?.find((candidate) => candidate.userId === userId);
assert(Boolean(ownerCandidate?.organizationUserId), 'owner appears as a selectable staff member');

const trainer = await call('POST', '/api/tenant/api/v1/fitness/trainers', {
  organizationUserId: ownerCandidate?.organizationUserId,
  outletId,
  specialization: 'Strength',
});
assert(trainer.status === 201, 'create trainer from picker value 201', trainer);
const trainerId = trainer.payload?.data?.id;
if (trainerId) {
  const slot = await call('POST', `/api/tenant/api/v1/fitness/trainers/${trainerId}/availability`, {
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '17:00',
  });
  assert(slot.status === 201, 'trainer availability 201', slot);
}

const attendanceDevices = await call('GET', '/api/tenant/api/v1/attendance/devices');
assert(attendanceDevices.status === 200, 'attendance BFF root is allowed', attendanceDevices);

const integrations = await call('GET', '/api/tenant/api/v1/integrations/email');
assert(integrations.status === 200, 'integrations BFF root is allowed', integrations);

const automation = await call('GET', '/api/tenant/api/v1/automation/workflows');
assert(automation.status === 200, 'automation BFF root is allowed', automation);

const inventory = await call('GET', '/api/tenant/api/v1/inventory/products');
assert(inventory.status === 200, 'inventory BFF root is allowed', inventory);

const product = await call('POST', '/api/tenant/api/v1/inventory/products', {
  sku: `BFF-${suffix}`,
  name: 'BFF Retail Product',
  salePrice: '199.00',
  taxRate: '18',
  trackInventory: true,
});
assert(product.status === 201, 'create retail product through BFF 201', product);
const productId = product.payload?.data?.id;
if (productId) {
  const stock = await call(
    'POST',
    `/api/tenant/api/v1/inventory/products/${productId}/stock-adjustments`,
    { outletId, movementType: 'OPENING', quantityDelta: 5, reason: 'BFF opening stock' },
  );
  assert(stock.status === 201, 'adjust retail stock through BFF 201', stock);
}

const orderKey = `BFF-ORDER-${suffix}`;
let orderId = null;
if (productId) {
  const order = await call('POST', '/api/tenant/api/v1/orders', {
    outletId,
    source: 'MANUAL',
    customerName: 'BFF Walk-in',
    idempotencyKey: orderKey,
    lines: [{ productId, quantity: 1, unitPrice: '199.00' }],
  });
  assert(order.status === 201, 'create POS order through BFF 201', order);
  orderId = order.payload?.data?.id ?? null;
  const replay = await call('POST', '/api/tenant/api/v1/orders', {
    outletId,
    source: 'MANUAL',
    customerName: 'BFF Walk-in',
    idempotencyKey: orderKey,
    lines: [{ productId, quantity: 1, unitPrice: '199.00' }],
  });
  assert(
    replay.status === 201 && replay.payload?.data?.id === orderId,
    'replayed POS idempotency key returns the same order',
    replay,
  );
  const orderList = await call('GET', `/api/tenant/api/v1/orders?outletId=${outletId}`);
  assert(
    orderList.status === 200 && orderList.payload?.data?.some((item) => item.id === orderId),
    'created POS order appears in list',
    orderList,
  );
  const productAfter = await call('GET', `/api/tenant/api/v1/inventory/products/${productId}`);
  const stockAfter = productAfter.payload?.data?.balances?.find(
    (balance) => balance.outletId === outletId,
  );
  assert(
    stockAfter?.quantityOnHand === 4,
    'idempotent replay decrements stock exactly once',
    productAfter,
  );
  const completed = await call('PATCH', `/api/tenant/api/v1/orders/${orderId}/complete`, {});
  assert(
    completed.status === 200 && completed.payload?.data?.status === 'COMPLETED',
    'complete POS order through BFF',
    completed,
  );
}

const enquiry = await call('POST', '/api/tenant/api/v1/enquiries', {
  name: 'BFF Smoke Lead',
  phone: '9876500012',
});
assert([200, 201].includes(enquiry.status), 'create enquiry through BFF', enquiry);

const category = await call('POST', '/api/tenant/api/v1/expense-categories', {
  name: `BFF Expense ${suffix}`,
});
assert([200, 201].includes(category.status), 'create expense category through BFF', category);
if (category.payload?.data?.id) {
  const expense = await call('POST', '/api/tenant/api/v1/expenses', {
    categoryId: category.payload.data.id,
    amount: '250.00',
    description: 'BFF smoke electricity',
    date: new Date().toISOString().slice(0, 10),
  });
  assert([200, 201].includes(expense.status), 'create expense through BFF', expense);
}

const roles = await call('GET', '/api/tenant/api/v1/roles');
assert(roles.status === 200 && Array.isArray(roles.payload?.data), 'roles load through BFF');
const trainerRole = roles.payload?.data?.find((role) => role.name === 'Trainer');
assert(Boolean(trainerRole?.id), 'Trainer role exists');
if (trainerRole?.id) {
  const invite = await call('POST', '/api/tenant/api/v1/invitations', {
    email: `bff-trainer-${suffix}@example.invalid`,
    roleId: trainerRole.id,
  });
  assert([200, 201].includes(invite.status), 'invite trainer through BFF', invite);
}

// Cross-tenant fail-closed probe.
const otherEmail = `bff-other-${suffix}@example.invalid`;
const other = await call('POST', '/api/auth/register', {
  name: 'BFF Other Owner',
  email: otherEmail,
  password,
  organizationName: `BFF Other Gym ${suffix}`,
});
assert(other.status === 201, 'second tenant registers', other);
await prisma.user.update({ where: { email: otherEmail }, data: { emailVerifiedAt: new Date() } });
jar.clear();
const otherLogin = await call('POST', '/api/auth/login', { email: otherEmail, password });
assert(otherLogin.status === 200, 'second tenant login 200', otherLogin);
const otherMembers = await call(
  'GET',
  `/api/tenant/api/v1/members?search=${encodeURIComponent(memberCode)}`,
);
assert(
  otherMembers.status === 200 &&
    Array.isArray(otherMembers.payload?.data) &&
    otherMembers.payload.data.length === 0,
  'first tenant member is invisible to second tenant',
  otherMembers,
);

const otherMe = await call('GET', '/api/auth/me');
const otherOrganizationId = otherMe.payload?.data?.organizations?.[0]?.organizationId;
const otherOutlets = await call('GET', '/api/tenant/api/v1/outlets');
const otherOutletId = otherOutlets.payload?.data?.[0]?.id;
if (orderId && otherOrganizationId && otherOutletId) {
  const otherProduct = await call('POST', '/api/tenant/api/v1/inventory/products', {
    sku: `BFF-OTHER-${suffix}`,
    name: 'BFF Other Retail Product',
    salePrice: '99.00',
    taxRate: '18',
    trackInventory: true,
  });
  assert(otherProduct.status === 201, 'second tenant creates its own product', otherProduct);
  const otherProductId = otherProduct.payload?.data?.id;
  if (otherProductId) {
    const otherStock = await call(
      'POST',
      `/api/tenant/api/v1/inventory/products/${otherProductId}/stock-adjustments`,
      { outletId: otherOutletId, movementType: 'OPENING', quantityDelta: 5, reason: 'BFF other opening stock' },
    );
    assert(otherStock.status === 201, 'second tenant opens stock for its product', otherStock);
    const otherOrder = await call('POST', '/api/tenant/api/v1/orders', {
      outletId: otherOutletId,
      source: 'MANUAL',
      customerName: 'BFF Other Walk-in',
      idempotencyKey: orderKey,
      lines: [{ productId: otherProductId, quantity: 1, unitPrice: '99.00' }],
    });
    assert(otherOrder.status === 201, 'second tenant creates POS order with same key', otherOrder);
    const otherOrderId = otherOrder.payload?.data?.id ?? null;
    assert(
      otherOrderId !== orderId,
      'idempotency keys are isolated per tenant',
      otherOrder,
    );
    assert(
      otherOrder.payload?.data?.organizationId === otherOrganizationId,
      'second tenant order belongs to the second tenant',
      otherOrder,
    );
    const otherOrders = await call('GET', `/api/tenant/api/v1/orders?outletId=${otherOutletId}`);
    assert(
      otherOrders.status === 200 &&
        otherOrders.payload?.data?.some((item) => item.id === otherOrderId),
      'second tenant POS order appears in its own list',
      otherOrders,
    );
    assert(
      otherOrders.payload?.data?.every((item) => item.id !== orderId),
      'first tenant POS order is invisible to second tenant',
      otherOrders,
    );
  }
}

const persisted = await prisma.member.findUnique({ where: { id: memberId } });
assert(
  Boolean(persisted) && persisted.organizationId === organizationId,
  'member row persisted with the right organization',
);
const auditCount = await prisma.auditLog.count({ where: { organizationId } });
assert(auditCount > 0, 'mutations wrote audit events', { auditCount });

await prisma.$disconnect();
console.log(`\nRESULT: ${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log('FAILURES:', failures);
  process.exit(1);
}
