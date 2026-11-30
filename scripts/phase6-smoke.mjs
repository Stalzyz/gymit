// Live HTTP smoke for Phase 6. Requires a running API with real Postgres and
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
  ['trainer', new Map()],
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
const phoneSeed = Number(BigInt(`0x${suffix}`) % 1_000_000_000n);
const phone = (prefix, offset) => `${prefix}${String(phoneSeed + offset).padStart(9, '0').slice(-9)}`;

try {
  console.log(`Phase 6 live smoke against ${BASE}`);
  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  const registered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 6 Smoke Owner',
    email: `smoke6-${suffix}@example.invalid`,
    password,
    organizationName: `Smoke Org 6 ${suffix}`,
  }, {
    expect: 201,
    check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
  });
  const orgId = registered.payload.data.organizations[0].organizationId;
  await verifyAndLogin(registered.payload.data.user.email, password, { jarName: 'a' });
  assert(jars.get('a').has('gym_access'), 'access cookie issued');

  const outlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200 });
  const outletId = outlets.payload.data[0]?.id;
  assert(Boolean(outletId), 'owner has an outlet');

  const memberA = await call('POST', '/api/v1/members', {
    memberCode: `P6A-${suffix}`,
    name: 'Phase 6 Member A',
    phone: phone('+919', 0),
    outletId,
  }, { expect: 201 });
  const memberB = await call('POST', '/api/v1/members', {
    memberCode: `P6B-${suffix}`,
    name: 'Phase 6 Member B',
    phone: phone('+918', 1),
    outletId,
  }, { expect: 201 });
  const memberAId = memberA.payload.data.id;
  const memberBId = memberB.payload.data.id;

  // --- Trainer invite and assignment ---------------------------------------
  const roles = await call('GET', '/api/v1/roles', undefined, { expect: 200 });
  const trainerRole = roles.payload.data.find((role) => role.name === 'Trainer');
  assert(Boolean(trainerRole), 'Trainer system role is available');
  const trainerEmail = `smoke6-trainer-${suffix}@example.invalid`;
  const invited = await call('POST', '/api/v1/invitations', {
    email: trainerEmail,
    roleId: trainerRole.id,
  }, {
    expect: 201,
    check: (data) => assert(data.status === 'PENDING', 'trainer invitation is pending'),
  });
  void invited;

  // The invitation token is only delivered by mail, so the smoke finishes the
  // invited trainer's org membership directly (allowed Prisma setup), then
  // selects that organization through the real session API.
  const trainerRegistered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 6 Trainer',
    email: trainerEmail,
    password,
    organizationName: `Trainer Own Org ${suffix}`,
  }, { expect: 201, jarName: 'trainer' });
  await verifyAndLogin(trainerRegistered.payload.data.user.email, password, { jarName: 'trainer' });
  const trainerUser = await prisma.user.findUniqueOrThrow({ where: { email: trainerEmail } });
  const trainerMembership = await prisma.organizationUser.create({
    data: {
      organizationId: orgId,
      userId: trainerUser.id,
      status: 'ACTIVE',
      title: 'Invited trainer',
    },
  });
  await prisma.organizationUserRole.create({
    data: {
      organizationId: orgId,
      organizationUserId: trainerMembership.id,
      roleId: trainerRole.id,
    },
  });
  await prisma.userOutletAccess.upsert({
    where: {
      organizationId_userId_outletId: { organizationId: orgId, userId: trainerUser.id, outletId },
    },
    create: { organizationId: orgId, userId: trainerUser.id, outletId },
    update: {},
  });
  assert(Boolean(trainerMembership.id), 'trainer organization membership provisioned');

  await call('POST', '/api/v1/auth/switch-organization', { organizationId: orgId, outletId }, {
    expect: 200,
    jarName: 'trainer',
    check: (data) => assert(data.organizationId === orgId, 'trainer session selects smoke org'),
  });

  const trainerCreated = await call('POST', '/api/v1/fitness/trainers', {
    organizationUserId: trainerMembership.id,
    outletId,
    specialization: 'Strength',
    bio: 'Smoke trainer',
    certifications: ['NASM'],
  }, {
    expect: 201,
    check: (data) => assert(data.specialization === 'Strength', 'trainer specialization persisted'),
  });
  const trainerId = trainerCreated.payload.data.id;

  await call('GET', `/api/v1/fitness/trainers/${trainerId}`, undefined, {
    expect: 200,
    check: (data) => assert(data.id === trainerId, 'trainer detail readable'),
  });
  await call('PATCH', `/api/v1/fitness/trainers/${trainerId}`, { bio: 'Updated by smoke' }, {
    expect: 200,
    check: (data) => assert(data.bio === 'Updated by smoke', 'trainer PATCH persisted'),
  });

  const slot = await call('POST', `/api/v1/fitness/trainers/${trainerId}/availability`, {
    dayOfWeek: 1,
    startTime: '09:00',
    endTime: '17:00',
  }, { expect: 201 });
  await call('GET', `/api/v1/fitness/trainers/${trainerId}/availability`, undefined, {
    expect: 200,
    check: (data) => assert(data.some((item) => item.id === slot.payload.data.id), 'availability listed'),
  });
  await call('DELETE', `/api/v1/fitness/availability/${slot.payload.data.id}`, undefined, {
    expect: 200,
    check: (data) => assert(data.deleted === true, 'availability deleted'),
  });

  const assignment = await call('POST', `/api/v1/fitness/trainers/${trainerId}/assignments`, {
    memberId: memberAId,
  }, { expect: 201 });
  await call('GET', `/api/v1/fitness/trainers/${trainerId}/assignments`, undefined, {
    expect: 200,
    check: (data) => assert(data.some((item) => item.id === assignment.payload.data.id), 'assignment listed'),
  });
  await call('GET', `/api/v1/fitness/members/${memberAId}`, undefined, {
    expect: 200,
    jarName: 'trainer',
    check: (data) => assert(data.id === memberAId, 'trainer reads assigned member'),
  });
  await call('GET', `/api/v1/fitness/members/${memberBId}`, undefined, {
    expect: 403,
    code: 'MEMBER_NOT_ASSIGNED',
    jarName: 'trainer',
  });

  // --- Class capacity race --------------------------------------------------
  const classStart = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const classEnd = new Date(Date.parse(classStart) + 60 * 60 * 1000).toISOString();
  const createdClass = await call('POST', '/api/v1/fitness/classes', {
    outletId,
    trainerId,
    title: `Smoke Class ${suffix}`,
    capacity: 1,
    startAt: classStart,
    endAt: classEnd,
  }, {
    expect: 201,
    check: (data) => assert(data.capacity === 1, 'class created with capacity one'),
  });
  const classId = createdClass.payload.data.id;
  const bookingPath = `/api/v1/fitness/classes/${classId}/bookings`;
  const keyA = idem();
  const keyB = idem();
  const [bookingA, bookingB] = await Promise.all([
    call('POST', bookingPath, { memberId: memberAId }, {
      expect: 201, headers: { 'Idempotency-Key': keyA },
    }),
    call('POST', bookingPath, { memberId: memberBId }, {
      expect: 201, headers: { 'Idempotency-Key': keyB },
    }),
  ]);
  const statuses = [bookingA.payload.data.status, bookingB.payload.data.status].sort();
  assert(statuses.join(',') === 'BOOKED,WAITLISTED', 'concurrent bookings yield one booked and one waitlisted', statuses);
  assert(await prisma.classBooking.count({
    where: { organizationId: orgId, scheduleId: classId, status: 'BOOKED' },
  }) === 1, 'never more than one persisted BOOKED row');
  assert(await prisma.classWaitlist.count({
    where: { organizationId: orgId, scheduleId: classId, status: 'ACTIVE' },
  }) === 1, 'exactly one active waitlist row');
  await call('GET', `/api/v1/fitness/classes/${classId}`, undefined, {
    expect: 200,
    check: (data) => {
      assert(data.bookedCount === 1, 'class detail reports one booking');
      assert(data.waitlistedCount === 1, 'class detail reports one waitlist entry');
    },
  });
  const bookings = await call('GET', bookingPath, undefined, {
    expect: 200,
    check: (data) => assert(data.some((item) => item.status === 'BOOKED'), 'bookings endpoint lists the booked member'),
  });
  void bookings;
  const waitlist = await call('GET', `/api/v1/fitness/classes/${classId}/waitlist`, undefined, {
    expect: 200,
    check: (data) => assert(data.length === 1 && data[0].waitlistPosition === 1, 'waitlist position assigned'),
  });
  void waitlist;

  const bookedResult = bookingA.payload.data.status === 'BOOKED' ? bookingA : bookingB;
  const bookedMemberId = bookedResult.payload.data.memberId;
  const bookedKey = bookedResult === bookingA ? keyA : keyB;
  const replay = await call('POST', bookingPath, { memberId: bookedMemberId }, {
    expect: 201,
    headers: { 'Idempotency-Key': bookedKey },
  });
  assert(replay.payload.data.id === bookedResult.payload.data.id, 'idempotent replay returns the original booking');

  await call('DELETE', `/api/v1/fitness/bookings/${bookedResult.payload.data.id}`, undefined, {
    expect: 200,
    check: (data) => assert(data.deleted === true, 'booking cancellation accepted'),
  });
  assert(await prisma.classBooking.count({
    where: { organizationId: orgId, scheduleId: classId, status: 'BOOKED' },
  }) === 1, 'cancellation promotes the waitlist to exactly one booking');
  assert(await prisma.classWaitlist.count({
    where: { organizationId: orgId, scheduleId: classId, status: 'PROMOTED' },
  }) === 1, 'waitlist entry marked promoted');

  // --- Trainer session conflicts -------------------------------------------
  const sessionAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
  const createdSession = await call('POST', '/api/v1/fitness/sessions', {
    trainerId,
    memberId: memberAId,
    outletId,
    title: `Smoke Session ${suffix}`,
    scheduledAt: sessionAt,
    durationMinutes: 60,
  }, {
    expect: 201,
    jarName: 'trainer',
    headers: writeHeaders(),
    check: (data) => assert(data.trainerId === trainerId, 'session recorded against the named trainer'),
  });
  await call('POST', '/api/v1/fitness/sessions', {
    trainerId,
    memberId: memberAId,
    outletId,
    title: 'Overlapping Smoke Session',
    scheduledAt: new Date(Date.parse(sessionAt) + 15 * 60 * 1000).toISOString(),
    durationMinutes: 60,
  }, {
    expect: 409,
    code: 'TRAINER_SESSION_CONFLICT',
    jarName: 'trainer',
    headers: writeHeaders(),
  });
  assert(await prisma.trainerSession.count({
    where: { organizationId: orgId, trainerId, status: 'SCHEDULED' },
  }) === 1, 'conflicting session was not persisted');
  await call('POST', `/api/v1/fitness/sessions/${createdSession.payload.data.id}/complete`, {}, {
    jarName: 'trainer',
    check: (data) => assert(data.status === 'COMPLETED', 'session completion persisted'),
  });

  // --- Exercise, plans and measurements ------------------------------------
  const exercise = await call('POST', '/api/v1/fitness/exercises', {
    name: `Smoke Push-up ${suffix}`,
    muscleGroup: 'Chest',
    equipment: 'Bodyweight',
  }, { expect: 201 });
  await call('GET', '/api/v1/fitness/exercises', undefined, {
    expect: 200,
    check: (data) => assert(data.some((item) => item.id === exercise.payload.data.id), 'exercise listed'),
  });
  const workoutPlan = await call('POST', '/api/v1/fitness/workout-plans', {
    name: `Smoke Workout ${suffix}`,
    description: 'Phase 6 workout',
  }, { expect: 201 });
  const workoutId = workoutPlan.payload.data.id;
  await call('PUT', `/api/v1/fitness/workout-plans/${workoutId}/items`, {
    items: [{
      exerciseId: exercise.payload.data.id,
      dayIndex: 0,
      sets: 3,
      reps: 10,
      restSeconds: 60,
    }],
  }, {
    expect: 200,
    check: (data) => assert(data.items.length === 1, 'workout plan item persisted'),
  });
  await call('POST', `/api/v1/fitness/workout-plans/${workoutId}/assign`, {
    memberId: memberAId,
    startDate: new Date().toISOString().slice(0, 10),
  }, {
    expect: 201,
    check: (data) => assert(data.kind === 'WORKOUT', 'workout plan assigned'),
  });
  const dietPlan = await call('POST', '/api/v1/fitness/diet-plans', {
    name: `Smoke Diet ${suffix}`,
  }, { expect: 201 });
  const dietId = dietPlan.payload.data.id;
  await call('PUT', `/api/v1/fitness/diet-plans/${dietId}/meals`, {
    meals: [{ mealType: 'BREAKFAST', foods: ['Oats', 'Eggs'], notes: 'High protein' }],
  }, {
    expect: 200,
    check: (data) => assert(data.meals.length === 1, 'diet meal persisted'),
  });
  await call('POST', `/api/v1/fitness/diet-plans/${dietId}/assign`, {
    memberId: memberAId,
    startDate: new Date().toISOString().slice(0, 10),
  }, {
    expect: 201,
    check: (data) => assert(data.kind === 'DIET', 'diet plan assigned'),
  });
  await call('GET', `/api/v1/fitness/members/${memberAId}/plans`, undefined, {
    expect: 200,
    check: (data) => {
      assert(data.workout.some((item) => item.planId === workoutId), 'member workout plan listed');
      assert(data.diet.some((item) => item.planId === dietId), 'member diet plan listed');
    },
  });
  await call('POST', `/api/v1/fitness/members/${memberAId}/measurements`, {
    measuredAt: new Date().toISOString(),
    weightKg: '72.50',
    bodyFatPct: '18.00',
    bmi: '23.10',
    notes: 'Smoke measurement',
  }, {
    expect: 201,
    check: (data) => assert(Number(data.weightKg) === 72.5, 'measurement persisted'),
  });
  await call('GET', `/api/v1/fitness/members/${memberAId}/measurements`, undefined, {
    expect: 200,
    check: (data) => assert(data.length === 1, 'measurement listed'),
  });

  // --- Tenant isolation -----------------------------------------------------
  const other = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 6 Other',
    email: `smoke6-other-${suffix}@example.invalid`,
    password,
    organizationName: `Other Org 6 ${suffix}`,
  }, { expect: 201, jarName: 'b' });
  await verifyAndLogin(other.payload.data.user.email, password, { jarName: 'b' });
  await call('GET', `/api/v1/fitness/classes/${classId}`, undefined, {
    expect: 404,
    jarName: 'b',
  });
  await call('GET', `/api/v1/fitness/trainers/${trainerId}`, undefined, {
    expect: 404,
    jarName: 'b',
  });

  // --- OpenAPI --------------------------------------------------------------
  const docs = await call('GET', '/api/docs-json', undefined, { expect: 200 });
  const paths = Object.keys(docs.payload.paths ?? {});
  for (const path of [
    '/api/v1/fitness/trainers',
    '/api/v1/fitness/trainers/{id}',
    '/api/v1/fitness/trainers/{id}/availability',
    '/api/v1/fitness/trainers/{id}/assignments',
    '/api/v1/fitness/sessions',
    '/api/v1/fitness/exercises',
    '/api/v1/fitness/workout-plans',
    '/api/v1/fitness/diet-plans',
    '/api/v1/fitness/members/{id}',
    '/api/v1/fitness/classes',
    '/api/v1/fitness/classes/{id}/bookings',
    '/api/v1/fitness/bookings/{id}',
  ]) {
    assert(paths.includes(path), `OpenAPI exposes ${path}`);
  }

  console.log(`Phase 6 live smoke passed: ${pass} assertions.`);
} finally {
  await prisma.$disconnect();
}
