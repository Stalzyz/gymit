import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { assertPasswordLoginEnabled } from '../access-control/password-login.guard';
import { randomUUID } from 'node:crypto';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { withPlatformContext } from '../database/tenant-transaction';
import { RedisService } from '../cache/redis.service';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { MfaService } from '../platform-auth/mfa.service';
import {
  TenantContextService,
  type MembershipSummary,
} from '../tenant/tenant-context.service';
import { OrganizationsService } from '../../modules/organizations/organizations.service';
import { normalizeEmail, randomToken, tokenHash, safeEqual } from './auth.tokens';
import { PasswordService } from './password.service';
import { RateLimitService } from './rate-limit.service';
import { SessionService, type IssuedTokens, type SessionSelection } from './session.service';
import { MemberSessionService } from './member-session.service';
import { GoogleAuthService } from './google-auth.service';
import { OtpService, type OtpVerificationResult } from './otp.service';
import { normalizeWhatsappNumber, WhatsAppAuthClient } from './whatsapp-auth.client';
import {
  assertAudience,
  contactForDto,
  mapGooglePurpose,
  mapOtpAudience,
  mapOtpPurpose,
  readGoogleStateMeta,
  storeGoogleStateMeta,
  toPublicChallenge,
  type PublicOtpChallenge,
} from './otp.contract';
import type {
  DisableUserMfaDto,
  EnableUserMfaDto,
  ForgotPasswordDto,
  LoginDto,
  SwitchOrganizationDto,
} from './auth.dto';
import type {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  ExternalAuthAudience,
  GoogleStartDto,
  PasswordResetWithOtpDto,
  RegisterWithVerificationDto,
} from './otp.dto';

const RESET_TTL_SECONDS = 30 * 60;
const LOGIN_WINDOW_SECONDS = 15 * 60;
/** Beyond this many failed attempts in the window, login answers 429 RATE_LIMITED. */
export const MAX_LOGIN_ATTEMPTS = 10;

const resetKey = (hash: string): string => `pwd-reset:${hash}`;
const resetUserKey = (userId: string): string => `pwd-reset:user:${userId}`;

export interface AuthResult {
  user: { id: string; name: string; email: string };
  organizations: MembershipSummary[];
  tokens: IssuedTokens;
}

export interface RegistrationResult extends Omit<AuthResult, 'tokens'> {
  verification: PublicOtpChallenge & { channel: 'EMAIL' };
  whatsappVerification:
    | { skipped: true }
    | (PublicOtpChallenge & { skipped: false; channel: 'WHATSAPP' });
}

export type StaffOtpVerifyResult =
  | { verified: true; purpose: 'EMAIL_VERIFICATION' | 'WHATSAPP_VERIFICATION' }
  | { verified: true; purpose: 'LOGIN'; user: AuthResult['user']; organizations: MembershipSummary[]; tokens: IssuedTokens }
  | { verified: true; purpose: 'PASSWORD_RESET'; accepted: true; resetToken: string };

export interface GoogleCallbackResult {
  /** Absolute URL to redirect the browser to after the server-side exchange. */
  redirectTo: string;
  audience: ExternalAuthAudience;
  user?: AuthResult['user'];
  organizations?: MembershipSummary[];
  tokens?: IssuedTokens;
  member?: { memberId: string; organizationId: string };
  memberTokens?: IssuedTokens;
}

