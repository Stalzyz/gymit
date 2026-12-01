import {
  Inject, Injectable, forwardRef, type OnModuleDestroy, type OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { createHash, randomUUID } from 'node:crypto';
import {
  QUEUE_NAMES,
  type AutomationExecutionJobData,
  type AutomationPublishEventInput,
  type PermissionKey,
  type TenantContext,
} from '@gym-saas/types';
import { AppConfigService } from '../../platform/config/config.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { PlatformPrismaService } from '../../platform/database/platform-prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { AutomationEngineService } from './automation-engine.service';

interface ScheduleInput {
  organizationId: string;
  executionId: string;
  nodeId: string;
  attempt: number;
  delayMs: number;
  jobId: string;
  queueName: string;
}

@Injectable()
export class AutomationQueueService implements OnModuleInit, OnModuleDestroy {
  private connection: Redis | null = null;
  private executionQueue: Queue | null = null;
  private executionWorker: Worker | null = null;
  private relayTimer: ReturnType<typeof setInterval> | null = null;
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private relaying = false;
  private scheduling = false;

  constructor(
    private readonly config: AppConfigService,
    private readonly prisma: PrismaService,
    private readonly platform: PlatformPrismaService,
    @Inject(forwardRef(() => AutomationEngineService))
    private readonly engine: AutomationEngineService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.connection = new Redis(this.config.values.REDIS_URL, { maxRetriesPerRequest: null });
    this.executionQueue = new Queue(QUEUE_NAMES.automation, {
      connection: this.connection,
      defaultJobOptions: { removeOnComplete: true, removeOnFail: true, attempts: 1 },
    });
    this.executionWorker = new Worker(
      QUEUE_NAMES.automation,
      async (job) => {
        await this.engine.processExecutionJob(job.data as AutomationExecutionJobData);
      },
      { connection: this.connection, concurrency: 5 },
    );
    this.executionWorker.on('failed', (job, error) => {
      process.stderr.write(
        `[automation] job ${job?.id ?? 'unknown'} failed: ${error.message}\n`,
      );
    });

    await this.recoverPendingStepsInternal();
    this.relayTimer = setInterval(() => {
      void this.relayOutbox().catch((error: unknown) => {
        process.stderr.write(
          `[automation] outbox relay failed: ${error instanceof Error ? error.message : 'unknown'}\n`,
        );
      });
    }, 1000);
    this.schedulerTimer = setInterval(() => {
      void this.runSchedules().catch((error: unknown) => {
        process.stderr.write(
          `[automation] scheduler failed: ${error instanceof Error ? error.message : 'unknown'}\n`,
        );
      });
    }, 60_000);
    void this.relayOutbox().catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.relayTimer) clearInterval(this.relayTimer);
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    await this.executionWorker?.close();
    await this.executionQueue?.close();
    if (this.connection && this.connection.status !== 'end') await this.connection.quit();
  }

  /** Test-only reconstruction of a cold worker boot; production calls recoverPendingSteps on init. */
  async recoverPendingSteps(): Promise<void> {
    await this.recoverPendingStepsInternal();
  }

  /** Removes queued jobs so a recovery test can prove redelivery after a restart. */
  async resetQueue(): Promise<void> {
    await this.executionQueue?.drain(true);
  }

  /** Test-only gate so a retry test can set terminal state before the job runs. */
  async pauseWorker(): Promise<void> {
    await this.executionWorker?.pause();
  }

  async resumeWorker(): Promise<void> {
    await this.executionWorker?.resume();
  }

  async scheduleExecution(input: ScheduleInput): Promise<void> {
    const queue = this.executionQueue;
    if (!queue) throw new Error('AUTOMATION_QUEUE_NOT_READY');
    await queue.add(
      'execute-node',
      {
        organizationId: input.organizationId,
        executionId: input.executionId,
        nodeId: input.nodeId,
        attempt: input.attempt,
      },
      {
        jobId: input.jobId,
        delay: Math.max(0, input.delayMs),
      },
    );
  }

  /** Business events are relayed from the outbox with SKIP LOCKED. */
  async relayOutbox(): Promise<void> {
    if (this.relaying) return;
    this.relaying = true;
    try {
      const rows = await this.platform.domainEvent.findMany({
        where: { processedAt: null },
        orderBy: { occurredAt: 'asc' },
        take: 50,
      });
      const byOrg = new Map<string, typeof rows>();
      for (const row of rows) {
        const group = byOrg.get(row.organizationId) ?? [];
        group.push(row);
        byOrg.set(row.organizationId, group);
      }
      for (const [organizationId, events] of byOrg) {
        const ids = events.map((event) => event.id);
        const claimed = await withTenantTransaction(
          this.prisma,
          { organizationId, userId: randomUUID() },
          async (tx) => {
            const locked = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT "id" FROM "domain_events"
              WHERE "organizationId" = ${organizationId}::uuid
                AND "processedAt" IS NULL
                AND "id" = ANY(${ids}::uuid[])
              FOR UPDATE SKIP LOCKED
            `;
            const lockedIds = locked.map((row) => row.id);
            if (lockedIds.length === 0) return [];
            return tx.domainEvent.findMany({ where: { id: { in: lockedIds } } });
          },
        );
        const actorId = await this.findOrganizationActor(organizationId);
        if (!actorId) {
          process.stderr.write(
            `[automation] skipping outbox relay for org ${organizationId}: no active organization user\n`,
          );
          await withTenantTransaction(
            this.prisma,
            { organizationId, userId: randomUUID() },
            (tx) =>
              tx.domainEvent.updateMany({
                where: { id: { in: claimed.map((event) => event.id) } },
                data: { processedAt: new Date() },
              }),
          );
          continue;
        }
        for (const event of claimed) {
          const input: AutomationPublishEventInput = {
            eventId: event.id,
            type: event.eventType,
            version: event.schemaVersion,
            occurredAt: event.occurredAt.toISOString(),
            entity: { type: event.entityType, id: event.entityId },
            ...(event.outletId ? { outletId: event.outletId } : {}),
            payload: (event.payload ?? {}) as Record<string, unknown>,
            idempotencyKey: event.idempotencyKey,
          };
          await this.engine.ingestEvent(
            this.systemTenant(organizationId, actorId),
            input,
          );
        }
        if (claimed.length > 0) {
          await withTenantTransaction(
            this.prisma,
            { organizationId, userId: randomUUID() },
            (tx) =>
              tx.domainEvent.updateMany({
                where: { id: { in: claimed.map((event) => event.id) } },
                data: { processedAt: new Date() },
              }),
          );
        }
      }
    } finally {
      this.relaying = false;
    }
  }

  private async recoverPendingStepsInternal(): Promise<void> {
    const pending = await this.platform.automationExecutionStep.findMany({
      where: { status: { in: ['PENDING', 'RUNNING', 'WAITING'] } },
      orderBy: { createdAt: 'asc' },
      take: 200,
      select: {
        organizationId: true, executionId: true, nodeId: true, attempt: true, dueAt: true,
      },
    });
    for (const step of pending) {
      await this.scheduleExecution({
        organizationId: step.organizationId,
        executionId: step.executionId,
        nodeId: step.nodeId,
        attempt: step.attempt + 1,
        delayMs: step.dueAt ? Math.max(0, step.dueAt.getTime() - Date.now()) : 0,
        jobId: automationJobId(step.organizationId, step.executionId, step.nodeId, step.attempt + 1),
        queueName: QUEUE_NAMES.automation,
      });
    }
  }

  private async runSchedules(): Promise<void> {
    if (this.scheduling) return;
    this.scheduling = true;
    try {
      const due = await this.platform.automationSchedule.findMany({
        where: { status: 'ACTIVE', nextRunAt: { lte: new Date() } },
        orderBy: { nextRunAt: 'asc' },
        take: 50,
      });
      for (const schedule of due) {
        const workflow = await this.platform.automationWorkflow.findFirst({
          where: { id: schedule.workflowId, organizationId: schedule.organizationId },
          select: { currentVersionId: true, createdBy: true },
        });
        if (!workflow?.currentVersionId) continue;
        await this.engine.startExecution({
          organizationId: schedule.organizationId,
          userId: workflow.createdBy,
          workflowId: schedule.workflowId,
          versionId: workflow.currentVersionId,
          eventId: null,
          triggerType: 'schedule',
          context: {
            entity: { type: 'automation_schedule', id: schedule.id },
            schedule: { id: schedule.id, name: schedule.name },
            payload: {},
          },
        });
        await withTenantTransaction(
          this.prisma,
          { organizationId: schedule.organizationId, userId: workflow.createdBy },
          (tx) =>
            tx.automationSchedule.update({
              where: { id: schedule.id },
              data: {
                lastRunAt: new Date(),
                nextRunAt: nextRunFrom(schedule.rrule, new Date()),
              },
            }),
        );
      }
    } finally {
      this.scheduling = false;
    }
  }

  private async findOrganizationActor(organizationId: string): Promise<string | null> {
    const member = await this.platform.organizationUser.findFirst({
      where: { organizationId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
      select: { userId: true },
    });
    return member?.userId ?? null;
  }

  private async organizationActor(organizationId: string): Promise<string> {
    const userId = await this.findOrganizationActor(organizationId);
    if (!userId) throw new Error('AUTOMATION_ACTOR_NOT_FOUND');
    return userId;
  }

  private systemTenant(organizationId: string, userId: string): TenantContext {
    return {
      requestId: randomUUID(),
      userId,
      organizationId,
      organizationSlug: '',
      allowedOutletIds: 'ALL' as const,
      roleKeys: [],
      permissions: new Set<PermissionKey>(),
      subscription: { status: 'ACTIVE' as const, entitlements: [] },
      isPlatformAdmin: false,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    };
  }
}

/**
 * BullMQ custom job ids cannot contain colons. Hashing the composite key keeps
 * retries idempotent without leaking tenant ids into Redis key names.
 */
export function automationJobId(...parts: Array<string | number>): string {
  return createHash('sha256').update(parts.join(':')).digest('hex');
}

/** Minimal RFC-5545 subset: DAILY, HOURLY and WEEKLY intervals. */
export function nextRunFrom(rrule: string, from: Date): Date {
  const parts = new Map(
    rrule.split(';').map((part) => {
      const [key, value] = part.split('=');
      return [key ?? '', value ?? ''];
    }),
  );
  const interval = Number(parts.get('INTERVAL') ?? '1');
  const safeInterval = Number.isFinite(interval) && interval > 0 ? interval : 1;
  const frequency = parts.get('FREQ') ?? 'DAILY';
  const next = new Date(from.getTime());
  if (frequency === 'HOURLY') next.setUTCHours(next.getUTCHours() + safeInterval);
  else if (frequency === 'WEEKLY') next.setUTCDate(next.getUTCDate() + 7 * safeInterval);
  else next.setUTCDate(next.getUTCDate() + safeInterval);
  return next;
}
