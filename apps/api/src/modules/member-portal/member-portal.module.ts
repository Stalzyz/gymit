import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../platform/access-control/access-control.module';
import { AuditModule } from '../../platform/audit/audit.module';
import { AuthModule } from '../../platform/auth/auth.module';
import { OtpModule } from '../../platform/auth/otp.module';
import { MailModule } from '../../platform/mail/mail.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { FitnessModule } from '../fitness/fitness.module';
import { MembershipsModule } from '../memberships/memberships.module';
import { PaymentsModule } from '../payments/payments.module';
import { MemberAuthController } from './member-auth.controller';
import { MemberInvitationController } from './member-invitation.controller';
import { MemberPortalController } from './member-portal.controller';
import { MemberAuthService } from './member-auth.service';
import { MemberPortalService } from './member-portal.service';

@Module({
  imports: [
    AccessControlModule,
    AuditModule,
    AuthModule,
    OtpModule,
    MailModule,
    TenantModule,
    AttendanceModule,
    MembershipsModule,
    PaymentsModule,
    FitnessModule,
  ],
  controllers: [
    MemberAuthController,
    MemberInvitationController,
    MemberPortalController,
  ],
  providers: [MemberAuthService, MemberPortalService],
  exports: [MemberAuthService, MemberPortalService],
})
export class MemberPortalModule {}
