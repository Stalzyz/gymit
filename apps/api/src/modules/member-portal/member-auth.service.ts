import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  HttpException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { AppConfigService } from '../../platform/config/config.service';
import { normalizeEmail, randomToken, tokenHash, safeEqual } from '../../platform/auth/auth.tokens';
import { AuthService, type GoogleCallbackResult } from '../../platform/auth/auth.service';
import { PasswordService } from '../../platform/auth/password.service';
import { RateLimitService } from '../../platform/auth/rate-limit.service';
import { MemberSessionService } from '../../platform/auth/member-session.service';
import type { MemberIssuedTokens } from '../../platform/auth/member-session.service';
import { OtpService, type OtpVerificationResult } from '../../platform/auth/otp.service';
import { normalizeWhatsappNumber } from '../../platform/auth/whatsapp-auth.client';
import {
  assertAudience,
  contactForDto,
  mapOtpAudience,
  mapOtpPurpose,
  toPublicChallenge,
  type PublicOtpChallenge,
} from '../../platform/auth/otp.contract';
import type {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  GoogleStartDto,
  PasswordResetWithOtpDto,
} from '../../platform/auth/otp.dto';
import { MailService } from '../../platform/mail/mail.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { RedisService } from '../../platform/cache/redis.service';
import {
  withPlatformContext,
  withTenantTransaction,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import { assertPasswordLoginEnabled } from '../../platform/access-control/password-login.guard';
import type {
  AcceptMemberInvitationDto,
  CreateMemberInvitationDto,
  MemberLoginDto,
} from './member-portal.dto';

const INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
const MAX_LOGIN_ATTEMPTS = 10;
const RESET_TTL_SECONDS = 30 * 60;

const memberResetKey = (hash: string): string => `member:password-reset:${hash}`;
const memberResetUserKey = (userId: string): string => `member:password-reset:user:${userId}`;

/**
 * Anonymous invite acceptance cannot know the tenant before resolving the
 * token. The hash-to-tenant hint lives in Redis, never in client storage; the
 * durable invitation is still re-checked under that tenant's RLS context.
 */
const invitationKey = (hash: string): string => `member:invitation:${hash}`;

interface InvitationHint {
  invitationId: string;
  organizationId: string;
  memberId: string;
  email: string;
}

export interface ResolvedMember {
  userId: string;
  memberId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  organizationStatus: string;
  memberCode: string;
  name: string;
  email: string;
  organizationTheme: Record<string, string>;
}

export interface MemberAuthResult {
  user: { id: string; name: string; email: string };
  member: { id: string; memberCode: string; name: string };
  organization: {
    id: string;
    name: string;
    slug: string;
    status: string;
    theme: Record<string, string>;
  };
  tokens: MemberIssuedTokens;
}

export type MemberOtpVerifyResult =
  | { verified: true; purpose: 'EMAIL_VERIFICATION' | 'WHATSAPP_VERIFICATION' }
  | { verified: true; purpose: 'PASSWORD_RESET'; accepted: true; resetToken: string }
  | (MemberAuthResult & { verified: true; purpose: 'LOGIN' });

@Injectable()
export class MemberAuthService {
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly sessions: MemberSessionService,
    private readonly rateLimit: RateLimitService,
    private readonly tenants: TenantContextService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly otp: OtpService,
    private readonly auth: AuthService,
  ) {
    this.dummyHash = this.passwords.hash(randomToken());
  }

  /** Staff-only: links an existing member row to a fresh portal identity. */
  async invite(context: TenantContext, dto: CreateMemberInvitationDto): Promise<unknown> {
    assertPasswordLoginEnabled(this.config);
    const token = randomToken();
    const tokenHashValue = tokenHash(token);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_SECONDS * 1000);

    const invitation = await withTenantTransaction(this.prisma, context, async (tx) => {
      const member = await tx.member.findFirst({
        where: {
          id: dto.memberId,
          organizationId: context.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
        },
        select: { id: true, email: true, userId: true, name: true },
      });
      if (!member) throw new NotFoundException('Member not found');

      const email = normalizeEmail(dto.email ?? member.email ?? '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        throw new BadRequestException({
          code: 'MEMBER_EMAIL_REQUIRED',
          message: 'The member needs an email address before a portal invitation can be sent',
        });
      }

      if (member.userId) {
        const linked = await this.prisma.user.findUnique({
          where: { id: member.userId },
          select: { email: true },
        });
        if (!linked || linked.email !== email) {
          throw new ConflictException({
            code: 'MEMBER_EMAIL_MISMATCH',
            message: 'The invited email must match the member portal account',
          });
        }
      } else {
        const existing = await this.prisma.user.findUnique({
          where: { email },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException({
            code: 'MEMBER_EMAIL_REGISTERED',
            message: 'That email already belongs to a GYMIT account',
          });
        }
      }

      const organization = await tx.organization.findFirst({
        where: { id: context.organizationId },
        select: { name: true },
      });
      if (!organization) throw new NotFoundException('Organization not found');

      await tx.memberInvitation.updateMany({
        where: {
          organizationId: context.organizationId,
          memberId: member.id,
          status: 'PENDING',
        },
        data: { status: 'REVOKED' },
      });

      const created = await tx.memberInvitation.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: member.id,
          email,
          tokenHash: tokenHashValue,
          invitedByUserId: context.userId,
          expiresAt,
        },
        select: {
          id: true,
          memberId: true,
          email: true,
          status: true,
          expiresAt: true,
          createdAt: true,
        },
      });
      return { ...created, organizationName: organization.name };
    });

    const hint: InvitationHint = {
      invitationId: invitation.id,
      organizationId: context.organizationId,
      memberId: invitation.memberId,
      email: emailOf(invitation),
    };
    await this.redis.client.set(
      invitationKey(tokenHashValue),
      JSON.stringify(hint),
      'EX',
      INVITATION_TTL_SECONDS,
    );

    const inviteUrl = `${this.config.values.MEMBER_WEB_BASE_URL}/invite?token=${encodeURIComponent(token)}`;
    await this.mail.sendMemberInvitation(emailOf(invitation), invitation.organizationName, inviteUrl);
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'member.portal_invitation.created',
      targetType: 'member',
      targetId: invitation.memberId,
      reason: `Portal invitation sent to ${maskEmail(emailOf(invitation))}`,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
    return invitation;
  }

  /** Anonymous but single-use: the signed link is the credential for first setup. */
  async accept(dto: AcceptMemberInvitationDto): Promise<MemberAuthResult> {
    const hash = tokenHash(dto.token);
    const hintValue = await this.redis.client.get(invitationKey(hash));
    if (!hintValue) return this.invalidInvitation();

    let hint: InvitationHint;
    try {
      hint = JSON.parse(hintValue) as InvitationHint;
    } catch {
      await this.redis.client.del(invitationKey(hash));
      return this.invalidInvitation();
    }
    if (!hint.invitationId || !hint.organizationId || !hint.memberId || !hint.email) {
      await this.redis.client.del(invitationKey(hash));
      return this.invalidInvitation();
    }

    const bootstrapUserId = randomUUID();
    const resolved = await withTenantTransaction(
      this.prisma,
      { organizationId: hint.organizationId, userId: bootstrapUserId },
      async (tx) => {
        const invitation = await tx.memberInvitation.findFirst({
          where: {
            id: hint.invitationId,
            organizationId: hint.organizationId,
            memberId: hint.memberId,
            tokenHash: hash,
            status: 'PENDING',
            expiresAt: { gt: new Date() },
          },
          select: { id: true, email: true },
        });
        if (!invitation) return null;
        if (normalizeEmail(invitation.email) !== normalizeEmail(hint.email)) return null;
        const member = await tx.member.findFirst({
          where: {
            id: hint.memberId,
            organizationId: hint.organizationId,
            deletedAt: null,
            status: 'ACTIVE',
          },
          select: { id: true, userId: true, name: true },
        });
        return member ? { invitation, member } : null;
      },
    );
    if (!resolved) {
      await this.redis.client.del(invitationKey(hash));
      return this.invalidInvitation();
    }
    const { member } = resolved;
    const email = normalizeEmail(resolved.invitation.email);

    let userId = member.userId;
    if (!userId) {
      const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (existing) {
        throw new ConflictException({
          code: 'MEMBER_EMAIL_REGISTERED',
          message: 'That email already belongs to a GYMIT account',
        });
      }
      if (!dto.password) {
        throw new BadRequestException({
          code: 'PASSWORD_REQUIRED',
          message: 'Choose a password to finish setting up your member portal',
        });
      }
      userId = randomUUID();
      await this.prisma.user.create({
        data: {
          id: userId,
          name: dto.name ?? member.name,
          email,
          passwordHash: await this.passwords.hash(dto.password),
          status: 'ACTIVE',
        },
      });
    }

    await withTenantTransaction(
      this.prisma,
      { organizationId: hint.organizationId, userId },
      async (tx) => {
        const current = await tx.memberInvitation.findFirst({
          where: {
            id: hint.invitationId,
            organizationId: hint.organizationId,
            tokenHash: hash,
            status: 'PENDING',
            expiresAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!current) return this.invalidInvitation();

        await tx.member.update({
          where: { id: hint.memberId },
          data: { userId },
        });
        await tx.organizationUser.upsert({
          where: {
            organizationId_userId: { organizationId: hint.organizationId, userId },
          },
          create: {
            id: randomUUID(),
            organizationId: hint.organizationId,
            userId,
            status: 'ACTIVE',
            title: 'Member portal',
          },
          update: { status: 'ACTIVE' },
        });
        await tx.memberInvitation.update({
          where: { id: hint.invitationId },
          data: { status: 'ACCEPTED', acceptedAt: new Date() },
        });
      },
    );
    await this.redis.client.del(invitationKey(hash));

    const memberIdentity = await this.resolveByUser(userId);
    if (!memberIdentity) throw new UnauthorizedException('Member portal account is not active');
    const tokens = await this.sessions.issue(
      userId,
      memberIdentity.memberId,
      memberIdentity.organizationId,
    );
    await this.audit.write({
      organizationId: memberIdentity.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'member.portal_invitation.accepted',
      targetType: 'member',
      targetId: memberIdentity.memberId,
      reason: 'Member portal account created',
    });
    return sessionResult(memberIdentity, tokens);
  }

  async login(dto: MemberLoginDto, ip: string): Promise<MemberAuthResult> {
    const email = normalizeEmail(dto.email);
    const rateKey = `member:auth:login:${tokenHash(email)}:${ip}`;
    const attempts = await this.rateLimit.hit(rateKey, LOGIN_WINDOW_SECONDS);
    if (attempts > MAX_LOGIN_ATTEMPTS) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Too many failed sign-in attempts. Try again later.',
        },
        429,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    const valid = user
      ? await this.passwords.verify(user.passwordHash, dto.password)
      : await this.passwords.verify(await this.dummyHash, dto.password);
    if (!user || user.status !== 'ACTIVE' || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const resolved = await this.resolveByUser(user.id);
    if (!resolved) {
      throw new UnauthorizedException({
        code: 'MEMBER_ACCOUNT_INACTIVE',
        message: 'This account is not linked to an active membership record',
      });
    }

    await this.rateLimit.clear(rateKey);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const tokens = await this.sessions.issue(user.id, resolved.memberId, resolved.organizationId);
    await this.audit.write({
      organizationId: resolved.organizationId,
      actorType: 'USER',
      actorId: user.id,
      action: 'member.auth.login',
      targetType: 'member',
      targetId: resolved.memberId,
      reason: 'Member portal sign-in',
    });
    return sessionResult(resolved, tokens);
  }

  async refresh(refreshToken: string): Promise<MemberIssuedTokens> {
    const tokens = await this.sessions.refresh(refreshToken);
    const session = await this.sessions.authenticate(tokens.accessToken);
    const resolved = session ? await this.resolveByUser(session.userId) : null;
    if (!resolved || resolved.memberId !== session?.memberId) {
      await this.sessions.revokeAllForUser(session?.userId ?? 'unknown');
      throw new UnauthorizedException({
        code: 'MEMBER_ACCOUNT_INACTIVE',
        message: 'This member portal account is no longer active',
      });
    }
    return tokens;
  }

  async logout(accessToken?: string, refreshToken?: string): Promise<void> {
    if (accessToken) await this.sessions.revokeAccessToken(accessToken);
    if (refreshToken) await this.sessions.revokeRefreshToken(refreshToken);
  }

  async me(userId: string, memberId: string, organizationId: string): Promise<Omit<MemberAuthResult, 'tokens'>> {
    const resolved = await this.resolveByUser(userId);
    if (!resolved || resolved.memberId !== memberId || resolved.organizationId !== organizationId) {
      throw new UnauthorizedException('Member portal session is no longer valid');
    }
    return {
      user: { id: resolved.userId, name: resolved.name, email: resolved.email },
      member: { id: resolved.memberId, memberCode: resolved.memberCode, name: resolved.name },
      organization: {
        id: resolved.organizationId,
        name: resolved.organizationName,
        slug: resolved.organizationSlug,
        status: resolved.organizationStatus,
        theme: resolved.organizationTheme,
      },
    };
  }

  // --- Member OTP / Google authentication --------------------------------------

  async requestOtp(
    dto: AuthOtpRequestDto,
    ip?: string,
    requestId?: string,
  ): Promise<PublicOtpChallenge> {
    assertAudience(dto.audience, 'MEMBER');
    if (dto.purpose === 'WHATSAPP_LOGIN' && dto.channel !== 'WHATSAPP') {
      throw new BadRequestException({
        code: 'OTP_CHANNEL_MISMATCH',
        message: 'WhatsApp sign-in requires the WhatsApp channel',
      });
    }
    if (
      (dto.purpose === 'PASSWORDLESS_LOGIN' ||
        dto.purpose === 'PASSWORD_RECOVERY' ||
        dto.purpose === 'EMAIL_VERIFICATION') &&
      dto.channel !== 'EMAIL'
    ) {
      throw new BadRequestException({
        code: 'OTP_CHANNEL_MISMATCH',
        message: 'This recovery or sign-in flow requires the email channel',
      });
    }
    if (dto.purpose === 'WHATSAPP_VERIFICATION' && dto.channel !== 'WHATSAPP') {
      throw new BadRequestException({
        code: 'OTP_CHANNEL_MISMATCH',
        message: 'WhatsApp verification requires the WhatsApp channel',
      });
    }
    const contact = contactForDto(dto);
    if (dto.purpose === 'WHATSAPP_LOGIN') await this.assertVerifiedWhatsappMember(contact);

    const challenge = await this.otp.request({
      purpose: mapOtpPurpose(dto.purpose),
      channel: dto.channel,
      audience: mapOtpAudience(dto.audience),
      contact,
      ...(ip !== undefined ? { ip } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return toPublicChallenge(challenge, this.config);
  }

  async resendOtp(
    dto: AuthOtpResendDto,
    ip?: string,
    requestId?: string,
  ): Promise<PublicOtpChallenge> {
    return toPublicChallenge(await this.otp.resend(dto.challengeId, ip, requestId), this.config);
  }

  async verifyOtp(
    dto: AuthOtpVerifyDto,
    ip?: string,
    requestId?: string,
  ): Promise<MemberOtpVerifyResult> {
    if (!dto.code) {
      throw new BadRequestException({
        code: 'OTP_CODE_REQUIRED',
        message: 'A verification code is required',
      });
    }
    const verified = await this.otp.verify(dto.challengeId, dto.code, ip, requestId);
    if (verified.audience !== 'MEMBER') {
      throw new BadRequestException({
        code: 'OTP_AUDIENCE_MISMATCH',
        message: 'This code belongs to a different sign-in audience',
      });
    }

    if (verified.purpose === 'PASSWORD_RESET') {
      if (!verified.userId) throw this.invalidOtpRecipient();
      return {
        verified: true,
        purpose: 'PASSWORD_RESET',
        accepted: true,
        resetToken: await this.issueResetToken(verified.userId),
      };
    }

    if (verified.purpose === 'LOGIN') {
      if (!verified.userId || !verified.memberId) throw this.invalidOtpRecipient();
      if (verified.channel === 'WHATSAPP') {
        await this.assertVerifiedWhatsappMember(verified.contact);
      }
      const resolved = await this.resolveByUser(verified.userId);
      if (!resolved || resolved.memberId !== verified.memberId) {
        throw new UnauthorizedException({
          code: 'MEMBER_ACCOUNT_INACTIVE',
          message: 'This account is not linked to an active membership record',
        });
      }
      const tokens = await this.sessions.issue(
        verified.userId,
        resolved.memberId,
        resolved.organizationId,
      );
      await this.prisma.user.update({
        where: { id: verified.userId },
        data: { lastLoginAt: new Date() },
      });
      await this.audit.write({
        organizationId: resolved.organizationId,
        actorType: 'USER',
        actorId: verified.userId,
        action: 'member.auth.otp_login',
        targetType: 'member',
        targetId: resolved.memberId,
        reason: 'Member portal OTP sign-in',
        ...(requestId !== undefined ? { requestId } : {}),
      });
      return { verified: true, purpose: 'LOGIN', ...sessionResult(resolved, tokens) };
    }

    if (!verified.memberId || !verified.organizationId) throw this.invalidOtpRecipient();
    const actorUserId = verified.userId ?? (await this.memberActor(verified));
    if (!actorUserId) throw this.invalidOtpRecipient();

    if (verified.purpose === 'EMAIL_VERIFICATION') {
      await this.otp.markMemberEmailVerified(verified.memberId, verified.organizationId, actorUserId);
    } else if (verified.purpose === 'WHATSAPP_VERIFICATION') {
      await this.otp.markMemberWhatsAppVerified(
        verified.memberId,
        verified.organizationId,
        actorUserId,
        verified.contact,
      );
    } else {
      throw new BadRequestException({
        code: 'OTP_PURPOSE_MISMATCH',
        message: 'This code cannot be used on this route',
      });
    }
    return { verified: true, purpose: verified.purpose };
  }

  async resetPassword(
    dto: PasswordResetWithOtpDto,
    requestId?: string,
  ): Promise<{ accepted: true }> {
    let userId: string;
    let hash: string;
    if (dto.challengeId) {
      if (!dto.code) {
        throw new BadRequestException({
          code: 'OTP_CODE_REQUIRED',
          message: 'A verification code is required with this challenge',
        });
      }
      const verified = await this.otp.verify(dto.challengeId, dto.code);
      if (verified.purpose !== 'PASSWORD_RESET' || verified.audience !== 'MEMBER' || !verified.userId) {
        throw new BadRequestException({
          code: 'OTP_PURPOSE_MISMATCH',
          message: 'This code was not issued for a password reset',
        });
      }
      userId = verified.userId;
      hash = tokenHash(randomToken());
    } else {
      if (!dto.token) {
        throw new BadRequestException({
          code: 'RESET_CREDENTIAL_REQUIRED',
          message: 'A reset token or a verified code is required',
        });
      }
      hash = tokenHash(dto.token);
      const storedUserId = await this.redis.client.get(memberResetKey(hash));
      if (!storedUserId) throw new BadRequestException('Reset token is invalid or expired');
      const currentHash = await this.redis.client.get(memberResetUserKey(storedUserId));
      if (!currentHash || !safeEqual(currentHash, hash)) {
        throw new BadRequestException('Reset token is invalid or expired');
      }
      userId = storedUserId;
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash: await this.passwords.hash(dto.password) },
    });
    await this.sessions.revokeAllForUser(userId);
    await this.redis.client.del(memberResetKey(hash), memberResetUserKey(userId));
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'member.auth.password_reset',
      reason: 'Member password reset completed',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { accepted: true };
  }

  async googleStart(dto: GoogleStartDto, requestId?: string): Promise<{ authorizationUrl: string }> {
    return this.auth.startGoogle({ ...dto, audience: 'MEMBER' }, requestId);
  }

  async googleCallback(
    code: string,
    state: string,
    requestId?: string,
  ): Promise<GoogleCallbackResult> {
    return this.auth.handleGoogleCallback(code, state, requestId);
  }

  private async issueResetToken(userId: string): Promise<string> {
    const token = randomToken();
    const hash = tokenHash(token);
    await this.redis.client.set(memberResetKey(hash), userId, 'EX', RESET_TTL_SECONDS);
    await this.redis.client.set(memberResetUserKey(userId), hash, 'EX', RESET_TTL_SECONDS);
    return token;
  }

  private async assertVerifiedWhatsappMember(contact: string): Promise<void> {
    const number = normalizeWhatsappNumber(contact);
    const member = await withPlatformContext(this.prisma, async (tx) =>
      tx.member.findFirst({
        where: {
          whatsappNumber: number,
          whatsappVerifiedAt: { not: null },
          status: 'ACTIVE',
          deletedAt: null,
        },
        select: { id: true },
      }),
    );
    if (!member) {
      throw new ForbiddenException({
        code: 'WHATSAPP_NUMBER_NOT_VERIFIED',
        message: 'This WhatsApp number is not linked to a verified member account',
      });
    }
  }

  private async memberActor(verified: OtpVerificationResult): Promise<string | null> {
    return withPlatformContext(this.prisma, async (tx) => {
      const member = await tx.member.findFirst({
        where: { id: verified.memberId!, organizationId: verified.organizationId! },
        select: { userId: true },
      });
      return member?.userId ?? null;
    });
  }

  private invalidOtpRecipient(): BadRequestException {
    return new BadRequestException({
      code: 'OTP_INVALID',
      message: 'Verification code is invalid or expired',
    });
  }

  private invalidInvitation(): never {
    throw new BadRequestException({
      code: 'MEMBER_INVITATION_INVALID',
      message: 'Member invitation is invalid, used or expired',
    });
  }

  /** Resolves the single active member record linked to a portal user. */
  async resolveByUser(userId: string): Promise<ResolvedMember | null> {
    const organizations = await this.tenants.listMemberships(userId);
    for (const organization of organizations) {
      const found = await withTenantTransaction(
        this.prisma,
        { organizationId: organization.organizationId, userId },
        async (tx) => {
          const member = await tx.member.findFirst({
            where: {
              userId,
              organizationId: organization.organizationId,
              deletedAt: null,
              status: 'ACTIVE',
            },
            select: { id: true, memberCode: true, name: true, email: true },
          });
          if (!member) return null;
          const user = await tx.user.findFirst({
            where: { id: userId, status: 'ACTIVE' },
            select: { email: true },
          });
          const settings = await tx.organizationSettings.findUnique({
            where: { organizationId: organization.organizationId },
            select: { settingsJson: true },
          });
          const settingsJson =
            settings?.settingsJson &&
            typeof settings.settingsJson === 'object' &&
            !Array.isArray(settings.settingsJson)
              ? (settings.settingsJson as { theme?: unknown })
              : {};
          return {
            userId,
            memberId: member.id,
            organizationId: organization.organizationId,
            organizationName: organization.organizationName,
            organizationSlug: organization.slug,
            organizationStatus: organization.status,
            memberCode: member.memberCode,
            name: member.name,
            email: member.email ?? user?.email ?? '',
            organizationTheme:
              settingsJson.theme &&
              typeof settingsJson.theme === 'object' &&
              !Array.isArray(settingsJson.theme)
                ? (settingsJson.theme as Record<string, string>)
                : {},
          } satisfies ResolvedMember;
        },
      );
      if (found) return found;
    }
    return null;
  }
}

const emailOf = (invitation: { email: string }): string => invitation.email;

const maskEmail = (email: string): string => email.replace(/^(.).*@/, '$1***@');

const sessionResult = (
  resolved: ResolvedMember,
  tokens: MemberIssuedTokens,
): MemberAuthResult => ({
  user: { id: resolved.userId, name: resolved.name, email: resolved.email },
  member: { id: resolved.memberId, memberCode: resolved.memberCode, name: resolved.name },
  organization: {
    id: resolved.organizationId,
    name: resolved.organizationName,
    slug: resolved.organizationSlug,
    status: resolved.organizationStatus,
    theme: resolved.organizationTheme,
  },
  tokens,
});
