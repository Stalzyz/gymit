import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EnquiryStatus,
  FollowUpStatus,
  LeadActivityType,
  Prisma,
  TaskStatus,
  TrialBookingStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import type {
  AssignLeadDto,
  CompleteFollowUpDto,
  ConvertEnquiryDto,
  CreateEnquiryDto,
  CreateFollowUpDto,
  CreateLeadActivityDto,
  CreateLeadSourceDto,
  CreateTaskDto,
  CreateTrialDto,
  ListEnquiriesQueryDto,
  ListTasksQueryDto,
  ListTrialsQueryDto,
  UpdateEnquiryDto,
  UpdateTaskDto,
  UpdateTrialDto,
} from './crm.dto';

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });

const enquiryNotFound = (): NotFoundException =>
  notFound('ENQUIRY_NOT_FOUND', 'Enquiry not found');

const startOfUtcDay = (value: Date): Date =>
  new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));

const addMonths = (date: Date, months: number): Date => {
  const source = startOfUtcDay(date);
  const target = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      Math.min(source.getUTCDate(), lastDay),
    ),
  );
};

const isoOrNull = (value: Date | null | undefined): string | null =>
  value ? value.toISOString() : null;

interface EnquiryRow {
  id: string;
  outletId: string | null;
  sourceId: string | null;
  name: string;
  phone: string;
  email: string | null;
  interestedIn: string | null;
  status: string;
  score: number;
  convertedMemberId: string | null;
  convertedAt: Date | null;
  createdAt: Date;
  assignments?: Array<{ userId: string }>;
}

interface ActivityRow {
  id: string;
  enquiryId: string;
  activityType: string;
  description: string;
  actorId: string;
  occurredAt: Date;
}

interface FollowUpRow {
  id: string;
  enquiryId: string;
  assignedTo: string | null;
  dueAt: Date;
  status: string;
  note: string | null;
  completedAt: Date | null;
}

interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  assignedTo: string | null;
  dueAt: Date | null;
  status: string;
  relatedType: string | null;
  relatedId: string | null;
  createdAt: Date;
}

interface TrialRow {
  id: string;
  enquiryId: string | null;
  memberId: string | null;
  outletId: string;
  scheduledAt: Date;
  status: string;
  trainerId: string | null;
  notes: string | null;
}

const mapEnquiry = (enquiry: EnquiryRow): Record<string, unknown> => ({
  id: enquiry.id,
  outletId: enquiry.outletId,
  sourceId: enquiry.sourceId,
  name: enquiry.name,
  phone: enquiry.phone,
  email: enquiry.email,
  interestedIn: enquiry.interestedIn,
  status: enquiry.status,
  score: enquiry.score,
  convertedMemberId: enquiry.convertedMemberId,
  convertedAt: isoOrNull(enquiry.convertedAt),
  activeAssigneeId: enquiry.assignments?.[0]?.userId ?? null,
  createdAt: enquiry.createdAt.toISOString(),
});

const mapActivity = (activity: ActivityRow): Record<string, unknown> => ({
  id: activity.id,
  enquiryId: activity.enquiryId,
  activityType: activity.activityType,
  description: activity.description,
  actorId: activity.actorId,
  occurredAt: activity.occurredAt.toISOString(),
});

const mapFollowUp = (followUp: FollowUpRow): Record<string, unknown> => ({
  id: followUp.id,
  enquiryId: followUp.enquiryId,
  assignedTo: followUp.assignedTo,
  dueAt: followUp.dueAt.toISOString(),
  status: followUp.status,
  note: followUp.note,
  completedAt: isoOrNull(followUp.completedAt),
});

const mapTask = (task: TaskRow): Record<string, unknown> => ({
  id: task.id,
  title: task.title,
  description: task.description,
  assignedTo: task.assignedTo,
  dueAt: isoOrNull(task.dueAt),
  status: task.status,
  relatedType: task.relatedType,
  relatedId: task.relatedId,
  createdAt: task.createdAt.toISOString(),
});

const mapTrial = (trial: TrialRow): Record<string, unknown> => ({
  id: trial.id,
  enquiryId: trial.enquiryId,
  memberId: trial.memberId,
  outletId: trial.outletId,
  scheduledAt: trial.scheduledAt.toISOString(),
  status: trial.status,
  trainerId: trial.trainerId,
  notes: trial.notes,
});

