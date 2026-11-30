import { randomUUID } from 'node:crypto';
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

describe('CRM API', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const http = () => request(harness.app.getHttpServer());
  const access = (owner: RegisteredOwner): string =>
    `gym_access=${cookieValue(owner.response, 'gym_access')}`;
  const errorCode = (response: Response): string =>
    (response.body as { error: { code: string } }).error.code;

  const phone = (): string => {
    const digits = BigInt(`0x${randomUUID().slice(0, 8)}`)
      .toString()
      .padStart(9, '7')
      .slice(-9);
    return `+919${digits}`;
  };

  it('does not expose another tenant\'s enquiry and leaves it unchanged', async () => {
    const tenantA = await registerOwner(harness, 'crm-tenant-a');
    const tenantB = await registerOwner(harness, 'crm-tenant-b');
    const cookieA = access(tenantA);
    const cookieB = access(tenantB);

    const created = await http()
      .post('/api/v1/enquiries')
      .set('Origin', harness.origin)
      .set('Cookie', cookieB)
      .send({ name: 'Private Lead', phone: phone(), interestedIn: 'PT' });
    expect(created.status).toBe(201);
    const enquiry = bodyData<{ id: string; status: string }>(created);

    const get = await http()
      .get(`/api/v1/enquiries/${enquiry.id}`)
      .set('Cookie', cookieA);
    expect(get.status).toBe(404);
    expect(errorCode(get)).toBe('ENQUIRY_NOT_FOUND');

    const patch = await http()
      .patch(`/api/v1/enquiries/${enquiry.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ status: 'LOST' });
    expect(patch.status).toBe(404);
    expect(errorCode(patch)).toBe('ENQUIRY_NOT_FOUND');

    const convert = await http()
      .post(`/api/v1/enquiries/${enquiry.id}/convert`)
      .set('Origin', harness.origin)
      .set('Cookie', cookieA)
      .send({ memberCode: `STOLEN-${randomUUID().slice(0, 6)}` });
    expect(convert.status).toBe(404);
    expect(errorCode(convert)).toBe('ENQUIRY_NOT_FOUND');

    const unchanged = await http()
      .get(`/api/v1/enquiries/${enquiry.id}`)
      .set('Cookie', cookieB);
    expect(unchanged.status).toBe(200);
    const after = bodyData<{ id: string; status: string; convertedMemberId: string | null }>(
      unchanged,
    );
    expect(after.status).toBe('NEW');
    expect(after.convertedMemberId).toBeNull();
    expect(
      await harness.owner.member.count({ where: { organizationId: tenantB.organizationId } }),
    ).toBe(0);
  });

  it('replaces the active assignment and converts atomically with a pending membership', async () => {
    const owner = await registerOwner(harness, 'crm-convert');
    const cookie = access(owner);
    const ownerUserId = bodyData<{ user: { id: string } }>(owner.response).user.id;

    const source = await http()
      .post('/api/v1/lead-sources')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ name: `Walk-in ${randomUUID().slice(0, 8)}` });
    expect(source.status).toBe(201);
    const sourceId = bodyData<{ id: string }>(source).id;

    const created = await http()
      .post('/api/v1/enquiries')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({
        sourceId,
        name: 'Converted Lead',
        phone: phone(),
        email: 'lead@example.invalid',
        score: 42,
      });
    expect(created.status).toBe(201);
    const enquiryId = bodyData<{ id: string }>(created).id;

    const firstAssignment = await http()
      .post(`/api/v1/enquiries/${enquiryId}/assign`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ userId: ownerUserId, note: 'First call' });
    expect(firstAssignment.status).toBe(201);
    const secondAssignment = await http()
      .post(`/api/v1/enquiries/${enquiryId}/assign`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ userId: ownerUserId, note: 'Reassigned' });
    expect(secondAssignment.status).toBe(201);

    const assignments = await harness.owner.leadAssignment.findMany({
      where: { organizationId: owner.organizationId, enquiryId },
      orderBy: { assignedAt: 'asc' },
    });
    expect(assignments).toHaveLength(2);
    expect(assignments.filter((assignment) => assignment.active)).toHaveLength(1);
    expect(assignments[0]?.active).toBe(false);
    expect(assignments[1]?.active).toBe(true);

    const plan = await harness.owner.membershipPlan.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        name: `CRM Plan ${randomUUID().slice(0, 8)}`,
        category: 'MEMBERSHIP',
        durationMonths: 12,
      },
    });
    const version = await harness.owner.membershipPlanVersion.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        planId: plan.id,
        version: 1,
        price: '1999.00',
      },
    });

    const memberCode = `CRM-${randomUUID().slice(0, 8)}`;
    const converted = await http()
      .post(`/api/v1/enquiries/${enquiryId}/convert`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({
        memberCode,
        planVersionId: version.id,
        startDate: '2026-12-01',
        paidAmount: '500.00',
      });
    expect(converted.status).toBe(201);
    const conversion = bodyData<{
      enquiry: { id: string; status: string; convertedMemberId: string };
      memberId: string;
      membershipId: string;
    }>(converted);
    expect(conversion.enquiry.status).toBe('CONVERTED');
    expect(conversion.memberId).toBe(conversion.enquiry.convertedMemberId);

    const member = await harness.owner.member.findUniqueOrThrow({
      where: { id: conversion.memberId },
    });
    expect(member.memberCode).toBe(memberCode);
    expect(member.name).toBe('Converted Lead');
    expect(member.phone).toBe(bodyData<{ phone: string }>(created).phone);

    const membership = await harness.owner.memberMembership.findUniqueOrThrow({
      where: { id: conversion.membershipId },
    });
    expect(membership.status).toBe('PENDING_PAYMENT');
    expect(membership.paidAmount.toString()).toBe('500');
    expect(membership.startDate.toISOString().slice(0, 10)).toBe('2026-12-01');

    const activities = await http()
      .get(`/api/v1/enquiries/${enquiryId}/activities`)
      .set('Cookie', cookie);
    expect(activities.status).toBe(200);
    const activityTypes = bodyData<Array<{ activityType: string }>>(activities).map(
      (activity) => activity.activityType,
    );
    expect(activityTypes).toContain('STATUS_CHANGE');
    expect(activityTypes.filter((type) => type === 'ASSIGNMENT')).toHaveLength(2);

    const events = await harness.owner.domainEvent.findMany({
      where: { organizationId: owner.organizationId, entityId: enquiryId },
    });
    expect(events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining(['enquiry.created', 'enquiry.converted']),
    );
    expect(events.find((event) => event.eventType === 'enquiry.converted')?.idempotencyKey).toBe(
      `enquiry-converted:${enquiryId}`,
    );

    const pipeline = await http().get('/api/v1/crm/pipeline').set('Cookie', cookie);
    expect(pipeline.status).toBe(200);
    expect(
      bodyData<Array<{ status: string; count: number; value: number }>>(pipeline).find(
        (row) => row.status === 'CONVERTED',
      )?.value,
    ).toBe(42);
  });
});
