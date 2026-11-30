// Live HTTP smoke for Phase 3. Requires a running API with real Postgres/Redis.
// Usage: corepack pnpm smoke:phase3   (loads .env via scripts/with-env.mjs)
// Set RAZORPAY_WEBHOOK_SECRET on the API process to exercise signed webhook replay.
// Creates one throwaway organization; never uses seeded demo data or endpoints.
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

// Resolve Prisma from apps/api so the generated client (not a stale global one)
// is used when this root-level script runs through scripts/with-env.mjs.
const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
const jar = new Map();
let pass = 0;

function assert(condition, label, detail) {
  if (!condition) throw new Error(`FAIL ${label}${detail ? `: ${JSON.stringify(detail)}` : ''}`);
  pass += 1;
  console.log(`  ok ${label}`);
}

function cookieHeader() {
  return [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
}

async function call(method, path, body, options = {}) {
  const {
    expect,
    code,
    check,
    cookie,
    useJar = true,
    headers: extraHeaders = {},
  } = options;
  const headers = {
    Accept: 'application/json',
    Origin: ORIGIN,
    ...extraHeaders,
    ...(cookie ? { Cookie: cookie } : useJar && jar.size ? { Cookie: cookieHeader() } : {}),
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (useJar && !cookie) {
    for (const item of response.headers.getSetCookie()) {
      const [pair] = item.split(';');
      const index = pair.indexOf('=');
      if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
    }
  }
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

function accessCookie(response) {
  for (const item of response.headers.getSetCookie()) {
    const [pair] = item.split(';');
    const index = pair.indexOf('=');
    if (index > 0 && pair.slice(0, index) === 'gym_access') return pair;
  }
  throw new Error('Access cookie was not issued');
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

async function webhook(path, body, signature, eventId) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...(signature ? { 'x-razorpay-signature': signature } : {}),
      ...(eventId ? { 'x-razorpay-event-id': eventId } : {}),
    },
    body,
  });
  return { status: response.status, payload: await response.json() };
}

const suffix = randomUUID().slice(0, 8);
const digits = BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-9);
const password = 'SmokeTest-Passphrase-2026';
const prisma = new PrismaClient();

