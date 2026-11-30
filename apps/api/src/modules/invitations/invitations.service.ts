import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import type { Request } from 'express';
import { AppConfigService } from '../../platform/config/config.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { RedisService } from '../../platform/cache/redis.service';
import { normalizeEmail, randomToken, tokenHash } from '../../platform/auth/auth.tokens';
import { PasswordService } from '../../platform/auth/password.service';
import { SessionService, type IssuedTokens } from '../../platform/auth/session.service';
import { MailService } from '../../platform/mail/mail.service';
import { AuditService } from '../../platform/audit/audit.service';
import { assertPasswordLoginEnabled } from '../../platform/access-control/password-login.guard';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type { AcceptInvitationDto, CreateInvitationDto } from './invitations.dto';

const INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60;
const inviteKey = (hash: string): string => `invite:${hash}`;

interface InvitationLookup {
  invitationId: string;
  organizationId: string;
  roleId: string;
  email: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly tenants: TenantContextService,
  ) {}

  async create(context: TenantContext, dto: CreateInvitationDto): Promise<unknown> {
    assertPasswordLoginEnabled(this.config);
    const email = normalizeEmail(dto.email);
    const invitationId = randomUUID();
    const token = randomToken();
    const hash = tokenHash(token);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_SECONDS * 1000);

    const invitation = await withTenantTransaction(this.prisma, context, async (tx) => {
      const role = await tx.role.findFirst({
        where: { id: dto.roleId, organizationId: context.organizationId },
        select: { id: true, name: true },
      });
      if (!role) throw new NotFoundException('Role not found');

      const existingUser = await this.prisma.user.findUnique({ where: { email } });
      if (existingUser) {
        const membership = await tx.organizationUser.findFirst({
          where: { organizationId: context.organizationId, userId: existingUser.id },
          select: { id: true },
        });
        if (membership) throw new ConflictException('User is already a member of this organization');
      }

      const organization = await tx.organization.findFirst({
        where: { id: context.organizationId },
        select: { name: true, slug: true },
      });
      if (!organization) throw new NotFoundException('Organization not found');

      const created = await tx.invitation.create({
        data: {
          id: invitationId,
          organizationId: context.organizationId,
          email,
          roleId: role.id,
          tokenHash: hash,
          invitedByUserId: context.userId,
          expiresAt,
        },
        select: {
          id: true,
          email: true,
          roleId: true,
          status: true,
          expiresAt: true,
        },
      });

      await this.redis.client.set(
        inviteKey(hash),
        JSON.stringify({
          invitationId,
          organizationId: context.organizationId,
          roleId: role.id,
          email,
        } satisfies InvitationLookup),
        'EX',
        INVITATION_TTL_SECONDS,
      );

      return { ...created, organizationName: organization.name, roleName: role.name };
    });

    const inviteUrl = `${this.config.values.WEB_BASE_URL}/invitations/accept?token=${encodeURIComponent(token)}`;
    await this.mail.sendInvitation(email, invitation.organizationName, inviteUrl);
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'invitation.created',
      targetType: 'invitation',
      targetId: invitationId,
      reason: `Invited ${email.replace(/^(.).*@/, '$1***@')}`,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
    return invitation;
  }

  async accept(
    request: Request,
    dto: AcceptInvitationDto,
  ): Promise<{ tokens: IssuedTokens; userId: string; organizationId: string }> {
    const lookup = await this.getLookup(tokenHash(dto.token));
    if (!lookup) throw new BadRequestException('Invitation token is invalid or expired');

    const email = normalizeEmail(lookup.email);
    const existingUser = await this.prisma.user.findUnique({ where: { email } });
    if (existingUser && request.auth?.userId !== existingUser.id) {
      throw new UnauthorizedException('Sign in with the invited email to accept this invitation');
    }
    if (!existingUser && (!dto.name || !dto.password)) {
      throw new BadRequestException('Name and password are required for a new account');
    }

    const passwordHash = existingUser || !dto.password ? undefined : await this.passwords.hash(dto.password);
    const userId = existingUser?.id ?? randomUUID();

    await withTenantTransaction(
      this.prisma,
      { organizationId: lookup.organizationId, userId },
      async (tx) => {
        const invitation = await tx.invitation.findFirst({
          where: {
            id: lookup.invitationId,
            organizationId: lookup.organizationId,
            tokenHash: tokenHash(dto.token),
            status: 'PENDING',
            expiresAt: { gt: new Date() },
          },
          select: { id: true, roleId: true },
        });
        if (!invitation) throw new BadRequestException('Invitation token is invalid or expired');

        if (!existingUser && passwordHash) {
          await tx.user.create({
            data: {
              id: userId,
              name: dto.name!,
              email,
              passwordHash,
              ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
              // Accepting an invitation requires possession of the emailed
              // single-use token, which proves control of this address.
              emailVerifiedAt: new Date(),
              status: 'ACTIVE',
            },
          });
        } else if (existingUser && !existingUser.emailVerifiedAt) {
          await tx.user.update({
            where: { id: userId },
            data: { emailVerifiedAt: new Date() },
          });
        }

        const membership = await tx.organizationUser.upsert({
          where: { organizationId_userId: { organizationId: lookup.organizationId, userId } },
          create: {
            id: randomUUID(),
            organizationId: lookup.organizationId,
            userId,
            status: 'ACTIVE',
            title: 'Invited member',
          },
          update: { status: 'ACTIVE' },
        });

        await tx.organizationUserRole.deleteMany({
          where: { organizationId: lookup.organizationId, organizationUserId: membership.id },
        });
        await tx.organizationUserRole.create({
          data: {
            organizationId: lookup.organizationId,
            organizationUserId: membership.id,
            roleId: invitation.roleId,
          },
        });
        await tx.invitation.update({
          where: { id: invitation.id },
          data: { status: 'ACCEPTED', acceptedAt: new Date() },
        });
      },
    );

    // Accepting replaces the member's role assignments; invalidate cached
    // permissions/outlets so the new role takes effect on the next request.
    await this.tenants.bumpPermissionVersion(lookup.organizationId);
    await this.redis.client.del(inviteKey(tokenHash(dto.token)));
    await this.audit.write({
      organizationId: lookup.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'invitation.accepted',
      targetType: 'invitation',
      targetId: lookup.invitationId,
      reason: 'Invitation accepted',
      ...(request.requestId !== undefined ? { requestId: request.requestId } : {}),
    });

    const tokens = await this.sessions.issue(userId, { organizationId: lookup.organizationId });
    return { tokens, userId, organizationId: lookup.organizationId };
  }

  private async getLookup(hash: string): Promise<InvitationLookup | null> {
    const value = await this.redis.client.get(inviteKey(hash));
    if (!value) return null;
    try {
      return JSON.parse(value) as InvitationLookup;
    } catch {
      return null;
    }
  }
}
