import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PERMISSIONS, type KnownPermission } from '@gym-saas/permissions';
import type { PermissionKey } from '@gym-saas/types';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { PasswordService } from '../auth/password.service';
import { normalizeEmail, randomToken, safeEqual, tokenHash } from '../auth/auth.tokens';
import { OtpService } from '../auth/otp.service';
import {
  assertAudience,
  contactForDto,
  mapOtpAudience,
  mapOtpPurpose,
  toPublicChallenge,
  type PublicOtpChallenge,
} from '../auth/otp.contract';
import type {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  PasswordResetWithOtpDto,
} from '../auth/otp.dto';
import { RedisService } from '../cache/redis.service';
import { AppConfigService } from '../config/config.service';
import { AuditService } from '../audit/audit.service';
import { MfaService } from './mfa.service';
import { PlatformSessionService } from './platform-session.service';
import type { PlatformIdentity } from '../access-control/request.types';

const PLATFORM_PERMISSIONS = PERMISSIONS.filter((key) => key.startsWith('platform.'));
const RESET_TTL_SECONDS = 30 * 60;
const FIRST_FACTOR_TTL_SECONDS = 5 * 60;

/** Scoped OTP instance wired by PlatformModule to the platform identity store. */
export const PLATFORM_OTP_SERVICE = Symbol('PLATFORM_OTP_SERVICE');

const resetKey = (hash: string): string => `platform:password-reset:${hash}`;
const resetUserKey = (id: string): string => `platform:password-reset:user:${id}`;
const firstFactorKey = (challengeId: string): string =>
  `platform:otp-first-factor:${tokenHash(challengeId)}`;

