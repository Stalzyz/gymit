import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../database/prisma.service';
import { ACCESS_COOKIE } from '../auth/cookie.service';
import { SessionService } from '../auth/session.service';
import {
  ALLOW_ANONYMOUS_KEY,
  PLATFORM_PERMISSIONS_KEY,
  PUBLIC_KEY,
} from './access-control.decorators';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const platformPermissions = this.reflector.getAllAndOverride<unknown>(
      PLATFORM_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic || platformPermissions !== undefined) return true;

    const allowAnonymous = this.reflector.getAllAndOverride<boolean>(ALLOW_ANONYMOUS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.cookies?.[ACCESS_COOKIE];
    const session = token ? await this.sessions.authenticate(token) : null;

    // Anonymous routes must stay usable with a stale or revoked cookie: login,
    // refresh, password reset and logout are how a client recovers.
    if (!session) {
      if (allowAnonymous) return true;
      throw new UnauthorizedException(
        token ? 'Session expired or revoked' : 'Authentication required',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: { email: true, name: true, status: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }

    request.auth = {
      ...session,
      email: user.email,
      name: user.name,
    };
    return true;
  }
}
