import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MemberMembershipStatus, Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import {
  DAY_MS,
  addDays,
  addMonths,
  mapMembership,
  membershipSnapshot,
  parseDateOnly,
  startOfUtcDay,
  todayUtc,
} from './membership-mapping';
import type {
  CancelMembershipDto,
  CreateMemberMembershipDto,
  ExpiringMembershipsQueryDto,
  FreezeMembershipDto,
  ListMembershipsQueryDto,
  RenewMembershipDto,
} from './memberships.dto';

const ACTIVE_STATUSES: MemberMembershipStatus[] = ['ACTIVE', 'FROZEN', 'EXPIRING'];

const membershipInclude = {
  member: { select: { id: true, memberCode: true, name: true, outletId: true } },
  plan: { select: { id: true, name: true, category: true, durationMonths: true } },
  planVersion: { select: { id: true, version: true, price: true, taxRate: true } },
} as const;

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });

const membershipNotFound = (): NotFoundException =>
  notFound('MEMBERSHIP_NOT_FOUND', 'Membership not found');

const invalidTransition = (from: string, to: string): ConflictException =>
  new ConflictException({
    code: 'INVALID_STATE_TRANSITION',
    message: `Cannot ${to} a membership in ${from} state`,
  });

const alreadyActive = (): ConflictException =>
  new ConflictException({
    code: 'MEMBERSHIP_ALREADY_ACTIVE',
    message: 'Member already has an active membership',
  });

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
  ) {}

  async list(context: TenantContext, query: ListMembershipsQueryDto): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (query.memberId !== undefined) await this.assertMember(tx, context, query.memberId);
      const where: Prisma.MemberMembershipWhereInput = {
        organizationId: context.organizationId,
        ...(query.memberId !== undefined ? { memberId: query.memberId } : {}),
        ...(query.status !== undefined
          ? { status: query.status as MemberMembershipStatus }
          : {}),
        ...this.outletFilter(context),
      };
      const [items, total] = await Promise.all([
        tx.memberMembership.findMany({
          where,
          include: membershipInclude,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        tx.memberMembership.count({ where }),
      ]);
      return { items, total };
    });
    return {
      data: result.items.map((item) => mapMembership(item)),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  async listExpiring(
    context: TenantContext,
    query: ExpiringMembershipsQueryDto,
  ): Promise<unknown[]> {
    const days = query.days ?? 7;
    const items = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberMembership.findMany({
        where: {
          organizationId: context.organizationId,
          status: { in: ['ACTIVE', 'EXPIRING'] },
          expiryDate: { lte: addDays(todayUtc(), days) },
          ...this.outletFilter(context),
        },
        include: membershipInclude,
        orderBy: { expiryDate: 'asc' },
      }),
    );
    return items.map((item) => mapMembership(item));
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    const membership = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberMembership.findFirst({
        where: { id, organizationId: context.organizationId },
        include: {
          ...membershipInclude,
          freezes: { orderBy: { startDate: 'desc' } },
          history: { orderBy: { occurredAt: 'desc' } },
        },
      }),
    );
    if (!membership) throw membershipNotFound();
    this.assertMembershipOutlet(context, membership.member);
    return mapMembership(membership);
  }

  async listForMember(context: TenantContext, memberId: string): Promise<unknown[]> {
    const items = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.assertMember(tx, context, memberId);
      return tx.memberMembership.findMany({
        where: { organizationId: context.organizationId, memberId },
        include: membershipInclude,
        orderBy: { startDate: 'desc' },
      });
    });
    return items.map((item) => mapMembership(item));
  }

  async createForMember(
    context: TenantContext,
    memberId: string,
    dto: CreateMemberMembershipDto,
  ): Promise<unknown> {
    const startDate = parseDateOnly(dto.startDate);
    const created = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.assertMember(tx, context, memberId);
      const version = await this.assertPlanVersion(tx, context, dto.planVersionId);
      await this.assertNoActiveMembership(tx, context, memberId);
      const expiryDate = addMonths(startDate, version.plan.durationMonths);
      return this.insertMembership(
        tx,
        context,
        {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId,
          planId: version.planId,
          planVersionId: version.id,
          startDate,
          expiryDate,
          status: 'PENDING_PAYMENT',
          paidAmount: new Prisma.Decimal(dto.paidAmount ?? 0),
          autoRenew: dto.autoRenew ?? false,
          frozenDays: 0,
        },
        'membership.created',
      );
    });
    await this.writeAudit(context, 'membership.created', created.id);
    return mapMembership(created);
  }

  async activate(context: TenantContext, id: string): Promise<unknown> {
    const current = await this.findMembership(context, id);
    if (current.status !== 'PENDING_PAYMENT') {
      throw invalidTransition(current.status, 'activate');
    }
    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.assertNoActiveMembership(tx, context, current.memberId, id);
      try {
        const membership = await tx.memberMembership.update({
          where: { id },
          data: { status: 'ACTIVE' },
          include: membershipInclude,
        });
        await this.writeHistory(
          tx,
          context,
          id,
          'membership.activated',
          membershipSnapshot(current),
          membershipSnapshot(membership),
        );
        return membership;
      } catch (error) {
        if (isUniqueViolation(error)) throw alreadyActive();
        throw error;
      }
    });
    await this.writeAudit(context, 'membership.activated', id);
    return mapMembership(updated);
  }

  async renew(context: TenantContext, id: string, dto: RenewMembershipDto): Promise<unknown> {
    const current = await this.findMembership(context, id);
    if (
      current.status !== 'ACTIVE' &&
      current.status !== 'EXPIRING' &&
      current.status !== 'EXPIRED' &&
      current.status !== 'CANCELLED'
    ) {
      throw invalidTransition(current.status, 'renew');
    }

    if (current.status === 'ACTIVE' || current.status === 'EXPIRING') {
      const today = todayUtc();
      const base = today > current.expiryDate ? today : current.expiryDate;
      const expiryDate = addMonths(base, current.plan.durationMonths);
      const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
        const membership = await tx.memberMembership.update({
          where: { id },
          data: {
            status: 'ACTIVE',
            expiryDate,
            ...(dto.paidAmount !== undefined
              ? { paidAmount: new Prisma.Decimal(dto.paidAmount) }
              : {}),
            ...(dto.autoRenew !== undefined ? { autoRenew: dto.autoRenew } : {}),
          },
          include: membershipInclude,
        });
        await this.writeHistory(
          tx,
          context,
          id,
          'membership.renewed',
          membershipSnapshot(current),
          membershipSnapshot(membership),
        );
        return membership;
      });
      await this.writeAudit(context, 'membership.renewed', id);
      return mapMembership(updated);
    }

    // Terminal memberships cannot be revived: renewal starts a fresh membership today.
    const created = await withTenantTransaction(this.prisma, context, async (tx) => {
      const version = await this.assertPlanVersion(tx, context, current.planVersionId);
      await this.assertNoActiveMembership(tx, context, current.memberId);
      const startDate = todayUtc();
      return this.insertMembership(
        tx,
        context,
        {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: current.memberId,
          planId: version.planId,
          planVersionId: version.id,
          startDate,
          expiryDate: addMonths(startDate, version.plan.durationMonths),
          status: 'ACTIVE',
          paidAmount: new Prisma.Decimal(dto.paidAmount ?? 0),
          autoRenew: dto.autoRenew ?? current.autoRenew,
          frozenDays: 0,
        },
        'membership.renewed',
        { renewedFromId: current.id },
      );
    });
    await this.writeAudit(context, 'membership.renewed', created.id);
    return mapMembership(created);
  }

  async freeze(context: TenantContext, id: string, dto: FreezeMembershipDto): Promise<unknown> {
    const current = await this.findMembership(context, id);
    if (current.status !== 'ACTIVE' && current.status !== 'EXPIRING') {
      throw invalidTransition(current.status, 'freeze');
    }
    const startDate = parseDateOnly(dto.startDate);
    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      const freeze = await tx.membershipFreeze.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          membershipId: id,
          startDate,
          // Placeholder until unfreeze closes the freeze; the schema requires a date.
          endDate: startDate,
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          createdBy: context.userId,
        },
      });
      const membership = await tx.memberMembership.update({
        where: { id },
        data: { status: 'FROZEN' },
        include: membershipInclude,
      });
      await this.writeHistory(
        tx,
        context,
        id,
        'membership.frozen',
        membershipSnapshot(current),
        { ...membershipSnapshot(membership), freezeId: freeze.id, reason: dto.reason ?? null },
      );
      return membership;
    });
    await this.writeAudit(context, 'membership.frozen', id, dto.reason);
    return mapMembership(updated);
  }

  async unfreeze(context: TenantContext, id: string): Promise<unknown> {
    const current = await this.findMembership(context, id);
    if (current.status !== 'FROZEN') throw invalidTransition(current.status, 'unfreeze');

    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      const freeze = await tx.membershipFreeze.findFirst({
        where: { organizationId: context.organizationId, membershipId: id },
        orderBy: [{ createdAt: 'desc' }, { startDate: 'desc' }],
      });
      if (!freeze || freeze.endDate.getTime() > freeze.startDate.getTime()) {
        throw invalidTransition(current.status, 'unfreeze');
      }

      const now = new Date();
      const frozenDays = Math.max(
        1,
        Math.ceil((now.getTime() - startOfUtcDay(freeze.startDate).getTime()) / DAY_MS),
      );
      const expiryDate = addDays(current.expiryDate, frozenDays);
      const membership = await tx.memberMembership.update({
        where: { id },
        data: {
          status: 'ACTIVE',
          expiryDate,
          frozenDays: { increment: frozenDays },
        },
        include: membershipInclude,
      });
      await tx.membershipFreeze.update({
        where: { id: freeze.id },
        data: { endDate: todayUtc(now) },
      });
      await this.writeHistory(
        tx,
        context,
        id,
        'membership.unfrozen',
        membershipSnapshot(current),
        { ...membershipSnapshot(membership), addedDays: frozenDays, freezeId: freeze.id },
      );
      return membership;
    });
    await this.writeAudit(context, 'membership.unfrozen', id);
    return mapMembership(updated);
  }

  async cancel(context: TenantContext, id: string, dto: CancelMembershipDto): Promise<unknown> {
    const current = await this.findMembership(context, id);
    if (
      current.status !== 'PENDING_PAYMENT' &&
      current.status !== 'ACTIVE' &&
      current.status !== 'FROZEN' &&
      current.status !== 'EXPIRING'
    ) {
      throw invalidTransition(current.status, 'cancel');
    }

    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (current.status === 'FROZEN') {
        const freezes = await tx.membershipFreeze.findMany({
          where: { organizationId: context.organizationId, membershipId: id },
        });
        for (const freeze of freezes) {
          if (freeze.endDate.getTime() <= freeze.startDate.getTime()) {
            await tx.membershipFreeze.update({
              where: { id: freeze.id },
              data: { endDate: todayUtc() },
            });
          }
        }
      }
      const membership = await tx.memberMembership.update({
        where: { id },
        data: { status: 'CANCELLED' },
        include: membershipInclude,
      });
      await this.writeHistory(
        tx,
        context,
        id,
        'membership.cancelled',
        membershipSnapshot(current),
        { ...membershipSnapshot(membership), reason: dto.reason ?? null },
      );
      return membership;
    });
    await this.writeAudit(context, 'membership.cancelled', id, dto.reason);
    return mapMembership(updated);
  }

  private outletFilter(context: TenantContext): Prisma.MemberMembershipWhereInput {
    return context.allowedOutletIds === 'ALL'
      ? {}
      : { member: { outletId: { in: context.allowedOutletIds } } };
  }

  private assertMembershipOutlet(
    context: TenantContext,
    member: { outletId: string | null } | null | undefined,
  ): void {
    if (context.allowedOutletIds !== 'ALL' && !member?.outletId) throw membershipNotFound();
    this.tenants.assertOutletAccess(context, member?.outletId);
  }

  private async assertMember(
    tx: TenantPrismaClient,
    context: TenantContext,
    id: string,
  ): Promise<{ id: string; outletId: string | null }> {
    const member = await tx.member.findFirst({
      where: { id, organizationId: context.organizationId, deletedAt: null },
      select: { id: true, outletId: true },
    });
    if (!member) throw notFound('MEMBER_NOT_FOUND', 'Member not found');
    this.assertMembershipOutlet(context, member);
    return member;
  }

  private async assertPlanVersion(
    tx: TenantPrismaClient,
    context: TenantContext,
    id: string,
  ): Promise<{ id: string; planId: string; plan: { durationMonths: number } }> {
    const version = await tx.membershipPlanVersion.findFirst({
      where: { id, organizationId: context.organizationId },
      select: {
        id: true,
        planId: true,
        plan: { select: { durationMonths: true } },
      },
    });
    if (!version) throw notFound('PLAN_VERSION_NOT_FOUND', 'Plan version not found');
    return version;
  }

  private async assertNoActiveMembership(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
    exceptId?: string,
  ): Promise<void> {
    const existing = await tx.memberMembership.findFirst({
      where: {
        organizationId: context.organizationId,
        memberId,
        status: { in: ACTIVE_STATUSES },
        ...(exceptId !== undefined ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (existing) throw alreadyActive();
  }

  private async findMembership(context: TenantContext, id: string) {
    const membership = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberMembership.findFirst({
        where: { id, organizationId: context.organizationId },
        include: membershipInclude,
      }),
    );
    if (!membership) throw membershipNotFound();
    this.assertMembershipOutlet(context, membership.member);
    return membership;
  }

  private async insertMembership(
    tx: TenantPrismaClient,
    context: TenantContext,
    data: Prisma.MemberMembershipUncheckedCreateInput,
    eventType: string,
    extraNewValue: Record<string, unknown> = {},
  ) {
    try {
      const membership = await tx.memberMembership.create({ data });
      await this.writeHistory(
        tx,
        context,
        membership.id,
        eventType,
        {},
        { ...membershipSnapshot(membership), ...extraNewValue },
      );
      return membership;
    } catch (error) {
      if (isUniqueViolation(error)) throw alreadyActive();
      throw error;
    }
  }

  private async writeHistory(
    tx: TenantPrismaClient,
    context: TenantContext,
    membershipId: string,
    eventType: string,
    oldValue: Record<string, unknown>,
    newValue: Record<string, unknown>,
  ): Promise<void> {
    await tx.membershipHistory.create({
      data: {
        id: randomUUID(),
        organizationId: context.organizationId,
        membershipId,
        eventType,
        oldValue: oldValue as unknown as Prisma.InputJsonValue,
        newValue: newValue as unknown as Prisma.InputJsonValue,
        actorId: context.userId,
        occurredAt: new Date(),
      },
    });
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    reason?: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType: 'membership',
      targetId,
      ...(reason !== undefined ? { reason } : {}),
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