export type PlatformOtpVerifyResult =
  | { verified: true; purpose: 'EMAIL_VERIFICATION' }
  | { verified: true; purpose: 'PASSWORD_RESET'; accepted: true; resetToken: string }
  | { verified: true; purpose: 'LOGIN'; mfaRequired: true; challengeId: string }
  | { verified: true; purpose: 'LOGIN'; mfaRequired: false; token: string; identity: PlatformIdentity };

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: PlatformSessionService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
    @Inject(PLATFORM_OTP_SERVICE) private readonly otp: OtpService,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
  ) {}

  async authenticate(token: string): Promise<PlatformIdentity | null> {
    const platformUserId = await this.sessions.authenticate(token);
    if (!platformUserId) return null;
    const user = await this.prisma.platformUser.findUnique({
      where: { id: platformUserId },
      select: { id: true, email: true, role: true, mfaEnabled: true },
    });
    if (!user) return null;
    return {
      platformUserId: user.id,
      email: user.email,
      role: user.role,
      mfaEnabled: user.mfaEnabled,
      permissions: new Set<PermissionKey>(
        user.role === 'SUPER_ADMIN'
          ? PLATFORM_PERMISSIONS
          : ['platform.organizations.read', 'platform.audit.read'],
      ),
    };
  }

  async login(
    email: string,
    password: string,
    options: { code?: string; recoveryCode?: string; requestId?: string },
  ): Promise<{ token: string; identity: PlatformIdentity }> {
    const user = await this.prisma.platformUser.findUnique({
      where: { email: normalizeEmail(email) },
    });
    if (!user || !(await this.passwords.verify(user.passwordHash, password))) {
      throw new UnauthorizedException('Invalid platform credentials');
    }

    if (user.mfaEnabled) {
      const verified = await this.verifySecondFactor(user.id, user.mfaSecretEncrypted, options);
      if (!verified) throw new UnauthorizedException('Invalid second factor');
    }

    return this.issueSession(user.id, options.requestId, 'platform.login', 'Platform sign-in');
  }

  // --- OTP first factor; TOTP/recovery code remains mandatory ------------------

  async requestOtp(
    dto: AuthOtpRequestDto,
    ip?: string,
    requestId?: string,
  ): Promise<PublicOtpChallenge> {
    assertAudience(dto.audience, 'PLATFORM');
    if (dto.channel !== 'EMAIL') {
      throw new BadRequestException({
        code: 'OTP_CHANNEL_MISMATCH',
        message: 'Platform sign-in codes are sent by email only',
      });
    }
    const contact = contactForDto(dto);
    if (mapOtpPurpose(dto.purpose) === 'LOGIN') {
      const user = await this.prisma.platformUser.findUnique({
        where: { email: normalizeEmail(contact) },
        select: { mfaEnabled: true, mfaSecretEncrypted: true },
      });
      if (!user?.mfaEnabled || !user.mfaSecretEncrypted) {
        throw new ForbiddenException({
          code: 'MFA_REQUIRED',
          message: 'Platform sign-in requires an enrolled authenticator',
        });
      }
    }
    const challenge = await this.otp.request({
      purpose: mapOtpPurpose(dto.purpose),
      channel: 'EMAIL',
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
  ): Promise<PlatformOtpVerifyResult> {
    if (!dto.code) return this.completeFirstFactor(dto, requestId);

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
    if (verified.purpose === 'EMAIL_VERIFICATION') {
      if (!verified.userId) throw this.invalidOtpRecipient();
      await this.otp.markUserEmailVerified(verified.userId);
      return { verified: true, purpose: 'EMAIL_VERIFICATION' };
    }
    if (verified.purpose !== 'LOGIN' || !verified.userId) {
      throw new BadRequestException({
        code: 'OTP_PURPOSE_MISMATCH',
        message: 'This code cannot be used on this route',
      });
    }

    const user = await this.prisma.platformUser.findUnique({
      where: { id: verified.userId },
      select: { id: true, mfaEnabled: true, mfaSecretEncrypted: true },
    });
    if (!user?.mfaEnabled || !user.mfaSecretEncrypted) {
      throw new ForbiddenException({
        code: 'MFA_REQUIRED',
        message: 'Platform sign-in requires an enrolled authenticator',
      });
    }
    if (dto.mfaCode || dto.recoveryCode) {
      return this.completeMfa(user.id, user.mfaSecretEncrypted, dto, requestId);
    }
    await this.redis.client.set(
      firstFactorKey(dto.challengeId),
      user.id,
      'EX',
      FIRST_FACTOR_TTL_SECONDS,
    );
    return { verified: true, purpose: 'LOGIN', mfaRequired: true, challengeId: dto.challengeId };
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

    await this.prisma.platformUser.update({
      where: { id: userId },
      data: { passwordHash: await this.passwords.hash(dto.password) },
    });
    await this.redis.client.del(resetKey(hash), resetUserKey(userId));
    await this.audit.write({
      actorType: 'PLATFORM',
      actorId: userId,
      action: 'platform.password_reset',
      reason: 'Platform password reset completed',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { accepted: true };
  }

  private async completeFirstFactor(
    dto: AuthOtpVerifyDto,
    requestId?: string,
  ): Promise<PlatformOtpVerifyResult> {
    const platformUserId = await this.redis.client.getdel(firstFactorKey(dto.challengeId));
    if (!platformUserId) throw this.invalidOtpRecipient();
    if (!dto.mfaCode && !dto.recoveryCode) {
      throw new BadRequestException({
        code: 'MFA_REQUIRED',
        message: 'A valid authenticator or recovery code is required',
      });
    }
    const user = await this.prisma.platformUser.findUnique({
      where: { id: platformUserId },
      select: { mfaSecretEncrypted: true },
    });
    if (!user?.mfaSecretEncrypted) {
      throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'Platform MFA is not enrolled' });
    }
    return this.completeMfa(platformUserId, user.mfaSecretEncrypted, dto, requestId);
  }

  private async completeMfa(
    platformUserId: string,
    encryptedSecret: string,
    dto: AuthOtpVerifyDto,
    requestId?: string,
  ): Promise<PlatformOtpVerifyResult> {
    const valid = await this.verifySecondFactor(platformUserId, encryptedSecret, {
      ...(dto.mfaCode !== undefined ? { code: dto.mfaCode } : {}),
      ...(dto.recoveryCode !== undefined ? { recoveryCode: dto.recoveryCode } : {}),
    });
    if (!valid) throw new UnauthorizedException('Invalid second factor');
    return {
      verified: true,
      purpose: 'LOGIN',
      mfaRequired: false,
      ...(await this.issueSession(
        platformUserId,
        requestId,
        'platform.otp_login',
        'Platform OTP sign-in',
      )),
    };
  }

  private async issueResetToken(platformUserId: string): Promise<string> {
    const token = randomToken();
    const hash = tokenHash(token);
    await this.redis.client.set(resetKey(hash), platformUserId, 'EX', RESET_TTL_SECONDS);
    await this.redis.client.set(resetUserKey(platformUserId), hash, 'EX', RESET_TTL_SECONDS);
    return token;
  }

  private invalidOtpRecipient(): BadRequestException {
    return new BadRequestException({
      code: 'OTP_INVALID',
      message: 'Verification code is invalid or expired',
    });
  }

  private async issueSession(
    platformUserId: string,
    requestId?: string,
    action: 'platform.login' | 'platform.otp_login' = 'platform.login',
    reason = 'Platform sign-in',
  ): Promise<{ token: string; identity: PlatformIdentity }> {
    const token = await this.sessions.issue(platformUserId);
    const identity = await this.authenticate(token);
    if (!identity) throw new UnauthorizedException('Unable to establish platform session');
    await this.audit.write({
      actorType: 'PLATFORM',
      actorId: platformUserId,
      action,
      reason,
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return { token, identity };
  }

  async logout(token: string, requestId?: string): Promise<void> {
    const platformUserId = await this.sessions.authenticate(token);
    if (!platformUserId) throw new UnauthorizedException('Platform authentication required');
    await this.sessions.revoke(token);
    await this.audit.write({
      actorType: 'PLATFORM',
      actorId: platformUserId,
      action: 'platform.logout',
      reason: 'Platform sign-out',
      ...(requestId !== undefined ? { requestId } : {}),
    });
  }

  async setupMfa(platformUserId: string): Promise<{ secret: string; uri: string }> {
    const user = await this.prisma.platformUser.findUnique({
      where: { id: platformUserId },
      select: { email: true },
    });
    if (!user) throw new UnauthorizedException('Unknown platform user');
    const secret = this.mfa.generateSecret();
    await this.prisma.platformUser.update({
      where: { id: platformUserId },
      data: { mfaSecretEncrypted: this.mfa.encrypt(secret), mfaEnabled: false },
    });
    return { secret, uri: this.mfa.provisioningUri(user.email, secret) };
  }

  async enableMfa(platformUserId: string, code: string): Promise<{ recoveryCodes: string[] }> {
    const user = await this.prisma.platformUser.findUnique({
      where: { id: platformUserId },
      select: { mfaSecretEncrypted: true },
    });
    if (!user?.mfaSecretEncrypted || !(await this.mfa.verify(this.mfa.decrypt(user.mfaSecretEncrypted), code))) {
      throw new BadRequestException('Invalid authenticator code');
    }

    const recoveryCodes = this.mfa.generateRecoveryCodes();
    await this.prisma.$transaction([
      this.prisma.platformUser.update({
        where: { id: platformUserId },
        data: { mfaEnabled: true },
      }),
      this.prisma.platformRecoveryCode.deleteMany({ where: { platformUserId, usedAt: null } }),
      this.prisma.platformRecoveryCode.createMany({
        data: recoveryCodes.map((value) => ({
          platformUserId,
          codeHash: this.mfa.hashRecoveryCode(value),
        })),
      }),
    ]);
    return { recoveryCodes };
  }

  private async verifySecondFactor(
    platformUserId: string,
    encryptedSecret: string | null,
    options: { code?: string; recoveryCode?: string },
  ): Promise<boolean> {
    if (options.code && encryptedSecret) {
      return this.mfa.verify(this.mfa.decrypt(encryptedSecret), options.code);
    }
    if (options.recoveryCode) {
      const record = await this.prisma.platformRecoveryCode.findUnique({
        where: { codeHash: this.mfa.hashRecoveryCode(options.recoveryCode) },
      });
      if (!record || record.usedAt || record.platformUserId !== platformUserId) return false;
      await this.prisma.platformRecoveryCode.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      });
      return true;
    }
    return false;
  }
}

export const platformRolePermissions = (role: PlatformIdentity['role']): KnownPermission[] =>
  role === 'SUPER_ADMIN'
    ? PLATFORM_PERMISSIONS
    : ['platform.organizations.read', 'platform.audit.read'];
