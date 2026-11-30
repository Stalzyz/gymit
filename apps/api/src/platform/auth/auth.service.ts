import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { assertPasswordLoginEnabled } from '../access-control/password-login.guard';
import { randomUUID } from 'node:crypto';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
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
import type {
  DisableUserMfaDto,
  EnableUserMfaDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  SwitchOrganizationDto,
} from './auth.dto';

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
  ) {
    this.dummyHash = this.passwords.hash(randomToken());
  }

  async register(dto: RegisterDto, requestId?: string): Promise<AuthResult> {
    const email = normalizeEmail(dto.email);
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

    const tokenSelection = { organizationId: organization.organizationId };
    const tokens = await this.sessions.issue(userId, tokenSelection);
    await this.audit.write({
      organizationId: organization.organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'auth.registered',
      reason: 'Owner registration',
      ...(requestId !== undefined ? { requestId } : {}),
    });

    return {
      user: { id: userId, name: dto.name, email },
      organizations: [organization],
      tokens,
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

  async resetPassword(dto: ResetPasswordDto): Promise<{ accepted: true }> {
    const hash = tokenHash(dto.token);
    const userId = await this.redis.client.get(resetKey(hash));
    if (!userId) throw new BadRequestException('Reset token is invalid or expired');
    const currentHash = await this.redis.client.get(resetUserKey(userId));
    if (!currentHash || !safeEqual(currentHash, hash)) {
      throw new BadRequestException('Reset token is invalid or expired');
    }

    const passwordHash = await this.passwords.hash(dto.password);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.sessions.revokeAllForUser(userId);
    await this.redis.client.del(resetKey(hash), resetUserKey(userId));
    await this.audit.write({
      actorType: 'USER',
      actorId: userId,
      action: 'auth.password_reset',
      reason: 'Password reset completed',
    });
    return { accepted: true };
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
