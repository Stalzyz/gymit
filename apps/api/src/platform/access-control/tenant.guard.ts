import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { PermissionKey } from '@gym-saas/types';
import {
  ALLOW_ANONYMOUS_KEY,
  ALLOW_INACTIVE_KEY,
  AUTH_ONLY_KEY,
  ENTITLEMENT_KEY,
  LIMIT_KEY,
  PLATFORM_PERMISSIONS_KEY,
  PUBLIC_KEY,
  TENANT_PERMISSIONS_KEY,
} from './access-control.decorators';
import { TenantContextService } from '../tenant/tenant-context.service';
import { requireSession } from '../tenant/tenant-context.service';
import { PrismaService } from '../database/prisma.service';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { withTenantTransaction, type TenantPrismaClient } from '../database/tenant-transaction';
import { syncSubscriptionLifecycle } from '../saas-billing/subscription-lifecycle';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const countMetric = async (
  tx: TenantPrismaClient,
  metric: string,
  organizationId: string,
): Promise<number> => {
  switch (metric) {
    case 'members':
      return tx.member.count({ where: { organizationId } });
    case 'outlets':
      return tx.outlet.count({ where: { organizationId } });
    case 'staff':
      return tx.organizationUser.count({ where: { organizationId } });
    case 'trainers':
      return tx.trainer.count({ where: { organizationId } });
    default:
      return 0;
  }
};

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenants: TenantContextService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<unknown>(PLATFORM_PERMISSIONS_KEY, targets) !== undefined) {
      return true;
    }
    if (
      this.reflector.getAllAndOverride<boolean>(ALLOW_ANONYMOUS_KEY, targets) ||
      this.reflector.getAllAndOverride<boolean>(AUTH_ONLY_KEY, targets)
    ) {
      return true;
    }

    const permissions = this.reflector.getAllAndOverride<PermissionKey[]>(
      TENANT_PERMISSIONS_KEY,
      targets,
    );
    if (permissions === undefined) {
      throw new InternalServerErrorException(
        'Route is missing @RequirePermissions metadata; tenant access is denied by default',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    request.tenant = await this.tenants.resolve(request, requireSession(request.auth));
    return true;
  }
}

@Injectable()
export class SubscriptionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly platformPrisma: PlatformPrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    if (this.reflector.getAllAndOverride<unknown>(PLATFORM_PERMISSIONS_KEY, targets) !== undefined) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const tenant = request.tenant;
    if (!tenant) return true;

    const synced = await syncSubscriptionLifecycle(this.platformPrisma, tenant.organizationId);
    const billingStatus = synced?.status ?? tenant.subscription.billingStatus ?? tenant.subscription.status;
    const graceEndsAt =
      synced?.graceEndsAt ??
      (tenant.subscription.graceEndsAt ? new Date(tenant.subscription.graceEndsAt) : undefined);
    const inGracePeriod =
      billingStatus === 'PAST_DUE' && graceEndsAt !== undefined && graceEndsAt.getTime() > Date.now();
    // Legacy tenants created before Phase 8 have organization status TRIAL and
    // no subscription row; they keep the historical full-access default.
    const activeStatuses = ['TRIALING', 'ACTIVE', 'TRIAL'];
    const inactive = !activeStatuses.includes(billingStatus) && !inGracePeriod;
    const allowInactive = this.reflector.getAllAndOverride<boolean>(ALLOW_INACTIVE_KEY, targets);
    const isWrite = !SAFE_METHODS.has(request.method.toUpperCase());
    if (inactive && isWrite && !allowInactive) {
      throw new ForbiddenException({
        code: 'SUBSCRIPTION_INACTIVE',
        message: 'Organization subscription is not active; only read and billing routes are available',
      });
    }
    if (inGracePeriod && isWrite && !allowInactive) {
      context
        .switchToHttp()
        .getResponse<Response>()
        .setHeader(
          'X-Subscription-Warning',
          `Subscription is past due; service continues until ${graceEndsAt?.toISOString() ?? 'the grace period ends'}`,
        );
    }

    const entitlement = this.reflector.getAllAndOverride<string>(ENTITLEMENT_KEY, targets);
    // Legacy tenants without a subscription row keep the historical full-access default.
    if (entitlement && tenant.subscription.billingStatus) {
      if (!tenant.subscription.entitlements.includes(entitlement)) {
        throw new ForbiddenException({
          code: 'ENTITLEMENT_REQUIRED',
          message: `Plan does not include: ${entitlement}`,
          details: { entitlement },
        });
      }
    }

    const metric = this.reflector.getAllAndOverride<string>(LIMIT_KEY, targets);
    const limit = metric !== undefined ? tenant.subscription.limits?.[metric] : undefined;
    if (metric !== undefined && limit !== undefined) {
      const current = await withTenantTransaction(
        this.prisma,
        { organizationId: tenant.organizationId, userId: tenant.userId },
        (tx) => countMetric(tx, metric, tenant.organizationId),
      );
      if (current >= limit) {
        throw new ForbiddenException({
          code: 'ENTITLEMENT_LIMIT_EXCEEDED',
          message: `Plan limit reached for ${metric}`,
          details: { metric, limit, current },
        });
      }
    }
    return true;
  }
}

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;
    const platformPermissions = this.reflector.getAllAndOverride<unknown>(
      PLATFORM_PERMISSIONS_KEY,
      targets,
    );
    if (platformPermissions !== undefined) return true;
    if (
      this.reflector.getAllAndOverride<boolean>(ALLOW_ANONYMOUS_KEY, targets) ||
      this.reflector.getAllAndOverride<boolean>(AUTH_ONLY_KEY, targets)
    ) {
      return true;
    }

    const required = this.reflector.getAllAndOverride<PermissionKey[]>(
      TENANT_PERMISSIONS_KEY,
      targets,
    );
    if (required === undefined) {
      throw new InternalServerErrorException('Route is missing @RequirePermissions metadata');
    }

    const tenant = context.switchToHttp().getRequest<Request>().tenant;
    if (!tenant) throw new ForbiddenException({ code: 'TENANT_REQUIRED', message: 'No tenant' });

    const missing = required.find((permission) => !tenant.permissions.has(permission));
    if (missing) {
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: `Missing permission: ${missing}`,
        ...{ details: { permission: missing } },
      });
    }
    return true;
  }
}
