import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  type TestHarness,
} from '../../test/test-app';

describe('members API', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const cookie = (response: Response): string =>
    `gym_access=${cookieValue(response, 'gym_access')}`;

  it('creates, finds, updates and soft-deletes a member with org-scoped codes', async () => {
    const owner = await registerOwner(harness, 'members-crud');
    const access = cookie(owner.response);
    const suffix = randomUUID().slice(0, 8);
    const memberCode = `M-${suffix}`;
    const digits = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
    const create = await request(harness.app.getHttpServer())
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ memberCode, name: 'Asha Rao', phone: `+919${digits}` });
    expect(create.status).toBe(201);
    const member = bodyData<{ id: string; memberCode: string; name: string }>(create);
    expect(member.memberCode).toBe(memberCode);

    const duplicate = await request(harness.app.getHttpServer())
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ memberCode, name: 'Duplicate', phone: '+919999999999' });
    expect(duplicate.status).toBe(409);
    expect((duplicate.body as { error: { code: string } }).error.code).toBe('MEMBER_CODE_EXISTS');

    const list = await request(harness.app.getHttpServer())
      .get('/api/v1/members?search=Asha')
      .set('Cookie', access);
    expect(list.status).toBe(200);
    expect(bodyData<Array<{ id: string }>>(list).map((item) => item.id)).toContain(member.id);
    expect((list.body as { meta: { total: number } }).meta.total).toBe(1);

    const update = await request(harness.app.getHttpServer())
      .patch(`/api/v1/members/${member.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ name: 'Asha Sharma' });
    expect(update.status).toBe(200);
    expect(bodyData<{ name: string }>(update).name).toBe('Asha Sharma');

    const deleted = await request(harness.app.getHttpServer())
      .delete(`/api/v1/members/${member.id}`)
      .set('Origin', harness.origin)
      .set('Cookie', access);
    expect(deleted.status).toBe(200);
    const getAfterDelete = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${member.id}`)
      .set('Cookie', access);
    expect(getAfterDelete.status).toBe(404);
  });

  it('stores profile, notes, tags, documents and audit history for a member', async () => {
    const owner = await registerOwner(harness, 'members-details');
    const access = cookie(owner.response);
    const suffix = randomUUID().slice(0, 8);
    const digits = BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-9);
    const create = await request(harness.app.getHttpServer())
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ memberCode: `D-${suffix}`, name: 'Ravi Kumar', phone: `+918${digits}` });
    expect(create.status).toBe(201);
    const memberId = bodyData<{ id: string }>(create).id;

    const profile = await request(harness.app.getHttpServer())
      .patch(`/api/v1/members/${memberId}/profile`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ address: '12 Gym Street', medicalNotes: 'None', goals: 'Strength' });
    expect(profile.status).toBe(200);
    expect(bodyData<{ medicalNotes: string }>(profile).medicalNotes).toBe('None');

    const fetchedProfile = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${memberId}/profile`)
      .set('Cookie', access);
    expect(fetchedProfile.status).toBe(200);
    expect(bodyData<{ goals: string }>(fetchedProfile).goals).toBe('Strength');

    const note = await request(harness.app.getHttpServer())
      .post(`/api/v1/members/${memberId}/notes`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ note: 'Prefers mornings', isPinned: true });
    expect(note.status).toBe(201);
    const notes = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${memberId}/notes`)
      .set('Cookie', access);
    expect(bodyData<Array<{ note: string }>>(notes)[0]?.note).toBe('Prefers mornings');

    const tag = await request(harness.app.getHttpServer())
      .post('/api/v1/members/tags')
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ name: `VIP-${suffix}` });
    expect(tag.status).toBe(201);
    const tagId = bodyData<{ id: string }>(tag).id;
    const assigned = await request(harness.app.getHttpServer())
      .post(`/api/v1/members/${memberId}/tags`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ tagId });
    expect(assigned.status).toBe(201);
    const tags = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${memberId}/tags`)
      .set('Cookie', access);
    expect(bodyData<Array<{ id: string }>>(tags).map((item) => item.id)).toContain(tagId);

    const document = await request(harness.app.getHttpServer())
      .post(`/api/v1/members/${memberId}/documents`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ fileKey: `org/${owner.organizationId}/members/${memberId}/id.pdf`, documentType: 'ID_PROOF' });
    expect(document.status).toBe(201);

    const updated = await request(harness.app.getHttpServer())
      .patch(`/api/v1/members/${memberId}`)
      .set('Origin', harness.origin)
      .set('Cookie', access)
      .send({ name: 'Ravi Sharma' });
    expect(updated.status).toBe(200);

    const history = await request(harness.app.getHttpServer())
      .get(`/api/v1/members/${memberId}/history`)
      .set('Cookie', access);
    expect(history.status).toBe(200);
    const actions = bodyData<Array<{ action: string }>>(history).map((entry) => entry.action);
    expect(actions).toEqual(expect.arrayContaining(['member.created', 'member.updated']));
  });
});
