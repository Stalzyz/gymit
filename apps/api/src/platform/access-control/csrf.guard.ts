import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppConfigService } from '../config/config.service';
import {
  ACCESS_COOKIE,
  MEMBER_ACCESS_COOKIE,
  MEMBER_REFRESH_COOKIE,
  PLATFORM_COOKIE,
  REFRESH_COOKIE,
} from '../auth/cookie.service';
import { PUBLIC_KEY } from './access-control.decorators';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method)) return true;

    const hasCookie = [
      ACCESS_COOKIE,
      REFRESH_COOKIE,
      PLATFORM_COOKIE,
      MEMBER_ACCESS_COOKIE,
      MEMBER_REFRESH_COOKIE,
    ].some((name) => request.cookies?.[name] !== undefined);
    if (!hasCookie) return true;

    const fetchSite = request.header('sec-fetch-site');
    if (fetchSite === 'same-origin' || fetchSite === 'same-site') return true;

    const allowed = new Set([
      new URL(this.config.values.WEB_BASE_URL).origin,
      new URL(this.config.values.MEMBER_WEB_BASE_URL).origin,
      new URL(this.config.values.API_BASE_URL).origin,
    ]);
    const origin = request.header('origin');
    if (!origin && !fetchSite) return true; // non-browser API client; cookies still required
    if (origin && allowed.has(origin)) return true;

    throw new ForbiddenException({
      code: 'CSRF_FAILED',
      message: 'Mutating requests must originate from the configured application origin',
    });
  }
}
