import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';

interface TrainerView {
  id: string;
  staffProfileId: string;
}

interface MemberView {
  id: string;
  memberCode: string;
}

interface TrainerCandidateView {
  organizationUserId: string;
  userId: string;
  name: string;
  email: string;
  roleNames: string[];
  trainerOutletIds: string[];
}

interface ClassView {
  id: string;
  capacity: number;
  bookedCount: number;
  waitlistedCount: number;
}

interface BookingView {
  id: string;
  memberId: string;
  status: 'BOOKED' | 'WAITLISTED' | 'CANCELLED' | 'ATTENDED';
  waitlistPosition: number | null;
  duplicate?: boolean;
}

const http = (harness: TestHarness) => request(harness.app.getHttpServer());
const access = (owner: RegisteredOwner): string =>
  `gym_access=${cookieValue(owner.response, 'gym_access')}`;
const errorCode = (response: Response): string =>
  (response.body as { error: { code: string } }).error.code;
const idem = (): string => randomUUID();

describe('Phase 6 fitness operations (real Postgres + Redis)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const outletId = async (ownerCookie: string): Promise<string> => {
    const response = await http(harness).get('/api/v1/outlets').set('Cookie', ownerCookie);
    expect(response.status).toBe(200);
    return bodyData<Array<{ id: string }>>(response)[0]!.id;
  };

  const createMember = async (ownerCookie: string, outlet: string, index: number): Promise<MemberView> => {
    const response = await http(harness)
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({
        memberCode: `FIT-${randomUUID().slice(0, 6)}-${index}`,
        name: `Fitness Member ${index}`,
        phone: '+919999999999',
        outletId: outlet,
      });
    expect(response.status).toBe(201);
    return bodyData<MemberView>(response);
  };

  const createTrainer = async (owner: RegisteredOwner, ownerCookie: string, outlet: string): Promise<TrainerView> => {
    const orgUser = await harness.owner.organizationUser.findFirst({
      where: { organizationId: owner.organizationId, user: { email: owner.email } },
    });
    expect(orgUser).not.toBeNull();
    const response = await http(harness)
      .post('/api/v1/fitness/trainers')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ organizationUserId: orgUser!.id, outletId: outlet, specialization: 'Strength' });
    expect(response.status).toBe(201);
    return bodyData<TrainerView>(response);
  };

  const createClass = async (
    ownerCookie: string,
    outlet: string,
    capacity: number,
  ): Promise<ClassView> => {
    const response = await http(harness)
      .post('/api/v1/fitness/classes')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({
        outletId: outlet,
        title: 'Strength Circuit',
        capacity,
        startAt: new Date(Date.now() + 86_400_000).toISOString(),
        endAt: new Date(Date.now() + 86_400_000 + 3_600_000).toISOString(),
      });
    expect(response.status).toBe(201);
    return bodyData<ClassView>(response);
  };

  const book = async (ownerCookie: string, classId: string, memberId: string, key = idem()) =>
    http(harness)
      .post(`/api/v1/fitness/classes/${classId}/bookings`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .set('Idempotency-Key', key)
      .send({ memberId });

  it('lists only active tenant staff as trainer candidates', async () => {
    const owner = await registerOwner(harness, 'fitness-candidates');
    const ownerCookie = access(owner);
    const outlet = await outletId(ownerCookie);

    const candidates = await http(harness)
      .get('/api/v1/fitness/trainers/candidates')
      .set('Cookie', ownerCookie);
    expect(candidates.status).toBe(200);
    const ownerCandidate = bodyData<TrainerCandidateView[]>(candidates)
      .find((candidate) => candidate.email === owner.email);
    expect(ownerCandidate).toBeDefined();
    expect(ownerCandidate!.roleNames.length).toBeGreaterThan(0);
    expect(ownerCandidate!.trainerOutletIds).toEqual([]);

    const trainer = await createTrainer(owner, ownerCookie, outlet);
    expect(trainer.id).toBeTruthy();
    const refreshed = await http(harness)
      .get('/api/v1/fitness/trainers/candidates')
      .set('Cookie', ownerCookie);
    const refreshedOwner = bodyData<TrainerCandidateView[]>(refreshed)
      .find((candidate) => candidate.email === owner.email);
    expect(refreshedOwner!.trainerOutletIds).toContain(outlet);

    const otherOwner = await registerOwner(harness, 'fitness-candidates-other');
    const otherCandidates = await http(harness)
      .get('/api/v1/fitness/trainers/candidates')
      .set('Cookie', access(otherOwner));
    expect(otherCandidates.status).toBe(200);
    expect(
      bodyData<TrainerCandidateView[]>(otherCandidates)
        .some((candidate) => candidate.email === owner.email),
    ).toBe(false);
  });

  it('never books more members than the class capacity, even under concurrency', async () => {
    const owner = await registerOwner(harness, 'fitness-capacity');
    const ownerCookie = access(owner);
    const outlet = await outletId(ownerCookie);
    const memberA = await createMember(ownerCookie, outlet, 1);
    const memberB = await createMember(ownerCookie, outlet, 2);
    const fitnessClass = await createClass(ownerCookie, outlet, 1);

    const [first, second] = await Promise.all([
      book(ownerCookie, fitnessClass.id, memberA.id),
      book(ownerCookie, fitnessClass.id, memberB.id),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    const statuses = [
      bodyData<BookingView>(first).status,
      bodyData<BookingView>(second).status,
    ].sort();
    expect(statuses).toEqual(['BOOKED', 'WAITLISTED']);

    const booked = await harness.owner.classBooking.count({
      where: { organizationId: owner.organizationId, scheduleId: fitnessClass.id, status: 'BOOKED' },
    });
    expect(booked).toBe(1);

    const detail = await http(harness)
      .get(`/api/v1/fitness/classes/${fitnessClass.id}`)
      .set('Cookie', ownerCookie);
    expect(detail.status).toBe(200);
    expect(bodyData<ClassView>(detail).bookedCount).toBe(1);
    expect(bodyData<ClassView>(detail).waitlistedCount).toBe(1);

    const bookedRow = await harness.owner.classBooking.findFirst({
      where: { organizationId: owner.organizationId, scheduleId: fitnessClass.id, status: 'BOOKED' },
    });
    const cancelled = await http(harness)
      .delete(`/api/v1/fitness/bookings/${bookedRow!.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie);
    expect(cancelled.status).toBe(200);
    expect(bodyData<{ promoted: BookingView | null }>(cancelled).promoted?.status).toBe('BOOKED');
    const bookedAfter = await harness.owner.classBooking.count({
      where: { organizationId: owner.organizationId, scheduleId: fitnessClass.id, status: 'BOOKED' },
    });
    expect(bookedAfter).toBe(1);
  });

  it('rejects overlapping trainer sessions and deduplicates idempotent replays', async () => {
    const owner = await registerOwner(harness, 'fitness-sessions');
    const ownerCookie = access(owner);
    const outlet = await outletId(ownerCookie);
    const trainer = await createTrainer(owner, ownerCookie, outlet);
    const member = await createMember(ownerCookie, outlet, 1);
    const start = new Date(Date.now() + 172_800_000).toISOString();

    const first = await http(harness)
      .post('/api/v1/fitness/sessions')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .set('Idempotency-Key', idem())
      .send({
        trainerId: trainer.id,
        memberId: member.id,
        outletId: outlet,
        title: 'Personal training',
        scheduledAt: start,
        durationMinutes: 60,
      });
    expect(first.status).toBe(201);

    const replay = await http(harness)
      .post('/api/v1/fitness/sessions')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .set('Idempotency-Key', idem())
      .send({
        trainerId: trainer.id,
        memberId: member.id,
        outletId: outlet,
        title: 'Personal training',
        scheduledAt: start,
        durationMinutes: 60,
      });
    expect(replay.status).toBe(409);
    expect(errorCode(replay)).toBe('TRAINER_SESSION_CONFLICT');

    const overlapping = new Date(new Date(start).getTime() + 30 * 60_000).toISOString();
    const second = await http(harness)
      .post('/api/v1/fitness/sessions')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .set('Idempotency-Key', idem())
      .send({
        trainerId: trainer.id,
        outletId: outlet,
        title: 'Second session',
        scheduledAt: overlapping,
        durationMinutes: 30,
      });
    expect(second.status).toBe(409);
    expect(errorCode(second)).toBe('TRAINER_SESSION_CONFLICT');

    const nonOverlapping = new Date(new Date(start).getTime() + 90 * 60_000).toISOString();
    const third = await http(harness)
      .post('/api/v1/fitness/sessions')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .set('Idempotency-Key', idem())
      .send({
        trainerId: trainer.id,
        outletId: outlet,
        title: 'Third session',
        scheduledAt: nonOverlapping,
        durationMinutes: 30,
      });
    expect(third.status).toBe(201);
  });

  it('lets a trainer read only assigned member data', async () => {
    const owner = await registerOwner(harness, 'fitness-trainer-access');
    const ownerCookie = access(owner);
    const outlet = await outletId(ownerCookie);
    const assignedMember = await createMember(ownerCookie, outlet, 1);
    const unassignedMember = await createMember(ownerCookie, outlet, 2);

    const roles = await http(harness).get('/api/v1/roles').set('Cookie', ownerCookie);
    const trainerRole = bodyData<Array<{ id: string; name: string }>>(roles).find(
      (role) => role.name === 'Trainer',
    );
    expect(trainerRole).toBeDefined();
    const invitedEmail = `fitness-trainer-${randomUUID().slice(0, 8)}@example.invalid`;
    const invitation = await http(harness)
      .post('/api/v1/invitations')
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ email: invitedEmail, roleId: trainerRole!.id });
    expect(invitation.status).toBe(201);
    const mail = harness.mail.find((item) => item.kind === 'invitation' && item.to === invitedEmail);
    expect(mail).toBeDefined();
    const token = new URL(mail!.url).searchParams.get('token');
    const accepted = await http(harness)
      .post('/api/v1/invitations/accept')
      .set('Origin', harness.origin)
      .send({ token, name: 'Assigned Trainer', password: TEST_PASSWORD });
    expect(accepted.status).toBe(201);
    const login = await http(harness)
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: invitedEmail, password: TEST_PASSWORD });
    expect(login.status).toBe(200);
    const trainerCookie = `gym_access=${cookieValue(login, 'gym_access')}`;

    const orgUser = await harness.owner.organizationUser.findFirst({
      where: { organizationId: owner.organizationId, user: { email: invitedEmail } },
    });
    expect(orgUser).not.toBeNull();
    const staffProfile = await harness.owner.staffProfile.create({
      data: {
        organizationId: owner.organizationId,
        organizationUserId: orgUser!.id,
        outletId: outlet,
        staffType: 'TRAINER',
      },
    });
    const trainer = await harness.owner.trainer.create({
      data: { organizationId: owner.organizationId, staffProfileId: staffProfile.id },
    });

    const assignment = await http(harness)
      .post(`/api/v1/fitness/trainers/${trainer.id}/assignments`)
      .set('Origin', harness.origin)
      .set('Cookie', ownerCookie)
      .send({ memberId: assignedMember.id });
    expect(assignment.status).toBe(201);

    const allowed = await http(harness)
      .get(`/api/v1/fitness/members/${assignedMember.id}`)
      .set('Cookie', trainerCookie);
    expect(allowed.status).toBe(200);
    expect(bodyData<{ id: string }>(allowed).id).toBe(assignedMember.id);

    const denied = await http(harness)
      .get(`/api/v1/fitness/members/${unassignedMember.id}`)
      .set('Cookie', trainerCookie);
    expect(denied.status).toBe(403);
    expect(errorCode(denied)).toBe('MEMBER_NOT_ASSIGNED');

    const deniedMeasurements = await http(harness)
      .get(`/api/v1/fitness/members/${unassignedMember.id}/measurements`)
      .set('Cookie', trainerCookie);
    expect(deniedMeasurements.status).toBe(403);
    expect(errorCode(deniedMeasurements)).toBe('MEMBER_NOT_ASSIGNED');
  });

  it('isolates fitness records across tenants', async () => {
    const ownerA = await registerOwner(harness, 'fitness-iso-a');
    const ownerB = await registerOwner(harness, 'fitness-iso-b');
    const cookieA = access(ownerA);
    const cookieB = access(ownerB);
    const outletA = await outletId(cookieA);
    const fitnessClass = await createClass(cookieA, outletA, 4);
    const memberB = await createMember(cookieB, await outletId(cookieB), 1);

    const read = await http(harness)
      .get(`/api/v1/fitness/classes/${fitnessClass.id}`)
      .set('Cookie', cookieB);
    expect(read.status).toBe(404);
    expect(errorCode(read)).toBe('CLASS_NOT_FOUND');

    const booking = await book(cookieB, fitnessClass.id, memberB.id);
    expect(booking.status).toBe(404);
    expect(errorCode(booking)).toBe('CLASS_NOT_FOUND');

    const count = await harness.owner.classBooking.count({
      where: { scheduleId: fitnessClass.id },
    });
    expect(count).toBe(0);
  });
});
