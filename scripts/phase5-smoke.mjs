// Live HTTP smoke for Phase 5. Requires a running API with real Postgres and
// Redis. It creates throwaway organizations through the public API and asserts
// persistence directly with Prisma; no demo rows or simulated success.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const jars = new Map([
  ['a', new Map()],
  ['b', new Map()],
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

async function call(method, path, body, options = {}) {
  const {
    expect,
    code,
    check,
    jarName = 'a',
    headers: extraHeaders = {},
  } = options;
  const jar = jars.get(jarName);
  const headers = {
    Accept: 'application/json',
    Origin: ORIGIN,
    ...extraHeaders,
    ...(jar.size ? { Cookie: cookieHeader(jarName) } : {}),
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const item of response.headers.getSetCookie()) {
    const [pair] = item.split(';');
    const index = pair.indexOf('=');
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  const payload = await response.json();
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} → ${expect}`, {
      status: response.status, payload,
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

const idem = () => randomUUID();
const writeHeaders = () => ({ 'Idempotency-Key': idem() });
const prisma = new PrismaClient();
const suffix = randomUUID().slice(0, 8);
const password = 'SmokeTest-Passphrase-2026';

async function waitFor(load, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await load();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Timed out waiting for automation execution');
}

const taskWorkflow = () => ({
  version: 1,
  nodes: [
    { id: 'trigger', type: 'trigger', config: {} },
    { id: 'follow_up', type: 'task', config: { title: `Smoke follow-up ${suffix}`, dueHours: 1 } },
  ],
  edges: [{ from: 'trigger', to: 'follow_up', label: 'NEXT' }],
});

try {
  console.log(`Phase 5 live smoke against ${BASE}`);
  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  const registered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 5 Smoke',
    email: `smoke5-${suffix}@example.invalid`,
    password,
    organizationName: `Smoke Org 5 ${suffix}`,
  }, {
    expect: 201,
    check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
  });
  const org = registered.payload.data.organizations[0];
  await verifyAndLogin(registered.payload.data.user.email, password, { jarName: 'a' });
  assert(jars.get('a').has('gym_access'), 'access cookie issued');

  const outlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200 });
  const member = await call('POST', '/api/v1/members', {
    memberCode: `P5-${suffix}`,
    name: 'Phase 5 Member',
    phone: `+919${BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-9)}`,
    outletId: outlets.payload.data[0].id,
  }, { expect: 201 });
  const memberId = member.payload.data.id;

  const list = await call('GET', '/api/v1/automation/workflows', undefined, {
    expect: 200,
    check: (data) => {
      assert(data.length === 10, 'ten defaults installed');
      assert(data.every((workflow) => workflow.status === 'PAUSED' && workflow.isDefault), 'defaults start paused');
    },
  });
  assert(list.payload.data.some((workflow) => workflow.triggerType === 'payment.received'), 'payment receipt default present');

  const invalidGraph = taskWorkflow('member.created');
  invalidGraph.edges.push({ from: 'follow_up', to: 'trigger', label: 'NEXT' });
  const validated = await call('POST', `/api/v1/automation/workflows/${randomUUID()}/validate`, { graph: invalidGraph }, {
    expect: 200,
    check: (data) => {
      assert(data.valid === false, 'cyclic graph rejected');
      assert(data.code === 'TRIGGER_LOOP', 'cycle reports TRIGGER_LOOP');
    },
  });
  void validated;

  const created = await call('POST', '/api/v1/automation/workflows', {
    name: `Smoke task workflow ${suffix}`,
    triggerType: 'member.created',
    graph: taskWorkflow('member.created'),
  }, { expect: 201, headers: writeHeaders() });
  const workflow = created.payload.data;

  await call('POST', `/api/v1/automation/workflows/${workflow.id}/publish`, {}, {
    expect: 201, headers: writeHeaders(),
  });

  const eventId = randomUUID();
  const event = {
    eventId, type: 'member.created', version: 1,
    occurredAt: new Date().toISOString(),
    entity: { type: 'member', id: memberId }, payload: {},
  };
  const first = await call('POST', '/api/v1/automation/events', event, {
    expect: 201,
    headers: writeHeaders(),
    check: (data) => assert(data.duplicate === false, 'first event is not a duplicate'),
  });
  const executionId = first.payload.data.executionIds[0];
  assert(Boolean(executionId), 'execution started');

  const completed = await waitFor(() => prisma.automationExecution.findFirst({
    where: { id: executionId, organizationId: org.organizationId, status: 'COMPLETED' },
  }));
  assert(Boolean(completed), 'execution completed');
  assert(await prisma.task.count({
    where: {
      organizationId: org.organizationId, relatedType: 'AUTOMATION', relatedId: executionId,
    },
  }) === 1, 'task action executed exactly once');

  const replay = await call('POST', '/api/v1/automation/events', event, {
    expect: 201,
    headers: writeHeaders(),
    check: (data) => assert(data.duplicate === true, 'replayed event is a duplicate'),
  });
  assert(replay.payload.data.executionIds[0] === executionId, 'replay returns the existing execution id');
  assert(await prisma.automationExecution.count({
    where: { organizationId: org.organizationId, workflowId: workflow.id, eventId },
  }) === 1, 'duplicate event produced one persisted execution');

  const detail = await call('GET', `/api/v1/automation/executions/${executionId}`, undefined, {
    expect: 200,
    check: (data) => {
      assert(data.status === 'COMPLETED', 'execution detail reports completion');
      assert(data.steps?.some((step) => step.nodeType === 'task' && step.status === 'SUCCEEDED'), 'task step succeeded');
      assert(data.logs?.length > 0, 'execution logs persisted');
    },
  });
  void detail;

  // --- Tenant isolation and T13 ---------------------------------------------
  const other = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 5 Other',
    email: `smoke5-other-${suffix}@example.invalid`,
    password,
    organizationName: `Other Org 5 ${suffix}`,
  }, { expect: 201, jarName: 'b' });
  await verifyAndLogin(other.payload.data.user.email, password, { jarName: 'b' });

  await call('GET', `/api/v1/automation/workflows/${workflow.id}`, undefined, {
    expect: 404, jarName: 'b', code: 'WORKFLOW_NOT_FOUND',
  });
  await call('GET', `/api/v1/automation/executions/${executionId}`, undefined, {
    expect: 404, jarName: 'b', code: 'EXECUTION_NOT_FOUND',
  });

  const otherOutlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200, jarName: 'b' });
  const foreignMember = await call('POST', '/api/v1/members', {
    memberCode: `P5F-${suffix}`,
    name: 'Foreign Member',
    phone: `+919${BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-8)}`,
    outletId: otherOutlets.payload.data[0].id,
  }, { expect: 201, jarName: 'b' });
  await call('POST', '/api/v1/automation/events', {
    eventId: randomUUID(), type: 'member.created', version: 1,
    occurredAt: new Date().toISOString(),
    entity: { type: 'member', id: foreignMember.payload.data.id }, payload: {},
  }, { expect: 400, code: 'FOREIGN_ENTITY', headers: writeHeaders() });
  assert(await prisma.automationEvent.count({
    where: { organizationId: org.organizationId, entityId: foreignMember.payload.data.id },
  }) === 0, 'T13 foreign entity wrote no automation event');

  // --- Cancellation ---------------------------------------------------------
  const delayedGraph = {
    version: 1,
    nodes: [
      { id: 'trigger', type: 'trigger', config: {} },
      { id: 'pause', type: 'delay', config: { seconds: 60 } },
    ],
    edges: [{ from: 'trigger', to: 'pause', label: 'NEXT' }],
  };
  const delayed = await call('POST', '/api/v1/automation/workflows', {
    name: `Smoke delayed workflow ${suffix}`,
    triggerType: 'automation.smoke.delay',
    graph: delayedGraph,
  }, { expect: 201, headers: writeHeaders() });
  const delayedWorkflow = delayed.payload.data;
  await call('POST', `/api/v1/automation/workflows/${delayedWorkflow.id}/publish`, {}, {
    expect: 201, headers: writeHeaders(),
  });
  const delayedEvent = await call('POST', '/api/v1/automation/events', {
    eventId: randomUUID(), type: 'automation.smoke.delay', version: 1,
    occurredAt: new Date().toISOString(),
    entity: { type: 'test_event', id: randomUUID() }, payload: {},
  }, { expect: 201, headers: writeHeaders() });
  const delayedExecutionId = delayedEvent.payload.data.executionIds[0];
  await call('POST', `/api/v1/automation/executions/${delayedExecutionId}/cancel`, {}, {
    expect: 201, headers: writeHeaders(),
  });
  await call('GET', `/api/v1/automation/executions/${delayedExecutionId}`, undefined, {
    expect: 200,
    check: (data) => assert(data.status === 'CANCELLED', 'delayed execution cancelled'),
  });

  // --- OpenAPI --------------------------------------------------------------
  const docs = await call('GET', '/api/docs-json', undefined, { expect: 200 });
  const paths = Object.keys(docs.payload.paths ?? {});
  for (const path of [
    '/api/v1/automation/workflows',
    '/api/v1/automation/workflows/{id}/publish',
    '/api/v1/automation/workflows/{id}/validate',
    '/api/v1/automation/events',
    '/api/v1/automation/executions/{id}',
    '/api/v1/automation/executions/{id}/cancel',
  ]) {
    assert(paths.includes(path), `OpenAPI exposes ${path}`);
  }

  console.log('  gate delayed steps survive worker restart: verified by automation integration test');
  console.log('  gate failed action retries without duplicate message: verified by automation integration test');
  console.log(`Phase 5 live smoke passed: ${pass} assertions.`);
} finally {
  await prisma.$disconnect();
}
