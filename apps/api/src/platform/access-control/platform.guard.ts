import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { PermissionKey } from '@gym-saas/types';
import type { Request } from 'express';
import { PLATFORM_COOKIE } from '../auth/cookie.service';
import { AuditService } from '../audit/audit.service';
import { PlatformAuthService } from '../platform-auth/platform-auth.service';
import {
  PLATFORM_MFA_EXEMPT_KEY,
  PLATFORM_PERMISSIONS_KEY,
} from './access-control.decorators';

@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly platformAuth: PlatformAuthService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const required = this.reflector.getAllAndOverride<PermissionKey[]>(
      PLATFORM_PERMISSIONS_KEY,
      targets,
    );
    if (required === undefined) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = request.cookies?.[PLATFORM_COOKIE];
    if (!token) throw new UnauthorizedException('Platform authentication required');

    const identity = await this.platformAuth.authenticate(token);
    if (!identity) throw new UnauthorizedException('Platform session expired or revoked');
    request.platformAuth = identity;

    const mfaExempt = this.reflector.getAllAndOverride<boolean>(PLATFORM_MFA_EXEMPT_KEY, targets);
    if (identity.role === 'SUPER_ADMIN' && !identity.mfaEnabled && !mfaExempt) {
      await this.audit.write({
        actorType: 'PLATFORM',
        actorId: identity.platformUserId,
        action: 'platform.access.denied',
        reason: 'Super Admin MFA is required',
        ...(request.requestId !== undefined ? { requestId: request.requestId } : {}),
      });
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Super Admin MFA must be enabled before accessing this route',
      });
    }

    const missing = required.find((permission) => !identity.permissions.has(permission));
    if (missing) {
      await this.audit.write({
        actorType: 'PLATFORM',
        actorId: identity.platformUserId,
        action: 'platform.access.denied',
        reason: `Missing permission: ${missing}`,
        ...(request.requestId !== undefined ? { requestId: request.requestId } : {}),
      });
      throw new ForbiddenException({
        code: 'PERMISSION_DENIED',
        message: `Missing platform permission: ${missing}`,
      });
    }
    return true;
  }
}
