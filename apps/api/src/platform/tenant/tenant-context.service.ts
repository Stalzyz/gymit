import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { PermissionKey, TenantContext } from '@gym-saas/types';
import type { Request } from 'express';
import { PrismaService } from '../database/prisma.service';
import { withAuthBootstrap, withTenantTransaction } from '../database/tenant-transaction';
import { RedisService } from '../cache/redis.service';
import type { SessionIdentity } from '../access-control/request.types';

const PERMISSION_TTL_SECONDS = 60;
const permVersionKey = (organizationId: string): string => `org:${organizationId}:perm:version`;
const permCacheKey = (organizationId: string, userId: string, version: number): string =>
  `org:${organizationId}:perm:${userId}:${version}`;

interface CachedPermissions {
  roleKeys: string[];
  permissions: string[];
}

export interface MembershipSummary {
  organizationId: string;
  organizationName: string;
  slug: string;
  status: string;
  roleName?: string;
  permissions?: PermissionKey[];
}

@Injectable()
export class TenantContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async listMemberships(userId: string): Promise<MembershipSummary[]> {
    const memberships = await withAuthBootstrap(this.prisma, userId, async (tx) =>
      tx.organizationUser.findMany({
        where: { userId, status: 'ACTIVE' },
        include: {
          organization: { select: { name: true, slug: true, status: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
    );

    return Promise.all(
      memberships.map(async (membership) => {
        const resolved = await this.resolvePermissions(
          userId,
          membership.organizationId,
          membership.id,
        );
        const roleName = resolved.roleKeys.join(', ') || undefined;
        return {
          organizationId: membership.organizationId,
          organizationName: membership.organization.name,
          slug: membership.organization.slug,
          status: membership.organization.status,
          ...(roleName ? { roleName } : {}),
          permissions: resolved.permissions as PermissionKey[],
        };
      }),
    );
  }

  async validateMembership(userId: string, organizationId: string): Promise<{ id: string } | null> {
    return withAuthBootstrap(this.prisma, userId, async (tx) => {
      const membership = await tx.organizationUser.findFirst({
        where: { userId, organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      return membership ? { id: membership.id } : null;
    });
  }

  async resolveOutletAccess(
    userId: string,
    organizationId: string,
    selectedOutletId?: string,
  ): Promise<{ outletId?: string; allowedOutletIds: string[] | 'ALL' }> {
    return withTenantTransaction(
      this.prisma,
      { organizationId, userId },
      async (tx) => {
        const grants = await tx.userOutletAccess.findMany({
          where: { organizationId, userId },
          select: { outletId: true },
        });
        const allowedOutletIds: string[] | 'ALL' =
          grants.length === 0 ? 'ALL' : grants.map((grant) => grant.outletId);

        if (selectedOutletId === undefined) return { allowedOutletIds };

        const outlet = await tx.outlet.findFirst({
          where: { id: selectedOutletId, organizationId, deletedAt: null },
          select: { id: true },
        });
        if (!outlet || (allowedOutletIds !== 'ALL' && !allowedOutletIds.includes(selectedOutletId))) {
          throw new ForbiddenException({
            code: 'OUTLET_ACCESS_DENIED',
            message: 'Outlet is not available to this user',
          });
        }
        return { outletId: selectedOutletId, allowedOutletIds };
      },
    );
  }

  async resolve(request: Request, session: SessionIdentity): Promise<TenantContext> {
    const requestedOrganizationId =
      request.header('x-organization-id') ?? session.organizationId;
    if (!requestedOrganizationId) {
      throw new ForbiddenException({
        code: 'TENANT_REQUIRED',
        message: 'Select an organization before calling this endpoint',
      });
    }

    const membership = await this.validateMembership(session.userId, requestedOrganizationId);
    if (!membership) {
      throw new ForbiddenException({
        code: 'TENANT_ACCESS_DENIED',
        message: 'You do not have access to this organization',
      });
    }

    const organization = await withTenantTransaction(
      this.prisma,
      { organizationId: requestedOrganizationId, userId: session.userId },
      async (tx) =>
        tx.organization.findFirst({
          where: { id: requestedOrganizationId },
          select: {
            slug: true,
            status: true,
            timezone: true,
            currency: true,
            subscriptions: {
              where: { status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED'] } },
              take: 1,
              select: {
                status: true,
                graceEndsAt: true,
                plan: { select: { featuresJson: true, limitsJson: true } },
              },
            },
          },
        }),
    );
    if (!organization) {
      throw new ForbiddenException({
        code: 'TENANT_ACCESS_DENIED',
        message: 'You do not have access to this organization',
      });
    }
    const requestedOutletId = request.header('x-outlet-id') ?? session.outletId;
    const outlet = await this.resolveOutletAccess(
      session.userId,
      requestedOrganizationId,
      requestedOutletId,
    );

    const permissions = await this.resolvePermissions(
      session.userId,
      requestedOrganizationId,
      membership.id,
    );

    const activeSubscription = organization.subscriptions[0];
    const features = activeSubscription?.plan.featuresJson;
    const limits = activeSubscription?.plan.limitsJson;
    const entitlements =
      features !== null && Array.isArray(features)
        ? features.filter((item): item is string => typeof item === 'string')
        : [];
    const parsedLimits: Record<string, number> = {};
    if (limits !== null && typeof limits === 'object' && !Array.isArray(limits)) {
      for (const [key, value] of Object.entries(limits)) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          parsedLimits[key] = value;
        }
      }
    }

    return {
      requestId: request.requestId ?? 'unknown',
      userId: session.userId,
      organizationId: requestedOrganizationId,
      organizationSlug: organization.slug,
      ...(outlet.outletId !== undefined ? { outletId: outlet.outletId } : {}),
      allowedOutletIds: outlet.allowedOutletIds,
      roleKeys: permissions.roleKeys,
      permissions: new Set<PermissionKey>(permissions.permissions as PermissionKey[]),
      subscription: {
        status: organization.status,
        ...(activeSubscription ? { billingStatus: activeSubscription.status } : {}),
        entitlements,
        limits: parsedLimits,
        ...(activeSubscription?.graceEndsAt
          ? { graceEndsAt: activeSubscription.graceEndsAt.toISOString() }
          : {}),
      },
      isPlatformAdmin: false,
      timezone: organization.timezone,
      currency: organization.currency,
    };
  }

  /** Used by outlet-owned services: a record outside the outlet scope must look absent. */
  assertOutletAccess(context: TenantContext, outletId?: string | null): void {
    if (!outletId || context.allowedOutletIds === 'ALL') return;
    if (context.outletId && context.outletId === outletId) return;
    if (context.allowedOutletIds.includes(outletId)) return;
    throw new NotFoundException('Resource not found');
  }

  async bumpPermissionVersion(organizationId: string): Promise<void> {
    const key = permVersionKey(organizationId);
    await this.redis.client.incr(key);
    await this.redis.client.expire(key, 24 * 60 * 60);
  }

  private async resolvePermissions(
    userId: string,
    organizationId: string,
    membershipId: string,
  ): Promise<CachedPermissions> {
    const rawVersion = await this.redis.client.get(permVersionKey(organizationId));
    const version = Number.parseInt(rawVersion ?? '0', 10) || 0;
    const cacheKey = permCacheKey(organizationId, userId, version);
    const cached = await this.getJson<CachedPermissions>(cacheKey);
    if (cached) return cached;

    const resolved = await withTenantTransaction(
      this.prisma,
      { organizationId, userId },
      async (tx) => {
        const assignments = await tx.organizationUserRole.findMany({
          where: { organizationId, organizationUserId: membershipId },
          include: {
            role: { include: { rolePermissions: { include: { permission: true } } } },
          },
        });
        const roleKeys = assignments.map((assignment) => assignment.role.name);
        const permissions = new Set<string>();
        for (const assignment of assignments) {
          for (const grant of assignment.role.rolePermissions) {
            permissions.add(grant.permission.key);
          }
        }
        return { roleKeys, permissions: [...permissions] };
      },
    );

    await this.setJson(cacheKey, resolved, PERMISSION_TTL_SECONDS);
    return resolved;
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const value = await this.redis.client.get(key);
    if (!value) return null;
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }

  private async setJson(key: string, value: unknown, ttl: number): Promise<void> {
    await this.redis.client.set(key, JSON.stringify(value), 'EX', ttl);
  }
}

/** Reject a stale/missing session from a guard with a stable error code. */
export const requireSession = (session: SessionIdentity | undefined): SessionIdentity => {
  if (!session) throw new UnauthorizedException('Authentication required');
  return session;
};

export const requireTenant = (request: Request): TenantContext => {
  if (!request.tenant) throw new ForbiddenException({ code: 'TENANT_REQUIRED', message: 'No tenant' });
  return request.tenant;
};
