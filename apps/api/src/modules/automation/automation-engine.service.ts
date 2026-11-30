import { BadRequestException, Inject, Injectable, forwardRef } from '@nestjs/common';
import { MemberStatus, Prisma } from '@prisma/client';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  AUTOMATION_EXECUTION_TIMEOUT_MS,
  AUTOMATION_LOOP_THRESHOLD,
  AUTOMATION_LOOP_WINDOW_MS,
  AUTOMATION_MAX_ATTEMPTS,
  AUTOMATION_NODE_TIMEOUT_MS,
  AUTOMATION_RETRY_DELAYS_MS,
  QUEUE_NAMES,
  type AutomationExecutionJobData,
  type AutomationGraph,
  type AutomationGraphNode,
  type AutomationPublishEventInput,
  type TenantContext,
} from '@gym-saas/types';
import { automationExecutionJobSchema } from '@gym-saas/validation';
import { PrismaService } from '../../platform/database/prisma.service';
import { PlatformPrismaService } from '../../platform/database/platform-prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { CryptoService } from '../../platform/crypto/crypto.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AutomationRateLimitService } from './automation-rate-limit.service';
import { AutomationQueueService, automationJobId } from './automation-queue.service';
import {
  evaluateCondition,
  graphJson,
  nextEdges,
  resolveTemplateVariables,
  triggerNodeId,
} from './automation.graph';

class NodeFailure extends BadRequestException {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable = true,
  ) {
    super({ code, message });
  }
}

type JsonRecord = Record<string, unknown>;

interface CreatedExecution {
  executionId: string;
  organizationId: string;
  graph: AutomationGraph;
  initialNodeIds: string[];
}

interface PreparedStep {
  executionId: string;
  organizationId: string;
  node: AutomationGraphNode;
  graph: AutomationGraph;
  attempt: number;
  tenant: TenantContext;
}

