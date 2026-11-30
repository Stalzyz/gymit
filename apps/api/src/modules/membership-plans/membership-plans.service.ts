import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import type {
  CreateMembershipPlanDto,
  CreatePlanVersionDto,
  UpdateMembershipPlanDto,
} from './membership-plans.dto';

interface VersionRow {
  id: string;
  planId: string;
  version: number;
  price: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  effectiveFrom: Date;
  createdAt: Date;
}

interface PlanRow {
  id: string;
  organizationId: string;
  name: string;
  category: string;
  durationMonths: number;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  versions?: VersionRow[];
}

const planNotFound = (): NotFoundException =>
  new NotFoundException({ code: 'PLAN_NOT_FOUND', message: 'Membership plan not found' });

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** Highest effective version wins; a plan with only future versions falls back to the highest number. */
function selectCurrentVersion(versions: VersionRow[], now: Date): VersionRow | null {
  const effective = versions
    .filter((version) => version.effectiveFrom.getTime() <= now.getTime())
    .sort((a, b) => b.version - a.version || b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
  if (effective[0]) return effective[0];
  return [...versions].sort((a, b) => b.version - a.version)[0] ?? null;
}

@Injectable()
export class MembershipPlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(context: TenantContext): Promise<unknown[]> {
    const plans = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.membershipPlan.findMany({
        where: { organizationId: context.organizationId },
        include: { versions: { orderBy: [{ version: 'desc' }] } },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return plans.map((plan) => this.mapPlan(plan));
  }

  async catalogue(context: TenantContext): Promise<unknown[]> {
    const plans = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.membershipPlan.findMany({
        where: { organizationId: context.organizationId, status: 'ACTIVE' },
        include: { versions: { orderBy: [{ version: 'desc' }] } },
        orderBy: { name: 'asc' },
      }),
    );
    return plans.map((plan) => this.mapPlan(plan));
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    return this.mapPlan(await this.findPlan(context, id));
  }

  async create(context: TenantContext, dto: CreateMembershipPlanDto): Promise<unknown> {
    const created = await withTenantTransaction(this.prisma, context, async (tx) => {
      try {
        const plan = await tx.membershipPlan.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            name: dto.name,
            category: dto.category as Prisma.MembershipPlanCreateInput['category'],
            durationMonths: dto.durationMonths,
            status: 'ACTIVE',
          },
        });
        const version = await tx.membershipPlanVersion.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            planId: plan.id,
            version: 1,
            price: new Prisma.Decimal(dto.initialPrice),
            taxRate: new Prisma.Decimal(dto.taxRate ?? 0),
          },
        });
        return { plan, version };
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'PLAN_NAME_EXISTS',
            message: 'A plan with this name already exists in this organization',
          });
        }
        throw error;
      }
    });

    await this.writeAudit(context, 'membership_plan.created', created.plan.id);
    return this.mapPlan({ ...created.plan, versions: [created.version] });
  }

  async update(
    context: TenantContext,
    id: string,
    dto: UpdateMembershipPlanDto,
  ): Promise<unknown> {
    const data: Prisma.MembershipPlanUncheckedUpdateInput = {
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.category !== undefined
        ? { category: dto.category as Prisma.MembershipPlanCreateInput['category'] }
        : {}),
      ...(dto.durationMonths !== undefined ? { durationMonths: dto.durationMonths } : {}),
      ...(dto.status !== undefined
        ? { status: dto.status as Prisma.MembershipPlanCreateInput['status'] }
        : {}),
    };

    const plan = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.membershipPlan.findFirst({
        where: { id, organizationId: context.organizationId },
        select: { id: true },
      });
      if (!existing) throw planNotFound();
      try {
        return await tx.membershipPlan.update({
          where: { id_organizationId: { id, organizationId: context.organizationId } },
          data,
          include: { versions: { orderBy: [{ version: 'desc' }] } },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'PLAN_NAME_EXISTS',
            message: 'A plan with this name already exists in this organization',
          });
        }
        throw error;
      }
    });

    await this.writeAudit(context, 'membership_plan.updated', id);
    return this.mapPlan(plan);
  }

  async createVersion(
    context: TenantContext,
    id: string,
    dto: CreatePlanVersionDto,
  ): Promise<unknown> {
    const version = await withTenantTransaction(this.prisma, context, async (tx) => {
      const plan = await tx.membershipPlan.findFirst({
        where: { id, organizationId: context.organizationId },
        select: { id: true },
      });
      if (!plan) throw planNotFound();
      const latest = await tx.membershipPlanVersion.findFirst({
        where: { organizationId: context.organizationId, planId: id },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      try {
        return await tx.membershipPlanVersion.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            planId: id,
            version: (latest?.version ?? 0) + 1,
            price: new Prisma.Decimal(dto.price),
            taxRate: new Prisma.Decimal(dto.taxRate ?? 0),
            ...(dto.effectiveFrom !== undefined
              ? { effectiveFrom: new Date(dto.effectiveFrom) }
              : {}),
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'PLAN_VERSION_EXISTS',
            message: 'This plan version already exists',
          });
        }
        throw error;
      }
    });

    await this.writeAudit(context, 'membership_plan.version_created', id);
    return this.mapVersion(version);
  }

  async listVersions(context: TenantContext, id: string): Promise<unknown[]> {
    const plan = await this.findPlan(context, id);
    return (plan.versions ?? []).map((version) => this.mapVersion(version));
  }

  private async findPlan(context: TenantContext, id: string): Promise<PlanRow> {
    const plan = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.membershipPlan.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { versions: { orderBy: [{ version: 'desc' }] } },
      }),
    );
    if (!plan) throw planNotFound();
    return plan;
  }

  private mapPlan(plan: PlanRow): Record<string, unknown> {
    const current = selectCurrentVersion(plan.versions ?? [], new Date());
    return {
      id: plan.id,
      organizationId: plan.organizationId,
      name: plan.name,
      category: plan.category,
      durationMonths: plan.durationMonths,
      status: plan.status,
      currentVersion: current ? this.mapVersion(current) : null,
      createdAt: plan.createdAt.toISOString(),
      updatedAt: plan.updatedAt.toISOString(),
    };
  }

  private mapVersion(version: VersionRow): Record<string, unknown> {
    return {
      id: version.id,
      planId: version.planId,
      version: version.version,
      price: version.price.toString(),
      taxRate: version.taxRate.toString(),
      effectiveFrom: version.effectiveFrom.toISOString(),
      createdAt: version.createdAt.toISOString(),
    };
  }

  private async writeAudit(context: TenantContext, action: string, targetId: string): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType: 'membership_plan',
      targetId,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
