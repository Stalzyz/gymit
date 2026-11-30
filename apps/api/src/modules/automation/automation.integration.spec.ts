import { createHmac, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUTOMATION_MAX_ATTEMPTS, type AutomationGraph, type AutomationWorkflowView } from '@gym-saas/types';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';
import { AutomationQueueService } from './automation-queue.service';

describe('automation API (real Postgres + Redis + BullMQ)', () => {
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
  const idem = () => randomUUID();

  const waitFor = async <T>(load: () => Promise<T | null>, timeoutMs = 8_000): Promise<T> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await load();
      if (value !== null) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Timed out waiting for automation execution');
  };

  const taskGraph = (): AutomationGraph => ({
    version: 1,
    nodes: [
      { id: 'trigger', type: 'trigger', config: {} },
      { id: 'follow_up', type: 'task', config: { title: 'Automation integration task', dueHours: 1 } },
    ],
    edges: [{ from: 'trigger', to: 'follow_up', label: 'NEXT' }],
  });

  it('installs ten paused defaults and executes a published workflow once per event', async () => {
    const owner = await registerOwner(harness, 'automation-defaults');
    const cookie = access(owner);

    const list = await http().get('/api/v1/automation/workflows').set('Cookie', cookie);
    expect(list.status).toBe(200);
    const defaults = bodyData<AutomationWorkflowView[]>(list);
    expect(defaults).toHaveLength(10);
    expect(defaults.every((workflow) => workflow.status === 'PAUSED' && workflow.isDefault)).toBe(true);
    expect(defaults.map((workflow) => workflow.triggerType)).toEqual(expect.arrayContaining([
      'member.created', 'membership.expiring', 'membership.expired', 'payment.received',
      'payment.failed', 'invoice.issued', 'refund.completed',
      'attendance.inactivity_detected', 'enquiry.followup_due', 'enquiry.converted',
    ]));

    const created = await http()
      .post('/api/v1/automation/workflows')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({ name: 'Integration task workflow', triggerType: 'member.created', graph: taskGraph() });
    expect(created.status).toBe(201);
    const workflow = bodyData<AutomationWorkflowView>(created);

    const invalid = await http()
      .post(`/api/v1/automation/workflows/${workflow.id}/validate`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({
        graph: {
          ...taskGraph(),
          edges: [...taskGraph().edges, { from: 'follow_up', to: 'trigger', label: 'NEXT' as const }],
        },
      });
    expect(invalid.status).toBe(200);
    expect(bodyData<{ valid: boolean; code?: string }>(invalid).valid).toBe(false);

    const published = await http()
      .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({});
    expect(published.status).toBe(201);

    const member = await harness.owner.member.create({
      data: {
        id: randomUUID(), organizationId: owner.organizationId,
        memberCode: `AUTO-${randomUUID().slice(0, 8)}`, name: 'Automation Member',
        phone: `+919${BigInt(`0x${randomUUID().slice(0, 8)}`).toString().padStart(9, '7').slice(-9)}`,
        updatedAt: new Date(),
      },
    });
    const eventId = randomUUID();
    const eventBody = {
      eventId, type: 'member.created', version: 1, occurredAt: new Date().toISOString(),
      entity: { type: 'member', id: member.id }, payload: {},
    };
    const first = await http()
      .post('/api/v1/automation/events')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send(eventBody);
    expect(first.status).toBe(201);
    const firstResult = bodyData<{ duplicate: boolean; executionIds: string[] }>(first);
    expect(firstResult.duplicate).toBe(false);
    expect(firstResult.executionIds).toHaveLength(1);
    const executionId = firstResult.executionIds[0]!;

    const completed = await waitFor(async () => {
      const row = await harness.owner.automationExecution.findFirst({
        where: { id: executionId, organizationId: owner.organizationId },
      });
      return row?.status === 'COMPLETED' ? row : null;
    });
    expect(completed.status).toBe('COMPLETED');

    const task = await harness.owner.task.findFirst({
      where: {
        organizationId: owner.organizationId,
        relatedType: 'AUTOMATION', relatedId: executionId,
      },
    });
    expect(task).not.toBeNull();

    const second = await http()
      .post('/api/v1/automation/events')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send(eventBody);
    expect(second.status).toBe(201);
    expect(bodyData<{ duplicate: boolean }>(second).duplicate).toBe(true);
    expect(await harness.owner.automationExecution.count({
      where: { organizationId: owner.organizationId, workflowId: workflow.id, eventId },
    })).toBe(1);

    const detail = await http()
      .get(`/api/v1/automation/executions/${executionId}`)
      .set('Cookie', cookie);
    expect(detail.status).toBe(200);
    const executionDetail = bodyData<{
      steps: Array<{ status: string; nodeType: string }>;
      logs: Array<{ level: string; message: string }>;
    }>(detail);
    expect(executionDetail.steps.some((step) => step.nodeType === 'task' && step.status === 'SUCCEEDED')).toBe(true);
    expect(executionDetail.logs.length).toBeGreaterThan(0);
  });

  it('keeps workflows and executions org-scoped and requires automation permission', async () => {
    const owner = await registerOwner(harness, 'automation-owner');
    const other = await registerOwner(harness, 'automation-other');
    const cookie = access(owner);

    const created = await http()
      .post('/api/v1/automation/workflows')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({ name: 'Private workflow', triggerType: 'manual', graph: taskGraph() });
    const workflow = bodyData<AutomationWorkflowView>(created);

    const foreignWorkflow = await http()
      .get(`/api/v1/automation/workflows/${workflow.id}`)
      .set('Cookie', access(other));
    expect(foreignWorkflow.status).toBe(404);
    expect(errorCode(foreignWorkflow)).toBe('WORKFLOW_NOT_FOUND');

    const execution = await harness.owner.automationExecution.create({
      data: {
        id: randomUUID(), organizationId: owner.organizationId,
        workflowId: workflow.id, versionId: workflow.currentVersionId!,
        triggerType: 'manual', status: 'PENDING', contextJson: {},
        deadlineAt: new Date(Date.now() + 60_000), updatedAt: new Date(),
      },
    });
    const foreignExecution = await http()
      .get(`/api/v1/automation/executions/${execution.id}`)
      .set('Cookie', access(other));
    expect(foreignExecution.status).toBe(404);
    expect(errorCode(foreignExecution)).toBe('EXECUTION_NOT_FOUND');

    const roles = await http().get('/api/v1/roles').set('Cookie', cookie);
    const trainerRole = bodyData<Array<{ id: string; name: string }>>(roles)
      .find((role) => role.name === 'Trainer');
    expect(trainerRole).toBeDefined();
    const invitedEmail = `automation-trainer-${randomUUID().slice(0, 8)}@example.invalid`;
    const invitation = await http()
      .post('/api/v1/invitations')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({ email: invitedEmail, roleId: trainerRole!.id });
    expect(invitation.status).toBe(201);
    const invite = harness.mail.find((mail) => mail.kind === 'invitation' && mail.to === invitedEmail);
    const token = new URL(invite!.url).searchParams.get('token');
    const accepted = await http()
      .post('/api/v1/invitations/accept')
      .set('Origin', harness.origin)
      .send({ token, name: 'Automation Trainer', password: TEST_PASSWORD });
    expect(accepted.status).toBe(201);
    const login = await http()
      .post('/api/v1/auth/login')
      .set('Origin', harness.origin)
      .send({ email: invitedEmail, password: TEST_PASSWORD });
    const denied = await http()
      .get('/api/v1/automation/workflows')
      .set('Cookie', `gym_access=${cookieValue(login, 'gym_access')}`);
    expect(denied.status).toBe(403);
    expect(errorCode(denied)).toBe('PERMISSION_DENIED');
  });

  it('signs webhook payloads with the per-node encrypted secret', async () => {
    const owner = await registerOwner(harness, 'automation-webhook');
    const cookie = access(owner);
    const received: Array<{ body: string; signature: string | undefined }> = [];
    const server: Server = createServer((incoming, outgoing) => {
      let body = '';
      incoming.on('data', (chunk: Buffer) => { body += chunk.toString(); });
      incoming.on('end', () => {
        received.push({ body, signature: incoming.headers['x-gym-saas-signature']?.toString() });
        outgoing.writeHead(200, { 'content-type': 'application/json' });
        outgoing.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const nodeId = 'signed_hook';
      const secret = `phase5-webhook-secret-${randomUUID()}`;
      const graph: AutomationGraph = {
        version: 1,
        nodes: [
          { id: 'trigger', type: 'trigger', config: {} },
          {
            id: nodeId, type: 'webhook',
            config: { url: `http://127.0.0.1:${port}/hook`, secretRef: nodeId },
          },
        ],
        edges: [{ from: 'trigger', to: nodeId, label: 'NEXT' }],
      };
      const created = await http()
        .post('/api/v1/automation/workflows')
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({ name: 'Signed webhook workflow', triggerType: 'automation.webhook.test', graph });
      const workflow = bodyData<AutomationWorkflowView>(created);

      const stored = await http()
        .post(`/api/v1/automation/workflows/${workflow.id}/webhook-secret`)
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({ nodeId, secret });
      expect(stored.status).toBe(201);

      const credential = await harness.owner.automationWebhookCredential.findFirst({
        where: { organizationId: owner.organizationId, workflowId: workflow.id, nodeId },
      });
      expect(credential?.ciphertext).not.toContain(secret);

      const published = await http()
        .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({});
      expect(published.status).toBe(201);

      const event = await http()
        .post('/api/v1/automation/events')
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({
          eventId: randomUUID(), type: 'automation.webhook.test', version: 1,
          occurredAt: new Date().toISOString(),
          entity: { type: 'test_event', id: randomUUID() }, payload: { amount: 10 },
        });
      expect(event.status).toBe(201);
      const executionId = bodyData<{ executionIds: string[] }>(event).executionIds[0]!;
      await waitFor(async () => {
        const row = await harness.owner.automationExecution.findFirst({
          where: { id: executionId, organizationId: owner.organizationId },
        });
        return row?.status === 'COMPLETED' ? row : null;
      });

      expect(received).toHaveLength(1);
      expect(received[0]?.signature).toBe(
        `sha256=${createHmac('sha256', secret).update(received[0]!.body).digest('hex')}`,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('T13 rejects an event carrying another tenant\'s entity with no writes', async () => {
    const owner = await registerOwner(harness, 't13-a');
    const other = await registerOwner(harness, 't13-b');
    const foreignMember = await harness.owner.member.create({
      data: {
        id: randomUUID(), organizationId: other.organizationId,
        memberCode: `T13-${randomUUID().slice(0, 8)}`, name: 'Foreign Member',
        phone: `+919${BigInt(`0x${randomUUID().slice(0, 8)}`).toString().padStart(9, '7').slice(-9)}`,
        updatedAt: new Date(),
      },
    });

    const response = await http()
      .post('/api/v1/automation/events')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', idem())
      .send({
        eventId: randomUUID(), type: 'member.created', version: 1,
        occurredAt: new Date().toISOString(),
        entity: { type: 'member', id: foreignMember.id }, payload: {},
      });
    expect(response.status).toBe(400);
    expect(errorCode(response)).toBe('FOREIGN_ENTITY');
    expect(await harness.owner.automationEvent.count({
      where: { organizationId: owner.organizationId },
    })).toBe(0);
    expect(await harness.owner.automationExecution.count({
      where: { organizationId: owner.organizationId },
    })).toBe(0);
  });

  it('blocks a workflow that would trigger itself in a loop', async () => {
    const owner = await registerOwner(harness, 'automation-loop');
    const cookie = access(owner);
    const created = await http()
      .post('/api/v1/automation/workflows')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({ name: 'Loop guard workflow', triggerType: 'manual', graph: taskGraph() });
    const workflow = bodyData<AutomationWorkflowView>(created);
    const publish = await http()
      .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({});
    expect(publish.status).toBe(201);

    for (let index = 0; index < 11; index += 1) {
      const response = await http()
        .post('/api/v1/automation/events')
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({
          eventId: randomUUID(), type: 'manual', version: 1,
          occurredAt: new Date().toISOString(),
          entity: { type: 'test_event', id: '11111111-1111-4111-8111-111111111111' },
          payload: { index },
        });
      expect(response.status).toBe(201);
    }
    expect(await harness.owner.automationExecution.count({
      where: { organizationId: owner.organizationId, workflowId: workflow.id },
    })).toBe(10);
  });

  it('redelivers a delayed step after a worker restart', async () => {
    const owner = await registerOwner(harness, 'automation-delay');
    const cookie = access(owner);
    const graph: AutomationGraph = {
      version: 1,
      nodes: [
        { id: 'trigger', type: 'trigger', config: {} },
        { id: 'pause', type: 'delay', config: { seconds: 2 } },
        { id: 'follow_up', type: 'task', config: { title: 'Resume after restart' } },
      ],
      edges: [
        { from: 'trigger', to: 'pause', label: 'NEXT' },
        { from: 'pause', to: 'follow_up', label: 'NEXT' },
      ],
    };
    const created = await http()
      .post('/api/v1/automation/workflows')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({ name: 'Delayed restart workflow', triggerType: 'automation.delay.test', graph });
    const workflow = bodyData<AutomationWorkflowView>(created);
    await http()
      .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({});

    const event = await http()
      .post('/api/v1/automation/events')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({
        eventId: randomUUID(), type: 'automation.delay.test', version: 1,
        occurredAt: new Date().toISOString(),
        entity: { type: 'test_event', id: randomUUID() }, payload: {},
      });
    const executionId = bodyData<{ executionIds: string[] }>(event).executionIds[0]!;

    await waitFor(async () => {
      const step = await harness.owner.automationExecutionStep.findFirst({
        where: { organizationId: owner.organizationId, executionId, nodeId: 'pause' },
      });
      return step?.status === 'WAITING' ? step : null;
    });

    const queue = harness.app.get(AutomationQueueService);
    await queue.resetQueue();
    await queue.recoverPendingSteps();

    await waitFor(async () => {
      const row = await harness.owner.automationExecution.findFirst({
        where: { id: executionId, organizationId: owner.organizationId },
      });
      return row?.status === 'COMPLETED' ? row : null;
    });
    expect(await harness.owner.task.count({
      where: {
        organizationId: owner.organizationId,
        relatedType: 'AUTOMATION', relatedId: executionId,
      },
    })).toBe(1);
  });

  it('retries a failed webhook without duplicating the earlier message and records DLQ', async () => {
    const owner = await registerOwner(harness, 'automation-retry');
    const cookie = access(owner);
    const emailAccount = await http()
      .post('/api/v1/integrations/email/connect')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .send({
        senderEmail: `automation-${randomUUID().slice(0, 8)}@example.invalid`,
        provider: 'SMTP',
        secret: { url: process.env.SMTP_URL ?? 'smtp://localhost:1025' },
        dailyLimit: 100,
      });
    expect(emailAccount.status).toBe(201);
    let requests = 0;
    const server: Server = createServer((incoming, outgoing) => {
      requests += 1;
      incoming.resume();
      outgoing.writeHead(requests === 1 ? 500 : 200, { 'content-type': 'application/json' });
      outgoing.end('{"ok":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const graph: AutomationGraph = {
        version: 1,
        nodes: [
          { id: 'trigger', type: 'trigger', config: {} },
          {
            id: 'notify', type: 'email',
            config: {
              recipient: 'automation-retry@example.invalid', subject: 'Receipt',
              htmlContent: '<p>Receipt</p>',
            },
          },
          { id: 'pause', type: 'delay', config: { seconds: 2 } },
          {
            id: 'hook', type: 'webhook',
            config: { url: `http://127.0.0.1:${port}/hook`, secretRef: 'hook' },
          },
        ],
        edges: [
          { from: 'trigger', to: 'notify', label: 'NEXT' },
          { from: 'notify', to: 'pause', label: 'NEXT' },
          { from: 'pause', to: 'hook', label: 'NEXT' },
        ],
      };
      const created = await http()
        .post('/api/v1/automation/workflows')
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({ name: 'Retry workflow', triggerType: 'automation.retry.test', graph });
      const workflow = bodyData<AutomationWorkflowView>(created);
      const secret = await http()
        .post(`/api/v1/automation/workflows/${workflow.id}/webhook-secret`)
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({ nodeId: 'hook', secret: `retry-secret-${randomUUID()}` });
      expect(secret.status).toBe(201);
      await http()
        .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({});

      const queue = harness.app.get(AutomationQueueService);
      await queue.pauseWorker();
      let executionId: string;
      try {
        const event = await http()
          .post('/api/v1/automation/events')
          .set('Origin', harness.origin)
          .set('Cookie', cookie)
          .set('Idempotency-Key', idem())
          .send({
            eventId: randomUUID(), type: 'automation.retry.test', version: 1,
            occurredAt: new Date().toISOString(),
            entity: { type: 'test_event', id: randomUUID() }, payload: {},
          });
        executionId = bodyData<{ executionIds: string[] }>(event).executionIds[0]!;

        await waitFor(async () => {
          const step = await harness.owner.automationExecutionStep.findFirst({
            where: { organizationId: owner.organizationId, executionId, nodeId: 'hook' },
          });
          return step?.status === 'PENDING' ? step : null;
        });
        await harness.owner.automationExecutionStep.updateMany({
          where: { organizationId: owner.organizationId, executionId, nodeId: 'hook' },
          data: { attempt: AUTOMATION_MAX_ATTEMPTS - 1, dueAt: null },
        });
      } finally {
        await queue.resumeWorker();
      }

      await waitFor(async () => {
        const row = await harness.owner.automationExecution.findFirst({
          where: { id: executionId, organizationId: owner.organizationId, status: 'FAILED' },
        });
        return row ?? null;
      });
      const dlq = await harness.owner.automationDlq.findFirst({
        where: { organizationId: owner.organizationId, executionId, nodeId: 'hook' },
      });
      expect(dlq?.status).toBe('OPEN');
      expect(requests).toBe(1);
      const messagesBefore = await harness.owner.notificationMessage.count({
        where: { organizationId: owner.organizationId, recipient: 'automation-retry@example.invalid' },
      });
      expect(messagesBefore).toBe(1);

      const retried = await http()
        .post(`/api/v1/automation/executions/${executionId}/retry`)
        .set('Origin', harness.origin)
        .set('Cookie', cookie)
        .set('Idempotency-Key', idem())
        .send({ nodeId: 'hook' });
      expect(retried.status).toBe(201);

      await waitFor(async () => {
        const row = await harness.owner.automationExecution.findFirst({
          where: { id: executionId, organizationId: owner.organizationId, status: 'COMPLETED' },
        });
        return row ?? null;
      });
      expect(requests).toBe(2);
      expect(await harness.owner.notificationMessage.count({
        where: { organizationId: owner.organizationId, recipient: 'automation-retry@example.invalid' },
      })).toBe(1);
      expect((await harness.owner.automationDlq.findFirst({
        where: { organizationId: owner.organizationId, executionId, nodeId: 'hook' },
      }))?.status).toBe('RETRIED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('cancels a delayed execution and keeps its logs in the owning organization', async () => {
    const owner = await registerOwner(harness, 'automation-cancel');
    const other = await registerOwner(harness, 'automation-cancel-other');
    const cookie = access(owner);
    const graph: AutomationGraph = {
      version: 1,
      nodes: [
        { id: 'trigger', type: 'trigger', config: {} },
        { id: 'pause', type: 'delay', config: { seconds: 60 } },
        { id: 'follow_up', type: 'task', config: { title: 'Should not run' } },
      ],
      edges: [
        { from: 'trigger', to: 'pause', label: 'NEXT' },
        { from: 'pause', to: 'follow_up', label: 'NEXT' },
      ],
    };
    const created = await http()
      .post('/api/v1/automation/workflows')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({ name: 'Cancellation workflow', triggerType: 'automation.cancel.test', graph });
    const workflow = bodyData<AutomationWorkflowView>(created);
    await http()
      .post(`/api/v1/automation/workflows/${workflow.id}/publish`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({});
    const event = await http()
      .post('/api/v1/automation/events')
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({
        eventId: randomUUID(), type: 'automation.cancel.test', version: 1,
        occurredAt: new Date().toISOString(),
        entity: { type: 'test_event', id: randomUUID() }, payload: {},
      });
    const executionId = bodyData<{ executionIds: string[] }>(event).executionIds[0]!;

    const cancelled = await http()
      .post(`/api/v1/automation/executions/${executionId}/cancel`)
      .set('Origin', harness.origin)
      .set('Cookie', cookie)
      .set('Idempotency-Key', idem())
      .send({});
    expect(cancelled.status).toBe(201);

    const detail = await http()
      .get(`/api/v1/automation/executions/${executionId}`)
      .set('Cookie', cookie);
    expect(bodyData<{ status: string }>(detail).status).toBe('CANCELLED');
    expect(await harness.owner.task.count({
      where: {
        organizationId: owner.organizationId,
        relatedType: 'AUTOMATION', relatedId: executionId,
      },
    })).toBe(0);

    const foreignDetail = await http()
      .get(`/api/v1/automation/executions/${executionId}`)
      .set('Cookie', access(other));
    expect(foreignDetail.status).toBe(404);
    expect(errorCode(foreignDetail)).toBe('EXECUTION_NOT_FOUND');
    expect(await harness.owner.automationExecutionLog.count({
      where: { organizationId: owner.organizationId, executionId },
    })).toBeGreaterThan(0);
    expect(await harness.owner.automationExecutionLog.count({
      where: { organizationId: other.organizationId, executionId },
    })).toBe(0);
  });
});
