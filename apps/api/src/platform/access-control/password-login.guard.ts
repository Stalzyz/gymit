import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from '../config/config.service';
import { PASSWORD_LOGIN_KEY } from './access-control.decorators';

export const PASSWORD_LOGIN_DISABLED_CODE = 'PASSWORD_LOGIN_DISABLED';

/** Service-level backstop for code paths that can send password-bearing email. */
export function assertPasswordLoginEnabled(config: AppConfigService): void {
  if (config.passwordLoginEnabled) return;
  throw new ForbiddenException({
    code: PASSWORD_LOGIN_DISABLED_CODE,
    message: 'Password sign-in is paused until production readiness is complete.',
  });
}

/**
 * Fail-closed gate for every password-bearing route. Refresh, logout and `me`
 * are deliberately unmarked so existing sessions can still be cleaned up.
 */
@Injectable()
export class PasswordLoginGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const requiresPassword = this.reflector.getAllAndOverride<boolean>(PASSWORD_LOGIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiresPassword || this.config.passwordLoginEnabled) return true;

    throw new ForbiddenException({
      code: PASSWORD_LOGIN_DISABLED_CODE,
      message: 'Password sign-in is paused until production readiness is complete.',
    });
  }
}
