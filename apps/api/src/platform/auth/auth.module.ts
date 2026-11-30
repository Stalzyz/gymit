import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MailModule } from '../mail/mail.module';
import { MfaModule } from '../platform-auth/mfa.module';
import { TenantModule } from '../tenant/tenant.module';
import { OrganizationsModule } from '../../modules/organizations/organizations.module';
import { OtpModule } from './otp.module';
import { AuthController } from './auth.controller';
import { AuthOtpController } from './auth-otp.controller';
import { AuthService } from './auth.service';
import { CookieService } from './cookie.service';
import { MemberSessionService } from './member-session.service';
import { PasswordService } from './password.service';
import { RateLimitService } from './rate-limit.service';
import { SessionService } from './session.service';

@Module({
  imports: [AuditModule, MailModule, MfaModule, TenantModule, OrganizationsModule, OtpModule],
  controllers: [AuthController, AuthOtpController],
  providers: [
    AuthService,
    CookieService,
    PasswordService,
    RateLimitService,
    SessionService,
    MemberSessionService,
  ],
  exports: [
    AuthService,
    CookieService,
    PasswordService,
    RateLimitService,
    SessionService,
    MemberSessionService,
  ],
})
export class AuthModule {}
