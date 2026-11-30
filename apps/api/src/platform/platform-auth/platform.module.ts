import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuditService } from '../audit/audit.service';
import { AuthModule } from '../auth/auth.module';
import { MailModule } from '../mail/mail.module';
import { MailService } from '../mail/mail.service';
import { OtpModule } from '../auth/otp.module';
import { normalizeEmail } from '../auth/auth.tokens';
import { OtpService } from '../auth/otp.service';
import { WhatsAppAuthClient } from '../auth/whatsapp-auth.client';
import { RedisService } from '../cache/redis.service';
import { AppConfigService } from '../config/config.service';
import {
  PlatformPrismaService,
} from '../database/platform-prisma.service';
import { PrismaService } from '../database/prisma.service';
import { SaasBillingModule } from '../saas-billing/saas-billing.module';
import { RolesModule } from '../../modules/roles/roles.module';
import { MfaModule } from './mfa.module';
import { PlatformAdminService } from './platform-admin.service';
import {
  PLATFORM_OTP_SERVICE,
  PlatformAuthService,
} from './platform-auth.service';
import { PlatformController } from './platform.controller';
import { PlatformSessionService } from './platform-session.service';

interface LookupArgs {
  where?: { email?: string; id?: string; whatsappNumber?: string };
  select?: object;
}

/**
 * OtpService resolves `USER` contacts against the tenant user table. Platform
 * identities live in platform_users, so the instance used here gets a narrow
 * Prisma adapter that falls back to that table. No OTP core code is modified.
 */
function platformOtpPrisma(
  prisma: PrismaService,
  platformPrisma: PlatformPrismaService,
): PrismaService {
  const user = {
    findUnique: async (input?: LookupArgs) => {
      const regular = await prisma.user.findUnique(input as never);
      if (regular) return regular;
      const where = input?.where ?? {};
      if (where.email) {
        return platformPrisma.platformUser.findUnique({
          where: { email: normalizeEmail(where.email) },
          ...(input?.select !== undefined ? { select: input.select as never } : {}),
        });
      }
      if (where.id) {
        return platformPrisma.platformUser.findUnique({
          where: { id: where.id },
          ...(input?.select !== undefined ? { select: input.select as never } : {}),
        });
      }
      return null;
    },
    findFirst: async (input?: LookupArgs) => {
      const regular = await prisma.user.findFirst(input as never);
      if (regular) return regular;
      const where = input?.where ?? {};
      if (where.whatsappNumber) {
        return platformPrisma.platformUser.findFirst({
          where: { whatsappNumber: where.whatsappNumber },
          ...(input?.select !== undefined ? { select: input.select as never } : {}),
        });
      }
      if (where.email) {
        return platformPrisma.platformUser.findFirst({
          where: { email: normalizeEmail(where.email) },
          ...(input?.select !== undefined ? { select: input.select as never } : {}),
        });
      }
      return null;
    },
    update: async (input: { where: LookupArgs['where']; data: object }) => {
      const where = input.where ?? {};
      const lookup = where.id
        ? await platformPrisma.platformUser.findUnique({
            where: { id: where.id },
            select: { id: true },
          })
        : where.email
          ? await platformPrisma.platformUser.findUnique({
              where: { email: normalizeEmail(where.email) },
              select: { id: true },
            })
          : null;
      if (lookup) {
        return platformPrisma.platformUser.update({
          where: { id: lookup.id },
          data: input.data as never,
        });
      }
      return prisma.user.update(input as never);
    },
  };
  return { user } as unknown as PrismaService;
}

@Module({
  imports: [
    AuditModule,
    AuthModule,
    MailModule,
    OtpModule,
    MfaModule,
    SaasBillingModule,
    RolesModule,
  ],
  controllers: [PlatformController],
  providers: [
    PlatformAdminService,
    PlatformAuthService,
    PlatformSessionService,
    {
      provide: PLATFORM_OTP_SERVICE,
      inject: [
        PrismaService,
        PlatformPrismaService,
        RedisService,
        AuditService,
        MailService,
        WhatsAppAuthClient,
        AppConfigService,
      ],
      useFactory: (
        prisma: PrismaService,
        platformPrisma: PlatformPrismaService,
        redis: RedisService,
        audit: AuditService,
        mail: MailService,
        whatsapp: WhatsAppAuthClient,
        config: AppConfigService,
      ) =>
        new OtpService(
          platformOtpPrisma(prisma, platformPrisma),
          redis,
          audit,
          mail,
          whatsapp,
          config,
        ),
    },
  ],
  exports: [PlatformAuthService, PlatformAdminService],
})
export class PlatformModule {}