@Injectable()
export class CrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
    private readonly events: OutboxPublisherService,
  ) {}

  async listSources(context: TenantContext): Promise<unknown[]> {
    const sources = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.leadSource.findMany({
        where: { organizationId: context.organizationId },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, createdAt: true },
      }),
    );
    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      createdAt: source.createdAt.toISOString(),
    }));
  }

  async createSource(context: TenantContext, dto: CreateLeadSourceDto): Promise<unknown> {
    const source = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.leadSource.findFirst({
        where: { organizationId: context.organizationId, name: dto.name },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'LEAD_SOURCE_EXISTS',
          message: 'Lead source already exists in this organization',
        });
      }
      return tx.leadSource.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          name: dto.name,
        },
        select: { id: true, name: true, createdAt: true },
      });
    });
    await this.writeAudit(context, 'lead_source.created', source.id, 'lead_source');
    return { id: source.id, name: source.name, createdAt: source.createdAt.toISOString() };
  }

  async listEnquiries(
    context: TenantContext,
    query: ListEnquiriesQueryDto,
  ): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (query.sourceId !== undefined) {
        await this.assertSourceExists(tx, context, query.sourceId);
      }
      const where: Prisma.EnquiryWhereInput = {
        organizationId: context.organizationId,
        ...this.enquiryOutletFilter(context),
        ...(query.status !== undefined
          ? { status: query.status as EnquiryStatus }
          : {}),
        ...(query.sourceId !== undefined ? { sourceId: query.sourceId } : {}),
      };
      const [items, total] = await Promise.all([
        tx.enquiry.findMany({
          where,
          include: {
            assignments: {
              where: { active: true },
              select: { userId: true },
              take: 1,
            },
          },
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        tx.enquiry.count({ where }),
      ]);
      return { items, total };
    });
    return {
      data: result.items.map(mapEnquiry),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  async createEnquiry(context: TenantContext, dto: CreateEnquiryDto): Promise<unknown> {
    const requestedOutletId = dto.outletId ?? context.outletId;
    if (requestedOutletId !== undefined) this.tenants.assertOutletAccess(context, requestedOutletId);

    const enquiry = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (requestedOutletId !== undefined) await this.assertOutlet(tx, context, requestedOutletId);
      if (dto.sourceId !== undefined) await this.assertSourceExists(tx, context, dto.sourceId);
      if (dto.assignTo !== undefined) await this.assertUser(tx, context, dto.assignTo);

      const created = await tx.enquiry.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          ...(requestedOutletId !== undefined ? { outletId: requestedOutletId } : {}),
          ...(dto.sourceId !== undefined ? { sourceId: dto.sourceId } : {}),
          name: dto.name,
          phone: dto.phone,
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.interestedIn !== undefined ? { interestedIn: dto.interestedIn } : {}),
          ...(dto.score !== undefined ? { score: dto.score } : {}),
          createdBy: context.userId,
        },
        include: { assignments: { where: { active: true }, select: { userId: true } } },
      });

      if (dto.assignTo !== undefined) {
        await tx.leadAssignment.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            enquiryId: created.id,
            userId: dto.assignTo,
            active: true,
          },
        });
        await tx.leadActivity.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            enquiryId: created.id,
            activityType: LeadActivityType.ASSIGNMENT,
            description: `Assigned to user ${dto.assignTo} on creation`,
            actorId: context.userId,
          },
        });
        created.assignments.push({ userId: dto.assignTo });
      }

      await this.writeDomainEvent(tx, context, created, 'enquiry.created', {
        enquiryId: created.id,
        status: created.status,
        name: created.name,
        sourceId: created.sourceId,
      });
      return created;
    });
    await this.writeAudit(context, 'enquiry.created', enquiry.id);
    return mapEnquiry(enquiry);
  }

  async getEnquiry(context: TenantContext, id: string): Promise<unknown> {
    return mapEnquiry(await this.findEnquiry(context, id));
  }

  async updateEnquiry(
    context: TenantContext,
    id: string,
    dto: UpdateEnquiryDto,
  ): Promise<unknown> {
    const existing = await this.findEnquiry(context, id);
    const enquiry = await withTenantTransaction(this.prisma, context, async (tx) => {
      const updated = await tx.enquiry.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.interestedIn !== undefined ? { interestedIn: dto.interestedIn } : {}),
          ...(dto.status !== undefined ? { status: dto.status as EnquiryStatus } : {}),
          ...(dto.score !== undefined ? { score: dto.score } : {}),
        },
        include: { assignments: { where: { active: true }, select: { userId: true }, take: 1 } },
      });
      if (dto.status !== undefined && dto.status !== existing.status) {
        await tx.leadActivity.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            enquiryId: id,
            activityType: LeadActivityType.STATUS_CHANGE,
            description: `Status changed from ${existing.status} to ${dto.status}`,
            actorId: context.userId,
          },
        });
      }
      return updated;
    });
    await this.writeAudit(context, 'enquiry.updated', id);
    return mapEnquiry(enquiry);
  }

  async assign(context: TenantContext, id: string, dto: AssignLeadDto): Promise<unknown> {
    await this.findEnquiry(context, id);
    const enquiry = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.assertUser(tx, context, dto.userId);
      await tx.leadAssignment.updateMany({
        where: { organizationId: context.organizationId, enquiryId: id, active: true },
        data: { active: false },
      });
      await tx.leadAssignment.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          enquiryId: id,
          userId: dto.userId,
          active: true,
        },
      });
      await tx.leadActivity.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          enquiryId: id,
          activityType: LeadActivityType.ASSIGNMENT,
          description: `Assigned to user ${dto.userId}${dto.note ? `: ${dto.note}` : ''}`,
          actorId: context.userId,
        },
      });
      return tx.enquiry.findUniqueOrThrow({
        where: { id },
        include: { assignments: { where: { active: true }, select: { userId: true }, take: 1 } },
      });
    });
    await this.writeAudit(context, 'enquiry.assigned', id);
    return mapEnquiry(enquiry);
  }

  async listActivities(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findEnquiry(context, id);
    const activities = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.leadActivity.findMany({
        where: { organizationId: context.organizationId, enquiryId: id },
        orderBy: { occurredAt: 'desc' },
      }),
    );
    return activities.map(mapActivity);
  }

  async createActivity(
    context: TenantContext,
    id: string,
    dto: CreateLeadActivityDto,
  ): Promise<unknown> {
    await this.findEnquiry(context, id);
    const activity = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.leadActivity.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          enquiryId: id,
          activityType: dto.activityType as LeadActivityType,
          description: dto.description,
          actorId: context.userId,
        },
      }),
    );
    await this.writeAudit(context, 'enquiry.activity_added', id);
    return mapActivity(activity);
  }

  async listFollowUps(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findEnquiry(context, id);
    const followUps = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.followUp.findMany({
        where: { organizationId: context.organizationId, enquiryId: id },
        orderBy: { dueAt: 'asc' },
      }),
    );
    return followUps.map(mapFollowUp);
  }

  async createFollowUp(
    context: TenantContext,
    id: string,
    dto: CreateFollowUpDto,
  ): Promise<unknown> {
    await this.findEnquiry(context, id);
    const followUp = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.assignedTo !== undefined) await this.assertUser(tx, context, dto.assignedTo);
      return tx.followUp.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          enquiryId: id,
          ...(dto.assignedTo !== undefined ? { assignedTo: dto.assignedTo } : {}),
          dueAt: new Date(dto.dueAt),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
          createdBy: context.userId,
        },
      });
    });
    await this.writeAudit(context, 'follow_up.created', id);
    return mapFollowUp(followUp);
  }

  async completeFollowUp(
    context: TenantContext,
    id: string,
    followUpId: string,
    dto: CompleteFollowUpDto,
  ): Promise<unknown> {
    await this.findEnquiry(context, id);
    const followUp = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.followUp.findFirst({
        where: { id: followUpId, organizationId: context.organizationId, enquiryId: id },
        select: { id: true },
      });
      if (!existing) throw notFound('FOLLOW_UP_NOT_FOUND', 'Follow-up not found');
      const status = dto.status as FollowUpStatus;
      return tx.followUp.update({
        where: { id: followUpId },
        data: {
          status,
          ...(status === FollowUpStatus.COMPLETED ? { completedAt: new Date() } : {}),
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      });
    });
    await this.writeAudit(context, 'follow_up.completed', followUp.id);
    return mapFollowUp(followUp);
  }

  async convert(
    context: TenantContext,
    id: string,
    dto: ConvertEnquiryDto,
  ): Promise<{ enquiry: Record<string, unknown>; memberId: string; membershipId?: string }> {
    await this.findEnquiry(context, id);
    if (dto.outletId !== undefined) this.tenants.assertOutletAccess(context, dto.outletId);

    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const enquiry = await tx.enquiry.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!enquiry) throw enquiryNotFound();
      this.assertScopedOutlet(context, enquiry.outletId, 'ENQUIRY_NOT_FOUND', 'Enquiry not found');
      if (enquiry.convertedMemberId || enquiry.status === EnquiryStatus.CONVERTED) {
        throw new ConflictException({
          code: 'ENQUIRY_ALREADY_CONVERTED',
          message: 'Enquiry has already been converted',
        });
      }

      const duplicateCode = await tx.member.findFirst({
        where: { organizationId: context.organizationId, memberCode: dto.memberCode },
        select: { id: true },
      });
      if (duplicateCode) {
        throw new ConflictException({
          code: 'MEMBER_CODE_EXISTS',
          message: 'Member code is already used in this organization',
        });
      }

      const outletId = dto.outletId ?? enquiry.outletId ?? context.outletId;
      if (outletId !== undefined) await this.assertOutlet(tx, context, outletId);

      const member = await tx.member.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberCode: dto.memberCode,
          name: enquiry.name,
          phone: enquiry.phone,
          ...(enquiry.email !== null ? { email: enquiry.email } : {}),
          ...(outletId !== undefined ? { outletId } : {}),
        },
      });

      let membershipId: string | undefined;
      if (dto.planVersionId !== undefined) {
        const version = await tx.membershipPlanVersion.findFirst({
          where: { id: dto.planVersionId, organizationId: context.organizationId },
          select: {
            id: true,
            planId: true,
            plan: { select: { durationMonths: true } },
          },
        });
        if (!version) throw notFound('PLAN_VERSION_NOT_FOUND', 'Plan version not found');
        const startDate = startOfUtcDay(new Date(dto.startDate ?? new Date().toISOString()));
        const membership = await tx.memberMembership.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            memberId: member.id,
            planId: version.planId,
            planVersionId: version.id,
            startDate,
            expiryDate: addMonths(startDate, version.plan.durationMonths),
            status: 'PENDING_PAYMENT',
            paidAmount: new Prisma.Decimal(dto.paidAmount ?? 0),
          },
        });
        membershipId = membership.id;
      }

      const convertedAt = new Date();
      const updated = await tx.enquiry.update({
        where: { id },
        data: {
          status: EnquiryStatus.CONVERTED,
          convertedMemberId: member.id,
          convertedAt,
        },
        include: { assignments: { where: { active: true }, select: { userId: true }, take: 1 } },
      });
      await tx.leadActivity.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          enquiryId: id,
          activityType: LeadActivityType.STATUS_CHANGE,
          description: `Status changed from ${enquiry.status} to CONVERTED`,
          actorId: context.userId,
        },
      });

      const payload: Record<string, unknown> = {
        enquiryId: id,
        status: EnquiryStatus.CONVERTED,
        memberId: member.id,
        ...(membershipId !== undefined ? { membershipId } : {}),
      };
      await this.writeDomainEvent(tx, context, updated, 'enquiry.converted', payload);
      return {
        enquiry: mapEnquiry(updated),
        memberId: member.id,
        ...(membershipId !== undefined ? { membershipId } : {}),
      };
    });
    await this.writeAudit(context, 'enquiry.converted', id);
    return result;
  }

  async pipeline(context: TenantContext): Promise<unknown[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.enquiry.groupBy({
        by: ['status'],
        where: { organizationId: context.organizationId, ...this.enquiryOutletFilter(context) },
        _count: { _all: true },
        _sum: { score: true },
      }),
    );
    const byStatus = new Map(rows.map((row) => [row.status, row]));
    return Object.values(EnquiryStatus).map((status) => {
      const row = byStatus.get(status);
      return { status, count: row?._count._all ?? 0, value: row?._sum.score ?? 0 };
    });
  }

  async listTasks(context: TenantContext, query: ListTasksQueryDto): Promise<unknown[]> {
    const tasks = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.task.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.status !== undefined ? { status: query.status as TaskStatus } : {}),
          ...(query.assignedTo !== undefined ? { assignedTo: query.assignedTo } : {}),
        },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      }),
    );
    return tasks.map(mapTask);
  }

  async createTask(context: TenantContext, dto: CreateTaskDto): Promise<unknown> {
    const task = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.assignedTo !== undefined) await this.assertUser(tx, context, dto.assignedTo);
      return tx.task.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          title: dto.title,
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.assignedTo !== undefined ? { assignedTo: dto.assignedTo } : {}),
          ...(dto.dueAt !== undefined ? { dueAt: new Date(dto.dueAt) } : {}),
          ...(dto.relatedType !== undefined ? { relatedType: dto.relatedType } : {}),
          ...(dto.relatedId !== undefined ? { relatedId: dto.relatedId } : {}),
          createdBy: context.userId,
        },
      });
    });
    await this.writeAudit(context, 'crm_task.created', task.id, 'task');
    return mapTask(task);
  }

  async updateTask(
    context: TenantContext,
    id: string,
    dto: UpdateTaskDto,
  ): Promise<unknown> {
    await this.findTask(context, id);
    const task = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.assignedTo !== undefined) await this.assertUser(tx, context, dto.assignedTo);
      return tx.task.update({
        where: { id },
        data: {
          ...(dto.title !== undefined ? { title: dto.title } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.assignedTo !== undefined ? { assignedTo: dto.assignedTo } : {}),
          ...(dto.dueAt !== undefined ? { dueAt: new Date(dto.dueAt) } : {}),
          ...(dto.status !== undefined ? { status: dto.status as TaskStatus } : {}),
        },
      });
    });
    await this.writeAudit(context, 'crm_task.updated', id, 'task');
    return mapTask(task);
  }

  async listTrials(context: TenantContext, query: ListTrialsQueryDto): Promise<unknown[]> {
    const trials = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.trialBooking.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.from !== undefined || query.to !== undefined
            ? {
                scheduledAt: {
                  ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                  ...(query.to !== undefined ? { lte: new Date(query.to) } : {}),
                },
              }
            : {}),
        },
        orderBy: { scheduledAt: 'asc' },
      }),
    );
    return trials.map(mapTrial);
  }

  async createTrial(context: TenantContext, dto: CreateTrialDto): Promise<unknown> {
    if ((dto.enquiryId === undefined) === (dto.memberId === undefined)) {
      throw new BadRequestException({
        code: 'INVALID_TRIAL_SUBJECT',
        message: 'Provide exactly one of enquiryId or memberId',
      });
    }
    this.tenants.assertOutletAccess(context, dto.outletId);
    const trial = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.assertOutlet(tx, context, dto.outletId);
      if (dto.enquiryId !== undefined) {
        const enquiry = await tx.enquiry.findFirst({
          where: { id: dto.enquiryId, organizationId: context.organizationId },
          select: { outletId: true },
        });
        if (!enquiry) throw enquiryNotFound();
        this.assertScopedOutlet(context, enquiry.outletId, 'ENQUIRY_NOT_FOUND', 'Enquiry not found');
      }
      if (dto.memberId !== undefined) {
        const member = await tx.member.findFirst({
          where: { id: dto.memberId, organizationId: context.organizationId, deletedAt: null },
          select: { id: true },
        });
        if (!member) throw notFound('MEMBER_NOT_FOUND', 'Member not found');
      }
      if (dto.trainerId !== undefined) await this.assertUser(tx, context, dto.trainerId);
      return tx.trialBooking.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          ...(dto.enquiryId !== undefined ? { enquiryId: dto.enquiryId } : {}),
          ...(dto.memberId !== undefined ? { memberId: dto.memberId } : {}),
          outletId: dto.outletId,
          scheduledAt: new Date(dto.scheduledAt),
          ...(dto.trainerId !== undefined ? { trainerId: dto.trainerId } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          createdBy: context.userId,
        },
      });
    });
    await this.writeAudit(context, 'trial.created', trial.id, 'trial');
    return mapTrial(trial);
  }

  async updateTrial(
    context: TenantContext,
    id: string,
    dto: UpdateTrialDto,
  ): Promise<unknown> {
    await this.findTrial(context, id);
    const trial = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.trialBooking.update({
        where: { id },
        data: {
          ...(dto.status !== undefined ? { status: dto.status as TrialBookingStatus } : {}),
          ...(dto.scheduledAt !== undefined ? { scheduledAt: new Date(dto.scheduledAt) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
      }),
    );
    await this.writeAudit(context, 'trial.updated', id, 'trial');
    return mapTrial(trial);
  }

  private enquiryOutletFilter(context: TenantContext): Prisma.EnquiryWhereInput {
    return context.allowedOutletIds === 'ALL'
      ? {}
      : { outletId: { in: context.allowedOutletIds } };
  }

  private assertScopedOutlet(
    context: TenantContext,
    outletId: string | null | undefined,
    code: string,
    message: string,
  ): void {
    if (context.allowedOutletIds === 'ALL') return;
    if (context.outletId !== undefined && context.outletId === outletId) return;
    if (!outletId || !context.allowedOutletIds.includes(outletId)) throw notFound(code, message);
  }

  private async assertOutlet(
    tx: TenantPrismaClient,
    context: TenantContext,
    outletId: string,
  ): Promise<void> {
    const outlet = await tx.outlet.findFirst({
      where: { id: outletId, organizationId: context.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!outlet) throw notFound('OUTLET_NOT_FOUND', 'Outlet not found');
  }

  private async assertSourceExists(
    tx: TenantPrismaClient,
    context: TenantContext,
    sourceId: string,
  ): Promise<void> {
    const source = await tx.leadSource.findFirst({
      where: { id: sourceId, organizationId: context.organizationId },
      select: { id: true },
    });
    if (!source) throw notFound('LEAD_SOURCE_NOT_FOUND', 'Lead source not found');
  }

  private async assertUser(
    tx: TenantPrismaClient,
    context: TenantContext,
    userId: string,
  ): Promise<void> {
    const membership = await tx.organizationUser.findFirst({
      where: { userId, organizationId: context.organizationId },
      select: { id: true },
    });
    if (!membership) throw notFound('USER_NOT_FOUND', 'User is not a member of this organization');
  }

  private async findEnquiry(context: TenantContext, id: string) {
    const enquiry = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.enquiry.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { assignments: { where: { active: true }, select: { userId: true }, take: 1 } },
      }),
    );
    if (!enquiry) throw enquiryNotFound();
    this.assertScopedOutlet(context, enquiry.outletId, 'ENQUIRY_NOT_FOUND', 'Enquiry not found');
    return enquiry;
  }

  private async findTask(context: TenantContext, id: string) {
    const task = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.task.findFirst({ where: { id, organizationId: context.organizationId } }),
    );
    if (!task) throw notFound('TASK_NOT_FOUND', 'Task not found');
    return task;
  }

  private async findTrial(context: TenantContext, id: string) {
    const trial = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.trialBooking.findFirst({ where: { id, organizationId: context.organizationId } }),
    );
    if (!trial) throw notFound('TRIAL_NOT_FOUND', 'Trial booking not found');
    this.assertScopedOutlet(context, trial.outletId, 'TRIAL_NOT_FOUND', 'Trial booking not found');
    return trial;
  }

  private async writeDomainEvent(
    tx: TenantPrismaClient,
    context: TenantContext,
    enquiry: { id: string; outletId: string | null },
    eventType: 'enquiry.created' | 'enquiry.converted',
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.events.publish(tx, context.organizationId, {
      type: eventType,
      entityType: 'enquiry',
      entityId: enquiry.id,
      outletId: enquiry.outletId,
      payload,
      idempotencyKey:
        eventType === 'enquiry.created'
          ? `enquiry-created:${enquiry.id}`
          : `enquiry-converted:${enquiry.id}`,
    });
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType = 'enquiry',
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
