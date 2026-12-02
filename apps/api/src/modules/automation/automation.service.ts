import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  AUTOMATION_ACTIONS, AUTOMATION_TRIGGERS,
  type AutomationActionView, type AutomationExecutionView, type AutomationGraph,
  type AutomationLogView, type AutomationPublishEventInput, type AutomationScheduleView,
  type AutomationStepView, type AutomationTriggerView, type AutomationWorkflowView,
  type TenantContext,
} from '@gym-saas/types';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import { AuditService } from '../../platform/audit/audit.service';
import { CryptoService } from '../../platform/crypto/crypto.service';
import { AutomationEngineService } from './automation-engine.service';
import { AutomationQueueService } from './automation-queue.service';
import { DEFAULT_WORKFLOWS } from './automation.defaults';
import { graphJson, validateAutomationGraph } from './automation.graph';

@Injectable()
export class AutomationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly publisher: OutboxPublisherService,
    private readonly queue: AutomationQueueService,
    private readonly engine: AutomationEngineService,
    private readonly crypto: CryptoService,
  ) {}

  async ensureDefaults(tenant: TenantContext): Promise<void> {
    const organizationId = tenant.organizationId;
    await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      for (const definition of DEFAULT_WORKFLOWS) {
        const existing = await tx.automationWorkflow.findFirst({
          where: { organizationId, name: definition.name },
          select: { id: true },
        });
        if (existing) continue;
        const validation = validateAutomationGraph(definition.graph);
        if (!validation.ok || !validation.graph) {
          throw new Error(`Invalid default workflow ${definition.name}: ${validation.message ?? ''}`);
        }
        const workflow = await tx.automationWorkflow.create({
          data: {
            id: randomUUID(), organizationId, name: definition.name,
            description: definition.description, triggerType: definition.triggerType,
            status: 'PAUSED', currentVersionId: null, version: 0,
            isDefault: true, createdBy: tenant.userId,
          },
        });
        const version = await tx.automationWorkflowVersion.create({
          data: {
            id: randomUUID(), organizationId, workflowId: workflow.id, version: 1,
            definitionJson: validation.graph as unknown as Prisma.InputJsonValue,
            validatedAt: new Date(), createdBy: tenant.userId,
          },
        });
        await tx.automationWorkflow.update({
          where: { id: workflow.id },
          data: { currentVersionId: version.id, version: 1 },
        });
      }
    });
  }

  async listWorkflows(tenant: TenantContext): Promise<AutomationWorkflowView[]> {
    await this.ensureDefaults(tenant);
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.automationWorkflow.findMany({
        where: { organizationId: tenant.organizationId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      const versions = await tx.automationWorkflowVersion.findMany({
        where: {
          organizationId: tenant.organizationId,
          id: { in: rows.flatMap((row) => (row.currentVersionId ? [row.currentVersionId] : [])) },
        },
      });
      const versionMap = new Map(versions.map((version) => [version.id, version]));
      return rows.map((row) => this.workflowView(row, versionMap.get(row.currentVersionId ?? '') ?? null));
    });
  }

  async getWorkflow(tenant: TenantContext, id: string): Promise<AutomationWorkflowView> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      tx.automationWorkflow.findFirst({
        where: { id, organizationId: tenant.organizationId },
      }),
    );
    if (!row) throw this.notFound('WORKFLOW_NOT_FOUND', 'Workflow not found');
    const version = row.currentVersionId
      ? await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
          tx.automationWorkflowVersion.findFirst({
            where: { id: row.currentVersionId ?? '', organizationId: tenant.organizationId },
          }),
        )
      : null;
    return this.workflowView(row, version);
  }

  async createWorkflow(
    tenant: TenantContext,
    input: { name: string; description?: string; triggerType: string; graph: AutomationGraph; triggerConfig?: Record<string, unknown> },
  ): Promise<AutomationWorkflowView> {
    const validation = validateAutomationGraph(input.graph);
    if (!validation.ok || !validation.graph) {
      throw new BadRequestException({
        code: validation.code ?? 'INVALID_WORKFLOW_GRAPH',
        message: validation.message ?? 'Invalid workflow graph',
      });
    }
    const result = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const workflow = await tx.automationWorkflow.create({
        data: {
          id: randomUUID(), organizationId: tenant.organizationId,
          name: input.name, description: input.description ?? null,
          triggerType: input.triggerType,
          triggerConfig: input.triggerConfig
            ? input.triggerConfig as Prisma.InputJsonValue
            : Prisma.JsonNull,
          status: 'DRAFT', version: 0, currentVersionId: null,
          createdBy: tenant.userId,
        },
      });
      const version = await tx.automationWorkflowVersion.create({
        data: {
          id: randomUUID(), organizationId: tenant.organizationId,
          workflowId: workflow.id, version: 1,
          definitionJson: validation.graph! as unknown as Prisma.InputJsonValue,
          validatedAt: new Date(), createdBy: tenant.userId,
        },
      });
      await tx.automationWorkflow.update({
        where: { id: workflow.id },
        data: { currentVersionId: version.id, version: 1 },
      });
      return { workflow, versionId: version.id };
    });
    await this.writeAudit(tenant, 'AUTOMATION_WORKFLOW_CREATED', result.workflow.id);
    return this.getWorkflow(tenant, result.workflow.id);
  }

  async updateWorkflow(
    tenant: TenantContext,
    id: string,
    expectedVersion: number,
    input: {
      name?: string; description?: string; triggerType?: string;
      graph?: AutomationGraph; triggerConfig?: Record<string, unknown>;
    },
  ): Promise<AutomationWorkflowView> {
    const existing = await this.findWorkflowRow(tenant, id);
    if (existing.version !== expectedVersion) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: `If-Match version ${expectedVersion} does not match current version ${existing.version}`,
      });
    }
    let graph: AutomationGraph | null = null;
    if (input.graph) {
      const validation = validateAutomationGraph(input.graph);
      if (!validation.ok || !validation.graph) {
        throw new BadRequestException({
          code: validation.code ?? 'INVALID_WORKFLOW_GRAPH',
          message: validation.message ?? 'Invalid workflow graph',
        });
      }
      graph = validation.graph;
    }
    const versionId = graph
      ? await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
          const version = await tx.automationWorkflowVersion.create({
            data: {
              id: randomUUID(), organizationId: tenant.organizationId,
              workflowId: id, version: existing.version + 1,
              definitionJson: graph as unknown as Prisma.InputJsonValue,
              validatedAt: new Date(), createdBy: tenant.userId,
            },
          });
          return version.id;
        })
      : existing.currentVersionId;
    await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      await tx.automationWorkflow.update({
        where: { id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.triggerType ? { triggerType: input.triggerType } : {}),
          ...(input.triggerConfig ? { triggerConfig: input.triggerConfig as Prisma.InputJsonValue } : {}),
          version: { increment: 1 },
          currentVersionId: versionId,
          updatedBy: tenant.userId,
        },
      });
    });
    await this.writeAudit(tenant, 'AUTOMATION_WORKFLOW_UPDATED', id);
    return this.getWorkflow(tenant, id);
  }

  validateGraph(graph: AutomationGraph): { valid: boolean; code?: string; message?: string } {
    const result = validateAutomationGraph(graph);
    return result.ok
      ? { valid: true }
      : { valid: false, code: result.code, message: result.message };
  }

  async testWorkflow(
    tenant: TenantContext,
    id: string,
    input: { eventType?: string; payload?: Record<string, unknown>; memberId?: string },
  ): Promise<{ executionId: string }> {
    const workflow = await this.getWorkflow(tenant, id);
    if (!workflow.currentVersionId) {
      throw new BadRequestException({
        code: 'VERSION_REQUIRED', message: 'Workflow has no version to test',
      });
    }
    const entityId = input.memberId ?? randomUUID();
    const executionId = await this.engine.startExecution({
      organizationId: tenant.organizationId,
      userId: tenant.userId,
      workflowId: id,
      versionId: workflow.currentVersionId,
      eventId: null,
      triggerType: input.eventType ?? workflow.triggerType,
      context: {
        entity: { type: input.memberId ? 'member' : 'test_event', id: entityId },
        payload: input.payload ?? {},
        member: { id: entityId },
      },
    });
    return { executionId };
  }

  async publishWorkflow(tenant: TenantContext, id: string): Promise<AutomationWorkflowView> {
    const workflow = await this.getWorkflow(tenant, id);
    const graph = workflow.graph;
    if (!graph) throw this.badRequest('GRAPH_MISSING', 'Workflow has no graph');
    const validation = validateAutomationGraph(graph);
    if (!validation.ok || !validation.graph) {
      throw new BadRequestException({
        code: validation.code ?? 'INVALID_WORKFLOW_GRAPH',
        message: validation.message ?? 'Invalid workflow graph',
      });
    }
    await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const version = await tx.automationWorkflowVersion.create({
        data: {
          id: randomUUID(), organizationId: tenant.organizationId,
          workflowId: id, version: workflow.version + 1,
          definitionJson: validation.graph! as unknown as Prisma.InputJsonValue,
          validatedAt: new Date(), publishedAt: new Date(), createdBy: tenant.userId,
        },
      });
      await tx.automationWorkflow.update({
        where: { id },
        data: {
          status: 'PUBLISHED', version: { increment: 1 },
          currentVersionId: version.id, updatedBy: tenant.userId,
        },
      });
    });
    await this.writeAudit(tenant, 'AUTOMATION_WORKFLOW_PUBLISHED', id);
    return this.getWorkflow(tenant, id);
  }

  async pauseWorkflow(tenant: TenantContext, id: string): Promise<AutomationWorkflowView> {
    await this.findWorkflowRow(tenant, id);
    await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
      tx.automationWorkflow.update({
        where: { id },
        data: { status: 'PAUSED', updatedBy: tenant.userId },
      }),
    );
    await this.writeAudit(tenant, 'AUTOMATION_WORKFLOW_PAUSED', id);
    return this.getWorkflow(tenant, id);
  }

  async duplicateWorkflow(
    tenant: TenantContext,
    id: string,
    name: string,
  ): Promise<AutomationWorkflowView> {
    const source = await this.getWorkflow(tenant, id);
    if (!source.graph) throw this.badRequest('GRAPH_MISSING', 'Workflow has no graph');
    return this.createWorkflow(tenant, {
      name,
      description: source.description ?? undefined,
      triggerType: source.triggerType,
      graph: source.graph,
    });
  }

  async publishEvent(
    tenant: TenantContext,
    input: AutomationPublishEventInput,
  ): Promise<{ duplicate: boolean; executionIds: string[] }> {
    const organizationId = tenant.organizationId;
    await this.engine.assertEntityBelongsToOrg(tenant, input.entity as { type: string; id: string });
    let duplicate = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      (await tx.automationEvent.findUnique({
        where: { organizationId_eventId: { organizationId, eventId: input.eventId } },
        select: { id: true },
      })) !== null,
    );
    if (!duplicate) {
      try {
        await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
          this.publisher.publish(tx, organizationId, {
            id: input.eventId,
            type: input.type,
            version: input.version,
            entityType: input.entity.type,
            entityId: input.entity.id,
            outletId: input.outletId ?? null,
            payload: input.payload,
            idempotencyKey: input.idempotencyKey,
            occurredAt: new Date(input.occurredAt),
          }),
        );
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') duplicate = true;
        else throw error;
      }
    }
    if (!duplicate) await this.queue.relayOutbox();
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const executions = await tx.automationExecution.findMany({
        where: { organizationId, eventId: input.eventId },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return { duplicate, executionIds: executions.map((row) => row.id) };
    });
  }

  async listExecutions(
    tenant: TenantContext,
    query: { workflowId?: string; status?: string; page?: number; limit?: number },
  ): Promise<{ items: AutomationExecutionView[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const where = {
        organizationId: tenant.organizationId,
        ...(query.workflowId ? { workflowId: query.workflowId } : {}),
        ...(query.status ? { status: query.status as Prisma.EnumAutomationExecutionStatusFilter } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.automationExecution.findMany({
          where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        }),
        tx.automationExecution.count({ where }),
      ]);
      return { items: rows.map((row) => this.executionView(row)), total, page, limit };
    });
  }

  async getExecution(
    tenant: TenantContext,
    id: string,
  ): Promise<AutomationExecutionView & { steps: AutomationStepView[]; logs: AutomationLogView[] }> {
    const result = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const execution = await tx.automationExecution.findFirst({
        where: { id, organizationId: tenant.organizationId },
      });
      if (!execution) return null;
      const [steps, logs] = await Promise.all([
        tx.automationExecutionStep.findMany({
          where: { organizationId: tenant.organizationId, executionId: id },
          orderBy: { createdAt: 'asc' },
        }),
        tx.automationExecutionLog.findMany({
          where: { organizationId: tenant.organizationId, executionId: id },
          orderBy: { createdAt: 'asc' },
          take: 100,
        }),
      ]);
      return { execution, steps, logs };
    });
    if (!result) throw this.notFound('EXECUTION_NOT_FOUND', 'Execution not found');
    return {
      ...this.executionView(result.execution),
      steps: result.steps.map((step) => ({
        id: step.id, nodeId: step.nodeId,
        nodeType: step.nodeType as AutomationStepView['nodeType'],
        status: step.status as AutomationStepView['status'],
        attempt: step.attempt, idempotencyKey: step.idempotencyKey,
        errorCode: step.errorCode,
        startedAt: step.startedAt?.toISOString() ?? null,
        completedAt: step.completedAt?.toISOString() ?? null,
      })),
      logs: result.logs.map((log) => ({
        id: log.id, level: log.level as AutomationLogView['level'],
        message: log.message, createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  async cancelExecution(
    tenant: TenantContext,
    id: string,
  ): Promise<{ cancelled: boolean; execution?: AutomationExecutionView }> {
    const cancelled = await this.engine.cancelExecution(
      tenant.organizationId,
      id,
      tenant.userId,
    );
    if (!cancelled) throw this.notFound('EXECUTION_NOT_FOUND', 'Execution not found');
    await this.writeAudit(tenant, 'AUTOMATION_EXECUTION_CANCELLED', id);
    // Fetch the updated execution view so callers see the new status
    const execution = await this.getExecution(tenant, id);
    return { cancelled, execution };
  }

  async retryExecution(
    tenant: TenantContext,
    id: string,
    nodeId?: string,
  ): Promise<{ retried: boolean }> {
    const retried = await this.engine.retryExecution(
      tenant.organizationId, id, tenant.userId, nodeId,
    );
    if (!retried) throw this.notFound('EXECUTION_NOT_FOUND', 'Execution not found');
    await this.writeAudit(tenant, 'AUTOMATION_EXECUTION_RETRIED', id);
    return { retried };
  }

  triggers(): AutomationTriggerView[] {
    return AUTOMATION_TRIGGERS.map((type) => ({
      type,
      description: type === 'schedule' ? 'Runs on a saved schedule' : `Fires on ${type}`,
    }));
  }

  actions(): AutomationActionView[] {
    return AUTOMATION_ACTIONS.map((type) => ({
      type,
      description: `Executes a ${type} action`,
    }));
  }

  templates(): Array<{ name: string; triggerType: string; description: string }> {
    return DEFAULT_WORKFLOWS.map((definition) => ({
      name: definition.name,
      triggerType: definition.triggerType,
      description: definition.description,
    }));
  }

  async listSchedules(tenant: TenantContext, workflowId?: string): Promise<AutomationScheduleView[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.automationSchedule.findMany({
        where: {
          organizationId: tenant.organizationId,
          ...(workflowId ? { workflowId } : {}),
        },
        orderBy: { nextRunAt: 'asc' },
      });
      return rows.map((row) => ({
        id: row.id, workflowId: row.workflowId, name: row.name, rrule: row.rrule,
        nextRunAt: row.nextRunAt.toISOString(),
        lastRunAt: row.lastRunAt?.toISOString() ?? null,
        status: row.status as AutomationScheduleView['status'],
      }));
    });
  }

  async createSchedule(
    tenant: TenantContext,
    workflowId: string,
    input: { name: string; rrule: string; nextRunAt: string; config?: Record<string, unknown> },
  ): Promise<AutomationScheduleView> {
    await this.findWorkflowRow(tenant, workflowId);
    if (!/^(FREQ=(DAILY|HOURLY|WEEKLY))/.test(input.rrule)) {
      throw this.badRequest('INVALID_RRULE', 'Only DAILY, HOURLY and WEEKLY intervals are supported');
    }
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
      tx.automationSchedule.create({
        data: {
          id: randomUUID(), organizationId: tenant.organizationId, workflowId,
          name: input.name, rrule: input.rrule,
          nextRunAt: new Date(input.nextRunAt),
          configJson: input.config ? input.config as Prisma.InputJsonValue : Prisma.JsonNull,
        },
      }),
    );
    return {
      id: row.id, workflowId: row.workflowId, name: row.name, rrule: row.rrule,
      nextRunAt: row.nextRunAt.toISOString(), lastRunAt: null,
      status: row.status as AutomationScheduleView['status'],
    };
  }

  async updateSchedule(
    tenant: TenantContext,
    id: string,
    input: { name?: string; rrule?: string; nextRunAt?: string; active?: boolean },
  ): Promise<AutomationScheduleView> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const existing = await tx.automationSchedule.findFirst({
        where: { id, organizationId: tenant.organizationId },
      });
      if (!existing) return null;
      return tx.automationSchedule.update({
        where: { id },
        data: {
          ...(input.name ? { name: input.name } : {}),
          ...(input.rrule ? { rrule: input.rrule } : {}),
          ...(input.nextRunAt ? { nextRunAt: new Date(input.nextRunAt) } : {}),
          ...(input.active !== undefined
            ? { status: input.active ? 'ACTIVE' as const : 'PAUSED' as const }
            : {}),
        },
      });
    });
    if (!row) throw this.notFound('SCHEDULE_NOT_FOUND', 'Schedule not found');
    return {
      id: row.id, workflowId: row.workflowId, name: row.name, rrule: row.rrule,
      nextRunAt: row.nextRunAt.toISOString(),
      lastRunAt: row.lastRunAt?.toISOString() ?? null,
      status: row.status as AutomationScheduleView['status'],
    };
  }

  async deleteSchedule(tenant: TenantContext, id: string): Promise<void> {
    const deleted = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const result = await tx.automationSchedule.deleteMany({
        where: { id, organizationId: tenant.organizationId },
      });
      return result.count > 0;
    });
    if (!deleted) throw this.notFound('SCHEDULE_NOT_FOUND', 'Schedule not found');
  }

  async setWebhookSecret(
    tenant: TenantContext,
    workflowId: string,
    nodeId: string,
    secret: string,
  ): Promise<{ stored: boolean }> {
    const workflow = await this.getWorkflow(tenant, workflowId);
    const node = workflow.graph?.nodes.find((candidate) => candidate.id === nodeId);
    if (!node || node.type !== 'webhook') {
      throw this.notFound('WEBHOOK_NODE_NOT_FOUND', 'Webhook node not found in workflow');
    }
    const sealed = this.crypto.seal(secret);
    await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
      tx.automationWebhookCredential.upsert({
        where: {
          automation_webhook_credential_node_key: {
            organizationId: tenant.organizationId, workflowId, nodeId,
          },
        },
        create: {
          id: randomUUID(), organizationId: tenant.organizationId, workflowId, nodeId,
          ciphertext: sealed.ciphertext, encryptedDek: sealed.encryptedDek,
          nonce: sealed.nonce, authTag: sealed.authTag, keyVersion: sealed.keyVersion,
        },
        update: {
          ciphertext: sealed.ciphertext, encryptedDek: sealed.encryptedDek,
          nonce: sealed.nonce, authTag: sealed.authTag, keyVersion: sealed.keyVersion,
        },
      }),
    );
    return { stored: true };
  }

  private async findWorkflowRow(tenant: TenantContext, id: string) {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
      tx.automationWorkflow.findFirst({
        where: { id, organizationId: tenant.organizationId },
      }),
    );
    if (!row) throw this.notFound('WORKFLOW_NOT_FOUND', 'Workflow not found');
    return row;
  }

  private workflowView(
    row: {
      id: string; name: string; description: string | null; status: string;
      triggerType: string; version: number; currentVersionId: string | null;
      isDefault: boolean; createdAt: Date; updatedAt: Date;
    },
    version: { definitionJson: Prisma.JsonValue } | null,
  ): AutomationWorkflowView {
    return {
      id: row.id, name: row.name, description: row.description,
      status: row.status as AutomationWorkflowView['status'],
      triggerType: row.triggerType as AutomationWorkflowView['triggerType'],
      version: row.version, currentVersionId: row.currentVersionId,
      isDefault: row.isDefault,
      graph: version ? graphJson(version.definitionJson) : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private executionView(row: {
    id: string; workflowId: string; versionId: string; eventId: string | null;
    status: string; errorCode: string | null; error: string | null;
    startedAt: Date | null; completedAt: Date | null; cancelledAt: Date | null;
    createdAt: Date;
  }): AutomationExecutionView {
    return {
      id: row.id, workflowId: row.workflowId, versionId: row.versionId,
      eventId: row.eventId,
      status: row.status as AutomationExecutionView['status'],
      errorCode: row.errorCode, error: row.error,
      startedAt: row.startedAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      cancelledAt: row.cancelledAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async writeAudit(tenant: TenantContext, action: string, targetId: string): Promise<void> {
    await this.audit.write({
      organizationId: tenant.organizationId,
      actorType: 'USER',
      actorId: tenant.userId,
      action,
      targetType: 'automation_workflow',
      targetId,
    });
  }

  private identity(tenant: TenantContext): { organizationId: string; userId: string } {
    return { organizationId: tenant.organizationId, userId: tenant.userId };
  }

  private notFound(code: string, message: string): NotFoundException {
    return new NotFoundException({ code, message });
  }

  private badRequest(code: string, message: string): BadRequestException {
    return new BadRequestException({ code, message });
  }
}