@Injectable()
export class AuthService {
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionService,
    private readonly rateLimit: RateLimitService,
    private readonly tenants: TenantContextService,
    private readonly organizations: OrganizationsService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly mfa: MfaService,
    private readonly otp: OtpService,
    private readonly google: GoogleAuthService,
    private readonly whatsappAuth: WhatsAppAuthClient,
    private readonly memberSessions: MemberSessionService,
  ) {
    this.dummyHash = this.passwords.hash(randomToken());
  }

  /**
   * Provisioning always happens first. Email verification is requested after the
   * tenant exists, and no session cookie is usable until that code is verified.
   * WhatsApp is strictly best-effort: an absent/skipped/failing provider never
   * blocks the registration.
   */
  async register(dto: RegisterWithVerificationDto, requestId?: string): Promise<RegistrationResult> {
    const email = normalizeEmail(dto.email);
    const whatsappNumber = dto.whatsappNumber
      ? normalizeWhatsappNumber(dto.whatsappNumber)
      : undefined;
    await this.assertIdentityAvailable(email, dto.phone);
    const passwordHash = await this.passwords.hash(dto.password);
    const userId = randomUUID();

    await this.prisma.user.create({
      data: {
        id: userId,
        name: dto.name,
        email,
        passwordHash,
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(whatsappNumber !== undefined ? { whatsappNumber } : {}),
        // Legacy rows were backfilled by the migration; new rows start unverified.
        emailVerifiedAt: null,
        status: 'ACTIVE',
      },
    });

    let organization: MembershipSummary;
    try {
      organization = await this.organizations.provision(userId, {
        name: dto.organizationName,
      });
    } catch (error) {
      // Do not leave an orphan identity if provisioning fails.
      await this.prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
      throw error;
    }

    const verification = toPublicChallenge(
      await this.otp.request({
        purpose: 'EMAIL_VERIFICATION',
        channel: 'EMAIL',
        audience: 'USER',
        contact: email,
        userId,
        requestId,
      }),
      this.config,
    );

    let whatsappVerification: RegistrationResult['whatsappVerification'] = { skipped: true };
    if (whatsappNumber && !dto.skipWhatsappVerification && this.whatsappAuth.isConfigured()) {
      try {
        const challenge = await this.otp.request({
          purpose: 'WHATSAPP_VERIFICATION',
          channel: 'WHATSAPP',
          audience: 'USER',
          contact: whatsappNumber,
          userId,
          requestId,
        });
        whatsappVerification = {
          skipped: false,
          ...toPublicChallenge(challenge, this.config),
          channel: 'WHATSAPP',
        };
      } catch {
        // Provider or rate-limit failures must never roll back a provisioned tenant.
        whatsappVerification = { skipped: true };
      }
    }

    await this.audit.write({
      organizationId: organization.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'auth.registered',
      reason: 'Owner registration; email verification pending',
      ...(requestId !== undefined ? { requestId } : {}),
    });

    return {
      user: { id: userId, name: dto.name, email },
      organizations: [organization],
      verification: { ...verification, channel: 'EMAIL' },
      whatsappVerification,
    };
  }

  async login(dto: LoginDto, ip: string, requestId?: string): Promise<AuthResult> {
    const email = normalizeEmail(dto.email);
    const rateKey = `auth:login:${tokenHash(email)}:${ip}`;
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
    if (!user.emailVerifiedAt) {
      throw new ForbiddenException({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        message: 'Please verify your email before signing in. Check your inbox for the code.',
      });
    }
    if (user.mfaEnabled && !(await this.verifySecondFactor(user.id, user.mfaSecretEncrypted, dto))) {
      throw new UnauthorizedException({
        code: 'SECOND_FACTOR_REQUIRED',
        message: 'A valid authenticator code or recovery code is required',
      });
    }
    await this.rateLimit.clear(rateKey);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const organizations = await this.tenants.listMemberships(user.id);
    const tokenSelection: SessionSelection = organizations[0]
      ? { organizationId: organizations[0].organizationId }
      : {};
    const tokens = await this.sessions.issue(user.id, tokenSelection);
    await this.audit.write({
      actorType: 'USER',
      actorId: user.id,
      action: 'auth.login',
      reason: 'User sign-in',
      ...(organizations[0] !== undefined
        ? { organizationId: organizations[0].organizationId }
        : {}),
      ...(requestId !== undefined ? { requestId } : {}),
    });

    return {
      user: { id: user.id, name: user.name, email: user.email },
      organizations,
      tokens,
    };
  }

  async refresh(refreshToken: string, selection?: SessionSelection): Promise<IssuedTokens> {
    return this.sessions.refresh(refreshToken, selection);
  }

  async logout(accessToken: string, refreshToken?: string): Promise<void> {
    // A stale/expired access cookie must never prevent revoking a live refresh.
    if (accessToken) await this.sessions.revokeAccessToken(accessToken);
    if (refreshToken) await this.sessions.revokeRefreshToken(refreshToken);
  }

  async logoutAll(userId: string, requestId?: string): Promise<void> {
    await this.sessions.revokeAllForUser(userId);
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.logout_all',
      reason: 'Self-service sign-out from all devices',
      ...(requestId !== undefined ? { requestId } : {}),
    });
  }

  async me(userId: string): Promise<{
    user: { id: string; name: string; email: string };
    organizations: MembershipSummary[];
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    if (!user) throw new UnauthorizedException('Unknown user');
    return { user, organizations: await this.tenants.listMemberships(userId) };
  }

  async switchOrganization(
    userId: string,
    accessToken: string,
    dto: SwitchOrganizationDto,
  ): Promise<{ organizationId: string; outletId?: string }> {
    const membership = await this.tenants.validateMembership(userId, dto.organizationId);
    if (!membership) {
      throw new BadRequestException({
        code: 'TENANT_ACCESS_DENIED',
        message: 'You do not have access to this organization',
      });
    }
    const outlet = await this.tenants.resolveOutletAccess(userId, dto.organizationId, dto.outletId);
    const selection: SessionSelection = { organizationId: dto.organizationId };
    if (outlet.outletId !== undefined) selection.outletId = outlet.outletId;
    await this.sessions.updateSelection(accessToken, selection);
    return {
      organizationId: dto.organizationId,
      ...(outlet.outletId !== undefined ? { outletId: outlet.outletId } : {}),
    };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ accepted: true }> {
    assertPasswordLoginEnabled(this.config);
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user) {
      const token = randomToken();
      const hash = tokenHash(token);
      await this.redis.client.set(resetKey(hash), user.id, 'EX', RESET_TTL_SECONDS);
      await this.redis.client.set(resetUserKey(user.id), hash, 'EX', RESET_TTL_SECONDS);
      const url = `${this.config.values.WEB_BASE_URL}/reset-password?token=${encodeURIComponent(token)}`;
      await this.mail.sendPasswordReset(user.email, url);
    }
    return { accepted: true };
  }

  /** Staff reset accepts the emailed token or an OTP challenge verified earlier. */
  async resetPassword(dto: PasswordResetWithOtpDto, requestId?: string): Promise<{ accepted: true }> {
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
      if (verified.purpose !== 'PASSWORD_RESET' || verified.audience !== 'USER' || !verified.userId) {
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
      const storedUserId = await this.redis.client.get(resetKey(hash));
      if (!storedUserId) throw new BadRequestException('Reset token is invalid or expired');
      const currentHash = await this.redis.client.get(resetUserKey(storedUserId));
      if (!currentHash || !safeEqual(currentHash, hash)) {
        throw new BadRequestException('Reset token is invalid or expired');
      }
      userId = storedUserId;
    }

    const passwordHash = await this.passwords.hash(dto.password);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.sessions.revokeAllForUser(userId);
    await this.redis.client.del(resetKey(hash), resetUserKey(userId));
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.password_reset',
      reason: dto.challengeId ? 'Password reset completed with OTP' : 'Password reset completed',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { accepted: true };
  }

  /** Creates a single-use reset token backed by the same Redis keys as email links. */
  private async issueResetToken(userId: string): Promise<string> {
    const token = randomToken();
    const hash = tokenHash(token);
    await this.redis.client.set(resetKey(hash), userId, 'EX', RESET_TTL_SECONDS);
    await this.redis.client.set(resetUserKey(userId), hash, 'EX', RESET_TTL_SECONDS);
    return token;
  }

  // --- OTP and Google sign-in --------------------------------------------------

  async requestOtp(
    dto: AuthOtpRequestDto,
    ip?: string,
    requestId?: string,
  ): Promise<PublicOtpChallenge> {
    assertAudience(dto.audience, ['STAFF', 'PLATFORM']);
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
        message: 'This flow requires the email channel',
      });
    }
    if (dto.purpose === 'WHATSAPP_VERIFICATION' && dto.channel !== 'WHATSAPP') {
      throw new BadRequestException({
        code: 'OTP_CHANNEL_MISMATCH',
        message: 'WhatsApp verification requires the WhatsApp channel',
      });
    }
    const challenge = await this.otp.request({
      purpose: mapOtpPurpose(dto.purpose),
      channel: dto.channel,
      audience: mapOtpAudience(dto.audience),
      contact: contactForDto(dto),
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
    const challenge = await this.otp.resend(
      dto.challengeId,
      ip,
      requestId,
    );
    return toPublicChallenge(challenge, this.config);
  }

  async verifyOtp(
    dto: AuthOtpVerifyDto,
    ip?: string,
    requestId?: string,
  ): Promise<StaffOtpVerifyResult> {
    if (!dto.code) {
      throw new BadRequestException({
        code: 'OTP_CODE_REQUIRED',
        message: 'A verification code is required',
      });
    }
    const verified = await this.otp.verify(dto.challengeId, dto.code, ip, requestId);
    if (verified.audience !== 'USER') {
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
      if (!verified.userId) throw this.invalidOtpRecipient();
      if (verified.channel === 'WHATSAPP') await this.assertVerifiedWhatsappUser(verified);
      const session = await this.issueStaffSession(verified.userId, requestId);
      return { verified: true, purpose: 'LOGIN', ...session };
    }

    if (!verified.userId) throw this.invalidOtpRecipient();
    if (verified.purpose === 'EMAIL_VERIFICATION') {
      await this.otp.markUserEmailVerified(verified.userId);
    } else if (verified.purpose === 'WHATSAPP_VERIFICATION') {
      await this.otp.markUserWhatsAppVerified(verified.userId, verified.contact);
    } else {
      throw new BadRequestException({
        code: 'OTP_PURPOSE_MISMATCH',
        message: 'This code cannot be used on this route',
      });
    }
    return { verified: true, purpose: verified.purpose };
  }

  /** Returns a URL only; the browser never sends an ID token. */
  async startGoogle(dto: GoogleStartDto, requestId?: string): Promise<{ authorizationUrl: string }> {
    const authorizationUrl = await this.google.buildAuthorizationUrl({
      purpose: mapGooglePurpose(dto.purpose),
      audience: mapOtpAudience(dto.audience),
      ...(requestId !== undefined ? { requestId } : {}),
    });
    const state = new URL(authorizationUrl).searchParams.get('state');
    if (!state) {
      throw new BadRequestException({
        code: 'GOOGLE_STATE_MISSING',
        message: 'Google authorization state could not be created',
      });
    }
    await storeGoogleStateMeta(this.redis, state, { audience: dto.audience, purpose: dto.purpose });
    return { authorizationUrl };
  }

  /**
   * Exchanges the authorization code on the server. A failed exchange never
   * raises a provider detail to the browser: it redirects with an opaque status.
   */
  async handleGoogleCallback(
    code: string,
    state: string,
    requestId?: string,
  ): Promise<GoogleCallbackResult> {
    const meta = await readGoogleStateMeta(this.redis, state);
    const failed = (audience: ExternalAuthAudience = 'STAFF'): GoogleCallbackResult => ({
      redirectTo: this.googleRedirect(audience, false),
      audience,
    });
    if (!meta) return failed();

    let profile;
    try {
      profile = await this.google.exchangeCode(code, state);
    } catch {
      return failed(meta.audience);
    }
    if (!profile.emailVerified) return failed(meta.audience);

    const user = await this.prisma.user.findUnique({
      where: { email: profile.email },
      select: { id: true, name: true, email: true, status: true, googleSubject: true },
    });
    if (!user || user.status !== 'ACTIVE') return failed(meta.audience);
    if (user.googleSubject && user.googleSubject !== profile.subject) return failed(meta.audience);

    try {
      // Never auto-create a tenant: an account with the same verified email must exist.
      if (!user.googleSubject) {
        await this.otp.linkGoogleIdentity(user.id, profile.subject, true);
      }
      if (meta.audience === 'MEMBER') {
        const member = await this.findMemberByUser(user.id);
        if (!member) return failed(meta.audience);
        const memberTokens = await this.memberSessions.issue(
          user.id,
          member.memberId,
          member.organizationId,
        );
        await this.audit.write({
          organizationId: member.organizationId,
          actorType: 'USER',
          actorId: user.id,
          action: 'member.auth.google_login',
          targetType: 'member',
          targetId: member.memberId,
          reason: 'Member Google sign-in',
          ...(requestId !== undefined ? { requestId } : {}),
        });
        return {
          redirectTo: this.googleRedirect('MEMBER', true),
          audience: 'MEMBER',
          user: { id: user.id, name: user.name, email: user.email },
          member: member,
          memberTokens,
        };
      }
      const session = await this.issueStaffSession(
        user.id,
        requestId,
        'Google sign-in',
        'auth.google_login',
      );
      return {
        redirectTo: this.googleRedirect(meta.audience, true),
        audience: meta.audience,
        ...session,
      };
    } catch {
      return failed(meta.audience);
    }
  }

  private googleRedirect(audience: ExternalAuthAudience, ok: boolean): string {
    const base =
      audience === 'MEMBER' ? this.config.values.MEMBER_WEB_BASE_URL : this.config.values.WEB_BASE_URL;
    const url = new URL(base);
    url.searchParams.set('auth', ok ? 'ok' : 'failed');
    return url.toString();
  }

  private async findMemberByUser(userId: string): Promise<{ memberId: string; organizationId: string } | null> {
    return withPlatformContext(this.prisma, async (tx) => {
      const member = await tx.member.findFirst({
        where: { userId, status: 'ACTIVE', deletedAt: null },
        select: { id: true, organizationId: true },
      });
      return member ? { memberId: member.id, organizationId: member.organizationId } : null;
    });
  }

  private invalidOtpRecipient(): BadRequestException {
    return new BadRequestException({
      code: 'OTP_INVALID',
      message: 'Verification code is invalid or expired',
    });
  }

  private async assertVerifiedWhatsappUser(verified: OtpVerificationResult): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: verified.userId! },
      select: { whatsappNumber: true, whatsappVerifiedAt: true },
    });
    if (!user?.whatsappVerifiedAt || user.whatsappNumber !== verified.contact) {
      throw new ForbiddenException({
        code: 'WHATSAPP_NUMBER_NOT_VERIFIED',
        message: 'Verify this WhatsApp number before signing in with it',
      });
    }
  }

  private async issueStaffSession(
    userId: string,
    requestId?: string,
    reason = 'OTP sign-in',
    action: 'auth.login' | 'auth.google_login' = 'auth.login',
  ): Promise<{ user: AuthResult['user']; organizations: MembershipSummary[]; tokens: IssuedTokens }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, status: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Account is not active');
    }
    const organizations = await this.tenants.listMemberships(userId);
    const selection: SessionSelection = organizations[0]
      ? { organizationId: organizations[0].organizationId }
      : {};
    const tokens = await this.sessions.issue(userId, selection);
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action,
      reason,
      ...(organizations[0] !== undefined ? { organizationId: organizations[0].organizationId } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return {
      user: { id: user.id, name: user.name, email: user.email },
      organizations,
      tokens,
    };
  }

  /** Optional owner/staff MFA enrollment. Platform Super Admin MFA is mandatory and separate. */
  async setupMfa(userId: string): Promise<{ secret: string; uri: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) throw new UnauthorizedException('Unknown user');
    const secret = this.mfa.generateSecret();
    await this.prisma.user.update({
      where: { id: userId },
      data: { mfaSecretEncrypted: this.mfa.encrypt(secret), mfaEnabled: false },
    });
    return { secret, uri: this.mfa.provisioningUri(user.email, secret, 'GYMIT') };
  }

  async enableMfa(
    userId: string,
    dto: EnableUserMfaDto,
    requestId?: string,
  ): Promise<{ recoveryCodes: string[] }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaSecretEncrypted: true },
    });
    if (!user?.mfaSecretEncrypted || !(await this.mfa.verify(this.mfa.decrypt(user.mfaSecretEncrypted), dto.code))) {
      throw new BadRequestException('Invalid authenticator code');
    }
    const recoveryCodes = this.mfa.generateRecoveryCodes();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } }),
      this.prisma.userRecoveryCode.deleteMany({ where: { userId, usedAt: null } }),
      this.prisma.userRecoveryCode.createMany({
        data: recoveryCodes.map((code) => ({
          userId,
          codeHash: this.mfa.hashRecoveryCode(code),
        })),
      }),
    ]);
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.mfa.enabled',
      reason: 'Optional user MFA enabled',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { recoveryCodes };
  }

  async disableMfa(
    userId: string,
    dto: DisableUserMfaDto,
    requestId?: string,
  ): Promise<{ disabled: true }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaSecretEncrypted: true },
    });
    if (!user?.mfaSecretEncrypted || !(await this.mfa.verify(this.mfa.decrypt(user.mfaSecretEncrypted), dto.code))) {
      throw new BadRequestException('Invalid authenticator code');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { mfaEnabled: false, mfaSecretEncrypted: null },
      }),
      this.prisma.userRecoveryCode.deleteMany({ where: { userId } }),
    ]);
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.mfa.disabled',
      reason: 'Optional user MFA disabled',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { disabled: true };
  }

  private async verifySecondFactor(
    userId: string,
    encryptedSecret: string | null,
    dto: LoginDto,
  ): Promise<boolean> {
    if (dto.code && encryptedSecret) {
      return this.mfa.verify(this.mfa.decrypt(encryptedSecret), dto.code);
    }
    if (dto.recoveryCode) {
      const record = await this.prisma.userRecoveryCode.findUnique({
        where: { codeHash: this.mfa.hashRecoveryCode(dto.recoveryCode) },
      });
      if (!record || record.usedAt || record.userId !== userId) return false;
      await this.prisma.userRecoveryCode.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      return true;
    }
    return false;
  }

  private async assertIdentityAvailable(email: string, phone?: string): Promise<void> {
    const clauses: Record<string, unknown>[] = [{ email }];
    if (phone !== undefined) clauses.push({ phone });
    const existing = await this.prisma.user.findFirst({ where: { OR: clauses } });
    if (existing) throw new ConflictException('Email or phone is already registered');
  }
}
