import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PERMISSIONS, type KnownPermission } from '@gym-saas/permissions';
import type { PermissionKey } from '@gym-saas/types';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { PasswordService } from '../auth/password.service';
import { normalizeEmail } from '../auth/auth.tokens';
import { AuditService } from '../audit/audit.service';
import { MfaService } from './mfa.service';
import { PlatformSessionService } from './platform-session.service';
import type { PlatformIdentity } from '../access-control/request.types';

const PLATFORM_PERMISSIONS = PERMISSIONS.filter((key) => key.startsWith('platform.'));

@Injectable()
export class PlatformAuthService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: PlatformSessionService,
    private readonly mfa: MfaService,
    private readonly audit: AuditService,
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

    const token = await this.sessions.issue(user.id);
    const identity = await this.authenticate(token);
    if (!identity) throw new UnauthorizedException('Unable to establish platform session');

    await this.audit.write({
      actorType: 'PLATFORM',
      actorId: user.id,
      action: 'platform.login',
      reason: 'Platform sign-in',
      ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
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
