import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { SaasBillingModule } from '../saas-billing/saas-billing.module';
import { MfaModule } from './mfa.module';
import { PlatformAdminService } from './platform-admin.service';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformController } from './platform.controller';
import { PlatformSessionService } from './platform-session.service';

@Module({
  imports: [AuditModule, AuthModule, MfaModule, SaasBillingModule],
  controllers: [PlatformController],
  providers: [PlatformAdminService, PlatformAuthService, PlatformSessionService],
  exports: [PlatformAuthService, PlatformAdminService],
})
export class PlatformModule {}
