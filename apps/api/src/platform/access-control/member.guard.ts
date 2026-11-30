import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { withTenantTransaction } from '../database/tenant-transaction';
import { PrismaService } from '../database/prisma.service';
import { MEMBER_ACCESS_COOKIE } from '../auth/cookie.service';
import { MemberSessionService } from '../auth/member-session.service';

const deny = (): UnauthorizedException =>
  new UnauthorizedException({
    code: 'MEMBER_AUTH_REQUIRED',
    message: 'A valid member session is required',
  });

/**
 * Local guard for /member/* controllers. Global guards are bypassed with
 * @AllowAnonymous(), but this guard always resolves the member from the
 * httpOnly member cookie and the live member row. No request field can supply
 * a memberId, organizationId or outlet selection to it.
 */
@Injectable()
export class MemberGuard implements CanActivate {
  constructor(
    private readonly sessions: MemberSessionService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return false;
    const request = context.switchToHttp().getRequest<Request>();
    const token = request.cookies?.[MEMBER_ACCESS_COOKIE];
    if (!token) throw deny();

    const session = await this.sessions.authenticate(token);
    if (
      !session ||
      !session.memberId ||
      !session.organizationId ||
      session.expiresAt <= Date.now()
    ) {
      throw deny();
    }

    const user = await this.prisma.user.findFirst({
      where: { id: session.userId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!user) throw deny();

    const resolved = await withTenantTransaction(
      this.prisma,
      {
        organizationId: session.organizationId,
        userId: session.userId,
      },
      async (tx) => {
        const member = await tx.member.findFirst({
          where: {
            id: session.memberId,
            organizationId: session.organizationId,
            userId: session.userId,
            deletedAt: null,
            status: 'ACTIVE',
          },
          select: {
            id: true,
            organizationId: true,
            outletId: true,
            organization: { select: { slug: true } },
          },
        });
        if (!member) return null;
        return { member, slug: member.organization.slug };
      },
    );
    if (!resolved) throw deny();

    request.memberAuth = {
      sessionId: session.sessionId,
      familyId: session.familyId,
      userId: session.userId,
      memberId: session.memberId,
      organizationId: session.organizationId,
      organizationSlug: resolved.slug,
      ...(resolved.member.outletId !== undefined
        ? { outletId: resolved.member.outletId ?? undefined }
        : {}),
    };
    return true;
  }
}