@Injectable()
export class AutomationEngineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly platform: PlatformPrismaService,
    private readonly notifications: NotificationsService,
    private readonly crypto: CryptoService,
    private readonly rateLimit: AutomationRateLimitService,
    @Inject(forwardRef(() => AutomationQueueService))
    private readonly queue: AutomationQueueService,
  ) {}

  /** Rejects an event whose claimed tenant-owned entity belongs elsewhere. */
  async assertEntityBelongsToOrg(
    tenant: TenantContext,
    entity: { type: string; id: string },
  ): Promise<void> {
    const belongs = await withTenantTransaction(this.prisma, this.identity(tenant), (tx) =>
      this.entityExistsInTx(tx, tenant.organizationId, entity.type, entity.id),
    );
    if (!belongs) {
      throw new NodeFailure('FOREIGN_ENTITY', 'Event entity does not belong to this organization', false);
    }
  }

  /** Idempotently records an event and starts every published matching workflow. */
  async ingestEvent(
    tenant: TenantContext,
    event: AutomationPublishEventInput,
  ): Promise<{ duplicate: boolean; executionIds: string[] }> {
    const organizationId = tenant.organizationId;
    const result = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const existing = await tx.automationEvent.findUnique({
        where: { organizationId_eventId: { organizationId, eventId: event.eventId } },
        select: { id: true },
      });
      if (existing) return { duplicate: true, created: [] as CreatedExecution[] };

      try {
        await tx.automationEvent.create({
          data: {
            id: randomUUID(),
            organizationId,
            eventId: event.eventId,
            eventType: event.type,
            entityId: event.entity.id,
            payload: event.payload as Prisma.InputJsonValue,
            schemaVersion: event.version,
          },
        });
      } catch (error) {
        if (this.isUniqueViolation(error)) {
          return { duplicate: true, created: [] as CreatedExecution[] };
        }
        throw error;
      }

      const workflows = await tx.automationWorkflow.findMany({
        where: {
          organizationId,
          status: 'PUBLISHED',
          triggerType: event.type,
          currentVersionId: { not: null },
        },
        select: { id: true, currentVersionId: true },
      });
      const context: JsonRecord = {
        organizationId,
        actorUserId: tenant.userId,
        event: { ...event, organizationId },
        entity: event.entity,
        payload: event.payload,
      };
      const created: CreatedExecution[] = [];
      for (const workflow of workflows) {
        if (!workflow.currentVersionId) continue;
        if (await this.isLooping(tx, organizationId, workflow.id, event.entity.id)) {
          continue;
        }
        const execution = await this.createExecutionInTx(
          tx,
          organizationId,
          workflow.id,
          workflow.currentVersionId,
          event.eventId,
          event.type,
          context,
        );
        created.push(execution);
      }
      await tx.automationEvent.update({
        where: { organizationId_eventId: { organizationId, eventId: event.eventId } },
        data: { status: 'PROCESSED', processedAt: new Date() },
      });
      return { duplicate: false, created };
    });

    for (const execution of result.created) {
      for (const nodeId of execution.initialNodeIds) {
        await this.schedule(execution.organizationId, execution.executionId, nodeId, 0, 1);
      }
    }
    return {
      duplicate: result.duplicate,
      executionIds: result.created.map((row) => row.executionId),
    };
  }

  /** Creates a runnable execution for manual tests, schedules or retries. */
  async startExecution(params: {
    organizationId: string;
    userId: string;
    workflowId: string;
    versionId?: string;
    eventId?: string | null;
    triggerType: string;
    context: JsonRecord;
  }): Promise<string> {
    const tenant = this.systemTenant(params.organizationId, params.userId);
    const created = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const workflow = await tx.automationWorkflow.findFirst({
        where: { id: params.workflowId, organizationId: params.organizationId },
        select: { id: true, currentVersionId: true },
      });
      if (!workflow) throw new NodeFailure('WORKFLOW_NOT_FOUND', 'Workflow not found', false);
      const versionId = params.versionId ?? workflow.currentVersionId;
      if (!versionId) throw new NodeFailure('VERSION_REQUIRED', 'Workflow has no version', false);
      return this.createExecutionInTx(
        tx,
        params.organizationId,
        workflow.id,
        versionId,
        params.eventId ?? null,
        params.triggerType,
        { ...params.context, organizationId: params.organizationId, actorUserId: params.userId },
      );
    });
    for (const nodeId of created.initialNodeIds) {
      await this.schedule(created.organizationId, created.executionId, nodeId, 0, 1);
    }
    return created.executionId;
  }

  /** BullMQ processor entry point. All tenant identity is revalidated here. */
  async processExecutionJob(data: AutomationExecutionJobData): Promise<void> {
    const parsed = automationExecutionJobSchema.safeParse(data);
    if (!parsed.success) throw new NodeFailure('INVALID_JOB', 'Invalid automation job', false);
    const job = parsed.data;
    const execution = await this.platform.automationExecution.findUnique({
      where: { id: job.executionId },
      select: {
        id: true, organizationId: true, status: true, deadlineAt: true,
        contextJson: true, versionId: true,
      },
    });
    if (!execution) throw new NodeFailure('EXECUTION_NOT_FOUND', 'Execution not found', false);
    if (execution.organizationId !== job.organizationId) {
      throw new NodeFailure('TENANT_MISMATCH', 'Job organization does not match execution', false);
    }
    const contextJson = execution.contextJson as JsonRecord;
    const actorUserId = typeof contextJson.actorUserId === 'string'
      ? contextJson.actorUserId
      : await this.workflowCreator(execution.organizationId, execution.versionId);
    const tenant = this.systemTenant(execution.organizationId, actorUserId);

    const prepared = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const current = await tx.automationExecution.findFirst({
        where: { id: execution.id, organizationId: execution.organizationId },
      });
      if (!current) return null;
      if (['CANCELLED', 'COMPLETED', 'FAILED'].includes(current.status)) return null;
      if (current.deadlineAt.getTime() <= Date.now()) {
        await this.failExecution(
          tx,
          execution.organizationId,
          execution.id,
          null,
          'EXECUTION_TIMEOUT',
          'Execution exceeded its 10 minute deadline',
        );
        return null;
      }
      if (current.status === 'PENDING' || current.status === 'WAITING') {
        await tx.automationExecution.update({
          where: { id: execution.id },
          data: { status: 'RUNNING', startedAt: current.startedAt ?? new Date() },
        });
      }

      const version = await tx.automationWorkflowVersion.findFirst({
        where: { id: current.versionId, organizationId: execution.organizationId },
        select: { definitionJson: true },
      });
      const graph = graphJson(version?.definitionJson);
      if (!graph) throw new NodeFailure('GRAPH_MISSING', 'Workflow version graph is missing', false);
      const rootNodeIds = triggerNodeId(graph)
        ? nextEdges(graph, triggerNodeId(graph)!).map((edge) => edge.to)
        : [];
      const nodeId = job.nodeId ?? rootNodeIds[0];
      if (!nodeId) return null;
      const node = graph.nodes.find((candidate) => candidate.id === nodeId);
      if (!node || node.type === 'trigger') return null;
      const step = await tx.automationExecutionStep.findFirst({
        where: {
          organizationId: execution.organizationId,
          executionId: execution.id,
          nodeId,
        },
      });
      if (!step) throw new NodeFailure('STEP_NOT_FOUND', 'Execution step not found', false);
      if (['SUCCEEDED', 'FAILED', 'SKIPPED'].includes(step.status)) return null;
      if (step.status === 'WAITING' && step.dueAt && step.dueAt.getTime() > Date.now()) {
        return null;
      }
      if (step.attempt >= AUTOMATION_MAX_ATTEMPTS) return null;

      const attempt = step.attempt + 1;
      await tx.automationExecutionStep.update({
        where: { id: step.id },
        data: {
          status: 'RUNNING',
          attempt,
          startedAt: new Date(),
          errorCode: null,
          error: null,
        },
      });
      await this.writeLog(tx, execution.organizationId, execution.id, step.id, 'INFO',
        `Executing node ${node.type}`, { nodeId });
      return {
        executionId: execution.id,
        organizationId: execution.organizationId,
        node,
        graph,
        attempt,
        tenant,
      } satisfies PreparedStep;
    });

    if (!prepared) return;
    try {
      const output = await this.withNodeTimeout(() =>
        this.executeNode(prepared, currentContext(contextJson)),
      );
      await this.completeStep(prepared, output);
    } catch (error) {
      const failure = error instanceof NodeFailure
        ? error
        : new NodeFailure('NODE_FAILED', error instanceof Error ? error.message : 'Node failed');
      await this.handleFailure(prepared, failure);
    }
  }

  async cancelExecution(
    organizationId: string,
    executionId: string,
    actorUserId: string,
  ): Promise<boolean> {
    const tenant = this.systemTenant(organizationId, actorUserId);
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const execution = await tx.automationExecution.findFirst({
        where: { id: executionId, organizationId },
      });
      if (!execution) return false;
      if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(execution.status)) return true;
      await tx.automationExecutionStep.updateMany({
        where: {
          organizationId, executionId,
          status: { in: ['PENDING', 'WAITING', 'RUNNING'] },
        },
        data: { status: 'SKIPPED', completedAt: new Date() },
      });
      await tx.automationExecution.update({
        where: { id: executionId },
        data: { status: 'CANCELLED', cancelledAt: new Date(), completedAt: new Date() },
      });
      await this.writeLog(tx, organizationId, executionId, null, 'WARN', 'Execution cancelled', {});
      return true;
    });
  }

  async retryExecution(
    organizationId: string,
    executionId: string,
    actorUserId: string,
    nodeId?: string,
  ): Promise<boolean> {
    const tenant = this.systemTenant(organizationId, actorUserId);
    const scheduled = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const execution = await tx.automationExecution.findFirst({
        where: { id: executionId, organizationId },
      });
      if (!execution) return null;
      const failedSteps = await tx.automationExecutionStep.findMany({
        where: {
          organizationId, executionId,
          status: 'FAILED',
          ...(nodeId ? { nodeId } : {}),
        },
      });
      if (failedSteps.length === 0) return [] as string[];
      for (const step of failedSteps) {
        await tx.automationExecutionStep.update({
          where: { id: step.id },
          data: { status: 'PENDING', attempt: 0, errorCode: null, error: null, dueAt: null },
        });
      }
      await tx.automationExecution.update({
        where: { id: executionId },
        data: { status: 'RUNNING', errorCode: null, error: null, completedAt: null },
      });
      await tx.automationDlq.updateMany({
        where: { organizationId, executionId, status: 'OPEN', ...(nodeId ? { nodeId } : {}) },
        data: { status: 'RETRIED', retryCount: { increment: 1 } },
      });
      await this.writeLog(tx, organizationId, executionId, null, 'INFO', 'Execution retried', {
        nodeIds: failedSteps.map((step) => step.nodeId),
      });
      return failedSteps.map((step) => step.nodeId);
    });
    if (!scheduled) return false;
    for (const retryNodeId of scheduled) {
      await this.schedule(organizationId, executionId, retryNodeId, 0, 1);
    }
    return true;
  }

  private async createExecutionInTx(
    tx: TenantPrismaClient,
    organizationId: string,
    workflowId: string,
    versionId: string,
    eventId: string | null,
    triggerType: string,
    context: JsonRecord,
  ): Promise<CreatedExecution> {
    const version = await tx.automationWorkflowVersion.findFirst({
      where: { id: versionId, organizationId },
      select: { definitionJson: true },
    });
    const graph = graphJson(version?.definitionJson);
    if (!graph) throw new NodeFailure('GRAPH_MISSING', 'Workflow version graph is missing', false);
    const execution = await tx.automationExecution.create({
      data: {
        id: randomUUID(),
        organizationId,
        workflowId,
        versionId,
        eventId,
        triggerType,
        status: 'PENDING',
        contextJson: context as Prisma.InputJsonValue,
        deadlineAt: new Date(Date.now() + AUTOMATION_EXECUTION_TIMEOUT_MS),
      },
    });
    for (const node of graph.nodes) {
      await tx.automationExecutionStep.create({
        data: {
          id: randomUUID(),
          organizationId,
          executionId: execution.id,
          nodeId: node.id,
          nodeType: node.type,
          status: node.type === 'trigger' ? 'SUCCEEDED' : 'PENDING',
          idempotencyKey: `automation:${organizationId}:${execution.id}:${node.id}`,
          completedAt: node.type === 'trigger' ? new Date() : null,
        },
      });
    }
    await this.writeLog(tx, organizationId, execution.id, null, 'INFO', 'Execution created', {
      workflowId, versionId, eventId,
    });
    return {
      executionId: execution.id,
      organizationId,
      graph,
      initialNodeIds: triggerNodeId(graph)
        ? nextEdges(graph, triggerNodeId(graph)!).map((edge) => edge.to)
        : [],
    };
  }

  private async completeStep(
    prepared: PreparedStep,
    output: { output: JsonRecord; waitUntil?: Date; branch?: 'TRUE' | 'FALSE'; skip?: boolean },
  ): Promise<void> {
    const tenant = prepared.tenant;
    const result = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      if (output.waitUntil) {
        await tx.automationExecutionStep.update({
          where: {
            automation_execution_step_node_key: {
              organizationId: prepared.organizationId,
              executionId: prepared.executionId,
              nodeId: prepared.node.id,
            },
          },
          data: { status: 'WAITING', dueAt: output.waitUntil, outputJson: output.output as Prisma.InputJsonValue },
        });
        await tx.automationExecution.update({
          where: { id: prepared.executionId },
          data: { status: 'WAITING' },
        });
        await this.writeLog(tx, prepared.organizationId, prepared.executionId, null, 'INFO',
          'Step delayed', { nodeId: prepared.node.id, dueAt: output.waitUntil.toISOString() });
        return { nodeIds: [] as string[], wakeUpAt: output.waitUntil };
      }

      const edges = output.skip
        ? []
        : output.branch
          ? nextEdges(prepared.graph, prepared.node.id, output.branch)
          : nextEdges(prepared.graph, prepared.node.id);
      await tx.automationExecutionStep.update({
        where: {
          automation_execution_step_node_key: {
            organizationId: prepared.organizationId,
            executionId: prepared.executionId,
            nodeId: prepared.node.id,
          },
        },
        data: {
          status: output.skip ? 'SKIPPED' : 'SUCCEEDED',
          outputJson: output.output as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });
      await this.writeLog(tx, prepared.organizationId, prepared.executionId, null, 'INFO',
        `Node ${prepared.node.type} completed`, { nodeId: prepared.node.id });

      const pending = await tx.automationExecutionStep.count({
        where: {
          organizationId: prepared.organizationId,
          executionId: prepared.executionId,
          status: { in: ['PENDING', 'RUNNING', 'WAITING'] },
        },
      });
      if (pending === 0) {
        await tx.automationExecution.update({
          where: { id: prepared.executionId },
          data: { status: 'COMPLETED', completedAt: new Date() },
        });
      }
      return { nodeIds: edges.map((edge) => edge.to), wakeUpAt: undefined as Date | undefined };
    });

    if (result.wakeUpAt) {
      await this.schedule(
        prepared.organizationId,
        prepared.executionId,
        prepared.node.id,
        Math.max(0, result.wakeUpAt.getTime() - Date.now()),
        prepared.attempt + 1,
      );
    }
    for (const nodeId of result.nodeIds) {
      await this.schedule(prepared.organizationId, prepared.executionId, nodeId, 0, 1);
    }
  }

  private async handleFailure(prepared: PreparedStep, failure: NodeFailure): Promise<void> {
    const retryable = failure.retryable && prepared.attempt < AUTOMATION_MAX_ATTEMPTS;
    const delayIndex = Math.max(0, prepared.attempt - 1);
    const delay = retryable
      ? (AUTOMATION_RETRY_DELAYS_MS[delayIndex] ?? AUTOMATION_RETRY_DELAYS_MS.at(-1) ?? 6 * 60 * 60_000)
      : 0;

    await withTenantTransaction(this.prisma, this.identity(prepared.tenant), async (tx) => {
      await tx.automationExecutionStep.update({
        where: {
          automation_execution_step_node_key: {
            organizationId: prepared.organizationId,
            executionId: prepared.executionId,
            nodeId: prepared.node.id,
          },
        },
        data: {
          status: retryable ? 'PENDING' : 'FAILED',
          errorCode: failure.code,
          error: failure.message,
          dueAt: retryable ? new Date(Date.now() + delay) : null,
          completedAt: retryable ? null : new Date(),
        },
      });
      await this.writeLog(tx, prepared.organizationId, prepared.executionId, null,
        retryable ? 'WARN' : 'ERROR', `Node ${prepared.node.type} failed`, {
          nodeId: prepared.node.id, code: failure.code, attempt: prepared.attempt,
        });
      if (!retryable) {
        await this.failExecution(
          tx,
          prepared.organizationId,
          prepared.executionId,
          prepared.node.id,
          failure.code,
          failure.message,
        );
      }
    });

    if (retryable) {
      await this.schedule(
        prepared.organizationId,
        prepared.executionId,
        prepared.node.id,
        delay,
        prepared.attempt + 1,
      );
    }
  }

  private async failExecution(
    tx: TenantPrismaClient,
    organizationId: string,
    executionId: string,
    nodeId: string | null,
    code: string,
    message: string,
  ): Promise<void> {
    await tx.automationExecution.update({
      where: { id: executionId },
      data: { status: 'FAILED', errorCode: code, error: message, completedAt: new Date() },
    });
    await tx.automationDlq.upsert({
      where: {
        organizationId_executionId_nodeId: {
          organizationId, executionId, nodeId: nodeId ?? '__execution__',
        },
      },
      create: {
        id: randomUUID(), organizationId, executionId,
        nodeId: nodeId ?? '__execution__',
        errorCode: code, error: message, retryCount: 0,
      },
      update: { errorCode: code, error: message, status: 'OPEN', resolvedAt: null },
    });
  }

  private async executeNode(
    prepared: PreparedStep,
    context: JsonRecord,
  ): Promise<{ output: JsonRecord; waitUntil?: Date; branch?: 'TRUE' | 'FALSE'; skip?: boolean }> {
    const { node, organizationId } = prepared;
    const config = node.config;
    const rateAction = node.type === 'webhook'
      ? 'webhook'
      : ['whatsapp', 'email', 'notification'].includes(node.type)
        ? 'messaging'
        : 'default';
    if (!await this.rateLimit.take(organizationId, rateAction)) {
      throw new NodeFailure('RATE_LIMITED', 'Per-org automation rate limit exceeded');
    }

    switch (node.type) {
      case 'condition': {
        const result = evaluateCondition(config, context);
        return { output: { result }, branch: result ? 'TRUE' : 'FALSE' };
      }
      case 'delay': {
        if (prepared.attempt === 1) {
          return { output: { delayed: true }, waitUntil: new Date(Date.now() + (config.seconds ?? 1) * 1000) };
        }
        return { output: { delayed: false } };
      }
      case 'whatsapp':
      case 'email':
      case 'notification': {
        const channel = node.type === 'email'
          ? 'EMAIL'
          : node.type === 'whatsapp'
            ? 'WHATSAPP'
            : (config.channel ?? 'EMAIL');
        const recipient = this.resolveRecipient(config, context, channel);
        if (!recipient) throw new NodeFailure('RECIPIENT_REQUIRED', 'Recipient could not be resolved', false);
        const purpose = config.purpose ?? 'UTILITY';
        const templateVariables = resolveTemplateVariables(config.templateVariables, context);
        const result = await this.notifications.send(
          prepared.tenant,
          {
            channel,
            recipient,
            purpose,
            ...(templateVariables && Object.keys(templateVariables).length > 0 ? { templateVariables } : {}),
            ...(config.templateName ? { templateName: config.templateName } : {}),
            ...(config.sessionText ? { sessionText: config.sessionText } : {}),
            ...(config.subject ? { subject: config.subject } : {}),
            ...(config.htmlContent ? { htmlContent: config.htmlContent } : {}),
          },
          `automation:${organizationId}:${prepared.executionId}:${node.id}`,
        );
        if (result.errorCode || ['FAILED', 'SUPPRESSED', 'REJECTED'].includes(result.status)) {
          const nonRetryable = [
            'CONSENT_REQUIRED', 'RECIPIENT_SUPPRESSED', 'WHATSAPP_WINDOW_CLOSED',
            'WHATSAPP_TEMPLATE_NOT_APPROVED', 'EMAIL_CONTENT_REQUIRED',
          ].includes(result.errorCode ?? '');
          throw new NodeFailure(
            result.errorCode ?? 'MESSAGE_FAILED',
            `Notification ${result.status}`,
            !nonRetryable,
          );
        }
        return { output: { notificationId: result.notificationId, status: result.status } };
      }
      case 'task': {
        const userId = prepared.tenant.userId;
        const dueAt = config.dueHours !== undefined
          ? new Date(Date.now() + config.dueHours * 60 * 60_000)
          : null;
        const task = await withTenantTransaction(this.prisma, this.identity(prepared.tenant), (tx) =>
          tx.task.create({
            data: {
              id: randomUUID(),
              organizationId,
              title: config.title ?? 'Automation task',
              description: config.description ?? null,
              dueAt,
              status: 'PENDING',
              createdBy: userId,
              relatedType: 'AUTOMATION',
              relatedId: prepared.executionId,
            },
          }),
        );
        return { output: { taskId: task.id } };
      }
      case 'payment_link': {
        const memberId = this.resolveMemberId(config, context);
        if (!memberId) throw new NodeFailure('MEMBER_REQUIRED', 'Member could not be resolved', false);
        const member = await withTenantTransaction(this.prisma, this.identity(prepared.tenant), (tx) =>
          tx.member.findFirst({
            where: { id: memberId, organizationId },
            select: { id: true },
          }),
        );
        if (!member) throw new NodeFailure('MEMBER_NOT_FOUND', 'Member not found in this organization', false);
        const token = randomBytes(32).toString('base64url');
        const tokenHash = createHash('sha256').update(token).digest('hex');
        await withTenantTransaction(this.prisma, this.identity(prepared.tenant), (tx) =>
          tx.automationPaymentLink.create({
            data: {
              id: randomUUID(), organizationId,
              executionId: prepared.executionId, nodeId: node.id,
              memberId, tokenHash,
              amountPaise: config.amountPaise ?? 0,
              description: config.descriptionText ?? config.description ?? null,
              expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
            },
          }),
        );
        return {
          output: {
            paymentLinkId: tokenHash,
            url: `${process.env.WEB_BASE_URL ?? 'http://localhost:3000'}/pay/${token}`,
          },
        };
      }
      case 'member_update': {
        const memberId = this.resolveMemberId(config, context);
        if (!memberId) throw new NodeFailure('MEMBER_REQUIRED', 'Member could not be resolved', false);
        const updates = this.memberUpdates(config.updates ?? {});
        await withTenantTransaction(this.prisma, this.identity(prepared.tenant), (tx) =>
          tx.member.updateMany({
            where: { id: memberId, organizationId },
            data: updates,
          }),
        );
        return { output: { memberId, updated: Object.keys(updates) } };
      }
      case 'webhook': {
        const secret = await this.webhookSecret(organizationId, config.secretRef ?? '');
        const body = JSON.stringify({
          executionId: prepared.executionId,
          nodeId: node.id,
          organizationId,
          context,
        });
        const signature = createHmac('sha256', secret).update(body).digest('hex');
        const response = await fetch(config.url ?? '', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-gym-saas-signature': `sha256=${signature}`,
            'x-gym-saas-execution': prepared.executionId,
            'x-gym-saas-node': node.id,
          },
          body,
          signal: AbortSignal.timeout(10_000),
        });
        if (!response.ok) {
          throw new NodeFailure('WEBHOOK_FAILED', `Webhook returned ${response.status}`);
        }
        return { output: { status: response.status } };
      }
      default:
        throw new NodeFailure('UNKNOWN_NODE_TYPE', `Unknown node type: ${node.type}`, false);
    }
  }

  private async schedule(
    organizationId: string,
    executionId: string,
    nodeId: string,
    delayMs: number,
    attempt: number,
  ): Promise<void> {
    await this.queue.scheduleExecution({
      organizationId,
      executionId,
      nodeId,
      attempt,
      delayMs,
      jobId: automationJobId(organizationId, executionId, nodeId, attempt),
      queueName: QUEUE_NAMES.automation,
    });
  }

  private async isLooping(
    tx: TenantPrismaClient,
    organizationId: string,
    workflowId: string,
    entityId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count
      FROM "automation_executions"
      WHERE "organizationId" = ${organizationId}::uuid
        AND "workflowId" = ${workflowId}::uuid
        AND "createdAt" >= now() - (${AUTOMATION_LOOP_WINDOW_MS} || ' milliseconds')::interval
        AND "contextJson"->'entity'->>'id' = ${entityId}
    `;
    return (rows[0]?.count ?? 0) >= AUTOMATION_LOOP_THRESHOLD;
  }

  private async writeLog(
    tx: TenantPrismaClient,
    organizationId: string,
    executionId: string | null,
    stepId: string | null,
    level: 'INFO' | 'WARN' | 'ERROR',
    message: string,
    details: JsonRecord,
  ): Promise<void> {
    if (!executionId) return;
    await tx.automationExecutionLog.create({
      data: {
        id: randomUUID(), organizationId, executionId, stepId, level,
        message: message.slice(0, 500),
        detailsJson: details as Prisma.InputJsonValue,
      },
    });
  }

  private async workflowCreator(organizationId: string, versionId: string): Promise<string> {
    const version = await this.platform.automationWorkflowVersion.findFirst({
      where: { id: versionId, organizationId },
      select: { createdBy: true },
    });
    return version?.createdBy ?? randomUUID();
  }

  private async entityExistsInTx(
    tx: TenantPrismaClient,
    organizationId: string,
    type: string,
    id: string,
  ): Promise<boolean> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return false;
    }
    const where = { id, organizationId };
    switch (type) {
      case 'member':
        return (await tx.member.findFirst({ where, select: { id: true } })) !== null;
      case 'enquiry':
        return (await tx.enquiry.findFirst({ where, select: { id: true } })) !== null;
      case 'invoice':
        return (await tx.invoice.findFirst({ where, select: { id: true } })) !== null;
      case 'payment':
        return (await tx.payment.findFirst({ where, select: { id: true } })) !== null;
      case 'membership':
        return (await tx.memberMembership.findFirst({ where, select: { id: true } })) !== null;
      default:
        // Custom event types carry an opaque id and are scoped by the org context.
        return true;
    }
  }

  private async webhookSecret(organizationId: string, nodeId: string): Promise<string> {
    const row = await this.platform.automationWebhookCredential.findFirst({
      where: { organizationId, nodeId },
    });
    if (!row) throw new NodeFailure('WEBHOOK_SECRET_MISSING', 'Webhook secret is not configured', false);
    return this.crypto.open({
      ciphertext: row.ciphertext,
      encryptedDek: row.encryptedDek,
      nonce: row.nonce,
      authTag: row.authTag,
      keyVersion: row.keyVersion,
    });
  }

  private resolveRecipient(
    config: AutomationGraphNode['config'],
    context: JsonRecord,
    channel: 'EMAIL' | 'WHATSAPP',
  ): string | null {
    const value = config.recipientField
      ? this.readPath(context, config.recipientField)
      : config.recipient;
    if (typeof value !== 'string' || value.trim() === '') return null;
    return channel === 'EMAIL' ? value.trim().toLowerCase() : value.trim();
  }

  private resolveMemberId(config: AutomationGraphNode['config'], context: JsonRecord): string | null {
    if (config.memberId) return config.memberId;
    const path = config.memberField ?? 'entity.id';
    const value = this.readPath(context, path);
    return typeof value === 'string' && value.length > 0 ? value : null;
  }

  private memberUpdates(updates: Record<string, unknown>): Prisma.MemberUpdateManyMutationInput {
    const output: Prisma.MemberUpdateManyMutationInput = {};
    if (typeof updates.name === 'string') output.name = updates.name;
    if (typeof updates.email === 'string') output.email = updates.email;
    if (typeof updates.phone === 'string') output.phone = updates.phone;
    if (typeof updates.status === 'string' && Object.values(MemberStatus).includes(updates.status as MemberStatus)) {
      output.status = updates.status as MemberStatus;
    }
    return output;
  }

  private readPath(source: unknown, path: string): unknown {
    let current: unknown = source;
    for (const segment of path.split('.')) {
      if (current === null || current === undefined || typeof current !== 'object') return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
    return current;
  }

  private async withNodeTimeout<T>(fn: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new NodeFailure('NODE_TIMEOUT', 'Node exceeded 30 second timeout')),
            AUTOMATION_NODE_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private systemTenant(organizationId: string, userId: string): TenantContext {
    return {
      requestId: randomUUID(),
      userId,
      organizationId,
      organizationSlug: '',
      allowedOutletIds: 'ALL',
      roleKeys: [],
      permissions: new Set(),
      subscription: { status: 'ACTIVE', entitlements: [] },
      isPlatformAdmin: false,
      timezone: 'Asia/Kolkata',
      currency: 'INR',
    };
  }

  private identity(tenant: TenantContext): { organizationId: string; userId: string } {
    return { organizationId: tenant.organizationId, userId: tenant.userId };
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}

function currentContext(contextJson: JsonRecord): JsonRecord {
  return {
    ...contextJson,
    event: (contextJson.event as JsonRecord | undefined) ?? {},
    entity: (contextJson.entity as JsonRecord | undefined) ?? {},
    payload: (contextJson.payload as JsonRecord | undefined) ?? {},
  };
}