try {
  console.log(`Phase 3 live smoke against ${BASE}`);
  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  const registered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 3 Smoke',
    email: `smoke3-${suffix}@example.invalid`,
    password,
    organizationName: `Smoke Org 3 ${suffix}`,
  }, {
    expect: 201,
    check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
  });
  const org = registered.payload.data.organizations[0];
  await verifyAndLogin(registered.payload.data.user.email, password);
  assert(jar.has('gym_access'), 'access cookie issued');
  // GST needs the seller state; set it directly on the throwaway org so the
  // smoke can assert exclusive CGST/SGST rather than a zero-tax invoice.
  await prisma.organization.update({
    where: { id: org.organizationId },
    data: { stateCode: 'MH' },
  });

  const me = await call('GET', '/api/v1/auth/me', undefined, { expect: 200 });
  const userId = me.payload.data.user.id;
  const outlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200 });
  const outletId = outlets.payload.data[0].id;

  const member = await call('POST', '/api/v1/members', {
    memberCode: `P3-${suffix}`,
    name: 'Phase 3 Member',
    phone: `+919${digits}`,
    outletId,
  }, { expect: 201 });
  const memberId = member.payload.data.id;

  // --- CRM -------------------------------------------------------------------
  const source = await call('POST', '/api/v1/lead-sources', {
    name: `Smoke Source ${suffix}`,
  }, { expect: 201 });
  const sourceId = source.payload.data.id;

  const enquiry = await call('POST', '/api/v1/enquiries', {
    name: 'Smoke Enquiry',
    phone: `+918${digits}`,
    sourceId,
    outletId,
    assignTo: userId,
    interestedIn: 'Strength training',
  }, {
    expect: 201,
    check: (data) => assert(data.status === 'NEW', 'enquiry starts NEW'),
  });
  const enquiryId = enquiry.payload.data.id;

  await call('POST', `/api/v1/enquiries/${enquiryId}/activities`, {
    activityType: 'CALL',
    description: 'Introductory call',
  }, { expect: 201 });
  const followUp = await call('POST', `/api/v1/enquiries/${enquiryId}/follow-ups`, {
    assignedTo: userId,
    dueAt: new Date(Date.now() + 86400000).toISOString(),
  }, { expect: 201 });
  await call('POST', `/api/v1/enquiries/${enquiryId}/follow-ups/${followUp.payload.data.id}/complete`, {
    status: 'COMPLETED',
    note: 'Confirmed',
  }, {
    expect: 201,
    check: (data) => assert(data.status === 'COMPLETED', 'follow-up completed'),
  });
  const task = await call('POST', '/api/v1/crm/tasks', {
    title: `Follow up ${suffix}`,
    relatedType: 'enquiry',
    relatedId: enquiryId,
  }, { expect: 201 });
  await call('PATCH', `/api/v1/crm/tasks/${task.payload.data.id}`, { status: 'COMPLETED' }, {
    expect: 200,
    check: (data) => assert(data.status === 'COMPLETED', 'CRM task completed'),
  });
  await call('POST', '/api/v1/trials', {
    enquiryId,
    outletId,
    scheduledAt: new Date(Date.now() + 172800000).toISOString(),
  }, { expect: 201 });
  await call('GET', '/api/v1/crm/pipeline', undefined, {
    expect: 200,
    check: (data) => assert(Array.isArray(data), 'CRM pipeline returns rows'),
  });
  await call('GET', '/api/v1/crm/tasks', undefined, { expect: 200 });
  await call('GET', '/api/v1/trials', undefined, { expect: 200 });

  // --- Expenses and finance ---------------------------------------------------
  const category = await call('POST', '/api/v1/expense-categories', {
    name: `Utilities ${suffix}`,
  }, { expect: 201 });
  const expense = await call('POST', '/api/v1/expenses', {
    categoryId: category.payload.data.id,
    amount: '50.00',
    date: new Date().toISOString().slice(0, 10),
    description: 'Smoke utility bill',
  }, { expect: 201 });
  await call('GET', '/api/v1/finance/overview', undefined, { expect: 200 });
  await call('GET', '/api/v1/finance/ledger', undefined, {
    expect: 200,
    check: (data) => assert(
      Array.isArray(data) && data.some((entry) => entry.lines?.length === 2),
      'expense posts a balanced two-line journal',
    ),
  });
  await call('GET', '/api/v1/finance/reports?type=income-expense', undefined, { expect: 200 });
  const journal = await call('GET', '/api/v1/finance/journal-entries', undefined, {
    expect: 200,
    check: (data) => assert(
      data.some((entry) => entry.reference === `expense:${expense.payload.data.id}` && entry.status === 'POSTED'),
      'expense journal is POSTED',
    ),
  });
  const expenseEntry = journal.payload.data.find(
    (entry) => entry.reference === `expense:${expense.payload.data.id}`,
  );
  await call('POST', `/api/v1/finance/journal-entries/${expenseEntry.id}/reverse`, {
    reason: 'Smoke correction',
  }, {
    expect: 201,
    check: (data) => assert(typeof data.reversalId === 'string', 'correction reverses by a new entry'),
  });

  // --- Invoices, GST, allocation and refund ----------------------------------
  const makeInvoice = async (amount, extra = {}) => call('POST', '/api/v1/invoices', {
    memberId,
    customerName: 'Phase 3 Customer',
    items: [{ itemType: 'MANUAL', description: 'Service', unitPrice: amount }],
    issue: true,
    ...extra,
  }, { expect: 201 });

  // Override the helper's default item to assert intra-state CGST/SGST math.
  const firstInvoice = await makeInvoice('300.00', {
    customerStateCode: 'MH',
    items: [{ itemType: 'MANUAL', description: 'Taxed service', unitPrice: '100.00', taxRate: '18' }],
  });
  assert(firstInvoice.payload.data.total === '118.00', 'CGST/SGST invoice totals 118.00');
  const firstId = firstInvoice.payload.data.id;
  const firstNumber = firstInvoice.payload.data.invoiceNumber;
  assert(
    /^INV\/\d{4}-\d{2}\/[A-Z0-9]+\/\d{6}$/.test(firstNumber),
    'invoice number follows the Indian FY format',
    firstNumber,
  );

  await call('GET', `/api/v1/invoices/by-number/${encodeURIComponent(firstNumber)}`, undefined, {
    expect: 200,
    check: (data) => assert(data.id === firstId, 'invoice number lookup returns the same invoice'),
  });

  const pdfResponse = await fetch(`${BASE}/api/v1/invoices/${firstId}/pdf`, {
    headers: { Accept: 'application/pdf', Cookie: cookieHeader() },
  });
  assert(pdfResponse.status === 200, 'invoice PDF returns 200');
  assert((pdfResponse.headers.get('content-type') ?? '').includes('application/pdf'), 'PDF content type');
  const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());
  assert(pdfBytes.subarray(0, 4).toString() === '%PDF', 'PDF begins with %PDF');

  const secondInvoice = await makeInvoice('400.00');
  const secondId = secondInvoice.payload.data.id;

  const payment = await call('POST', '/api/v1/payments', {
    memberId,
    amount: '500.00',
    method: 'CASH',
  }, {
    expect: 201,
    headers: { 'Idempotency-Key': `p3-alloc-${randomUUID()}` },
    check: (data) => assert(
      data.amountAllocated === '500.00' && data.unallocatedAmount === '0.00',
      'payment is fully allocated FIFO',
    ),
  });
  const paymentId = payment.payload.data.id;

  await call('GET', `/api/v1/invoices/${firstId}`, undefined, {
    expect: 200,
    check: (data) => assert(data.status === 'PAID', 'oldest invoice is PAID'),
  });
  await call('GET', `/api/v1/invoices/${secondId}`, undefined, {
    expect: 200,
    check: (data) => assert(data.status === 'PARTIAL', 'next invoice is PARTIAL'),
  });

  const beforeAdvance = await call('GET', `/api/v1/invoices/${secondId}`, undefined, {
    expect: 200,
  });
  const remainingDue = Number(beforeAdvance.payload.data.amountDue);
  const advanceKey = `p3-advance-${randomUUID()}`;
  await call('POST', '/api/v1/payments', { memberId, amount: '250.00' }, {
    expect: 201,
    headers: { 'Idempotency-Key': advanceKey },
    check: (data) => assert(
      Number(data.unallocatedAmount) === Number((250 - remainingDue).toFixed(2)),
      'overpayment stays an unallocated advance',
      { unallocated: data.unallocatedAmount, remainingDue },
    ),
  });
  await call('POST', '/api/v1/payments', { memberId, amount: '250.00' }, {
    expect: 201,
    headers: { 'Idempotency-Key': advanceKey },
    check: (data) => assert(data.duplicate === true, 'payment idempotency replay is marked duplicate'),
  });

  const plan = await call('POST', '/api/v1/membership-plans', {
    name: `Plan ${suffix}`,
    category: 'MEMBERSHIP',
    durationMonths: 12,
    initialPrice: 1000,
  }, { expect: 201 });
  const membership = await call('POST', `/api/v1/members/${memberId}/memberships`, {
    planVersionId: plan.payload.data.currentVersion.id,
    paidAmount: 1000,
  }, { expect: 201 });
  await call('POST', `/api/v1/memberships/${membership.payload.data.id}/activate`, {}, { expect: 201 });
  const beforeRefund = await call('GET', `/api/v1/memberships/${membership.payload.data.id}`, undefined, {
    expect: 200,
  });
  const expiryBefore = beforeRefund.payload.data.expiryDate;

  const refund = await call('POST', `/api/v1/payments/${paymentId}/refund`, {
    amount: '100.00',
    reason: 'Smoke refund',
  }, {
    expect: 201,
    headers: { 'Idempotency-Key': `p3-refund-${randomUUID()}` },
    check: (data) => assert(data.amount === '100.00', 'refund records the captured amount'),
  });
  assert(refund.payload.data.status === 'COMPLETED', 'manual refund completes');
  const afterRefund = await call('GET', `/api/v1/memberships/${membership.payload.data.id}`, undefined, {
    expect: 200,
  });
  assert(afterRefund.payload.data.expiryDate === expiryBefore, 'refund does not extend membership expiry');

  // --- Cross-tenant reads -----------------------------------------------------
  const other = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 3 Other',
    email: `smoke3-other-${suffix}@example.invalid`,
    password,
    organizationName: `Other Org 3 ${suffix}`,
  }, { expect: 201, useJar: false });
  const otherLogin = await verifyAndLogin(other.payload.data.user.email, password, { useJar: false });
  const otherCookie = accessCookie(otherLogin.response);
  await call('GET', `/api/v1/invoices/${firstId}`, undefined, {
    expect: 404,
    cookie: otherCookie,
  });
  await call('GET', `/api/v1/invoices/by-number/${encodeURIComponent(firstNumber)}`, undefined, {
    expect: 404,
    cookie: otherCookie,
  });
  await call('GET', `/api/v1/payments/${paymentId}`, undefined, {
    expect: 404,
    cookie: otherCookie,
  });

  // --- Signed webhook replay --------------------------------------------------
  const orderId = `order_${randomUUID()}`;
  const gatewayPaymentId = `pay_${randomUUID()}`;
  const webhookPaymentId = randomUUID();
  const invoiceForWebhook = await makeInvoice('1000.00');
  await prisma.payment.create({
    data: {
      id: webhookPaymentId,
      organizationId: org.organizationId,
      memberId,
      invoiceId: invoiceForWebhook.payload.data.id,
      amount: 1000,
      method: 'GATEWAY',
      status: 'PENDING',
      gateway: 'razorpay',
      gatewayOrderId: orderId,
      isReconciled: false,
      reference: orderId,
      createdBy: userId,
    },
  });

  // A payload note naming another tenant must never influence routing.
  const captureBody = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: { id: gatewayPaymentId, order_id: orderId, amount: 100000, status: 'captured' },
      },
      notes: { organizationId: other.payload.data.organizations[0].organizationId },
    },
  });
  const unsigned = await webhook('/api/v1/webhooks/razorpay', captureBody, 'deadbeef', undefined);
  if (WEBHOOK_SECRET) {
    assert(unsigned.status === 401, 'unsigned webhook rejected');
    assert(unsigned.payload.error?.code === 'INVALID_WEBHOOK_SIGNATURE', 'signature error code');
  } else {
    assert(unsigned.status === 503, 'webhook fails closed without a configured secret');
    assert(
      unsigned.payload.error?.code === 'PAYMENT_GATEWAY_UNAVAILABLE',
      'gateway unavailable error code',
    );
    console.log('  skip signed webhook replay (set RAZORPAY_WEBHOOK_SECRET on the API process)');
  }

  if (WEBHOOK_SECRET) {
    const signature = createHmac('sha256', WEBHOOK_SECRET).update(captureBody).digest('hex');
    const eventId = `evt_${randomUUID()}`;
    const responses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      responses.push(await webhook('/api/v1/webhooks/razorpay', captureBody, signature, eventId));
    }
    assert(responses.every((item) => item.status === 201), 'five webhooks accepted');
    assert(responses[0].payload.data.duplicate === false, 'first webhook changes state');
    assert(
      responses.slice(1).every((item) => item.payload.data.duplicate === true),
      'four replays reported duplicate',
    );

    const captured = await prisma.payment.findUniqueOrThrow({ where: { id: webhookPaymentId } });
    assert(captured.status === 'CAPTURED', 'gateway payment captured once');
    assert(captured.gatewayPaymentId === gatewayPaymentId, 'stored gateway payment id');
    assert(
      await prisma.journalEntry.count({
        where: { organizationId: org.organizationId, reference: `payment:${webhookPaymentId}` },
      }) === 1,
      'one journal entry for five webhooks',
    );
    assert(
      await prisma.domainEvent.count({
        where: { organizationId: org.organizationId, idempotencyKey: `payment.received:${webhookPaymentId}` },
      }) === 1,
      'one domain event for five webhooks',
    );
    assert(
      await prisma.paymentGatewayEvent.count({
        where: { organizationId: org.organizationId, eventId },
      }) === 1,
      'one claimed gateway event row',
    );
    assert(
      (await prisma.invoice.findUniqueOrThrow({
        where: { id: invoiceForWebhook.payload.data.id },
      })).status === 'PAID',
      'webhook allocation pays the stored invoice',
    );

    const refundId = `rfnd_${randomUUID()}`;
    const refundBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: refundId, payment_id: gatewayPaymentId, amount: 20000 },
        },
      },
    });
    const refundSignature = createHmac('sha256', WEBHOOK_SECRET).update(refundBody).digest('hex');
    const refundResponses = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      refundResponses.push(
        await webhook('/api/v1/webhooks/razorpay', refundBody, refundSignature, `evt_refund_${refundId}`),
      );
    }
    assert(refundResponses.every((item) => item.status === 201), 'refund webhooks accepted');
    assert(
      await prisma.refund.count({
        where: { organizationId: org.organizationId, gatewayRefundId: refundId },
      }) === 1,
      'duplicate refund webhooks create one refund',
    );
    assert(
      (await prisma.payment.findUniqueOrThrow({ where: { id: webhookPaymentId } })).status
        === 'PARTIALLY_REFUNDED',
      'gateway payment marked partially refunded',
    );
  }

  const docs = await call('GET', '/api/docs-json', undefined, { expect: 200 });
  const paths = Object.keys(docs.payload.paths ?? {});
  for (const path of [
    '/api/v1/enquiries',
    '/api/v1/crm/pipeline',
    '/api/v1/invoices',
    '/api/v1/invoices/{id}/pdf',
    '/api/v1/payments',
    '/api/v1/payments/{id}/refund',
    '/api/v1/webhooks/razorpay',
    '/api/v1/finance/reports',
  ]) {
    assert(paths.includes(path), `OpenAPI exposes ${path}`);
  }

  console.log(`Phase 3 live smoke passed: ${pass} assertions`);
} finally {
  await prisma.$disconnect();
}
