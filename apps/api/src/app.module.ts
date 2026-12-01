import { Module } from '@nestjs/common';
import { AppConfigModule } from './platform/config/config.module';
import { DatabaseModule } from './platform/database/database.module';
import { CacheModule } from './platform/cache/cache.module';
import { HttpModule } from './platform/http/http.module';
import { HealthModule } from './platform/health/health.module';
import { MetricsModule } from './platform/metrics/metrics.module';
import { AccessControlModule } from './platform/access-control/access-control.module';
import { AuditModule } from './platform/audit/audit.module';
import { AuthModule } from './platform/auth/auth.module';
import { OtpModule } from './platform/auth/otp.module';
import { MailModule } from './platform/mail/mail.module';
import { CryptoModule } from './platform/crypto/crypto.module';
import { MessagingModule } from './platform/messaging/messaging.module';
import { EventsModule } from './platform/events/events.module';
import { PlatformModule } from './platform/platform-auth/platform.module';
import { SaasBillingModule } from './platform/saas-billing/saas-billing.module';
import { TenantModule } from './platform/tenant/tenant.module';
import { InvitationsModule } from './modules/invitations/invitations.module';
import { AttendanceModule } from './modules/attendance/attendance.module';
import { MembersModule } from './modules/members/members.module';
import { MembershipsModule } from './modules/memberships/memberships.module';
import { MembershipPlansModule } from './modules/membership-plans/membership-plans.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { OutletsModule } from './modules/outlets/outlets.module';
import { RolesModule } from './modules/roles/roles.module';
import { CrmModule } from './modules/crm/crm.module';
import { FinanceModule } from './modules/finance/finance.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { WhatsAppModule } from './modules/whatsapp/whatsapp.module';
import { EmailModule } from './modules/email/email.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AutomationModule } from './modules/automation/automation.module';
import { FitnessModule } from './modules/fitness/fitness.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { OrdersModule } from './modules/orders/orders.module';
import { MemberPortalModule } from './modules/member-portal/member-portal.module';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    CacheModule,
    HttpModule,
    HealthModule,
    MetricsModule,
    AuditModule,
    MailModule,
    CryptoModule,
    MessagingModule,
    EventsModule,
    TenantModule,
    AuthModule,
    OtpModule,
    PlatformModule,
    SaasBillingModule,
    AccessControlModule,
    OrganizationsModule,
    OutletsModule,
    RolesModule,
    InvitationsModule,
    MembersModule,
    MembershipPlansModule,
    MembershipsModule,
    AttendanceModule,
    CrmModule,
    FinanceModule,
    PaymentsModule,
    WhatsAppModule,
    EmailModule,
    NotificationsModule,
    AutomationModule,
    FitnessModule,
    InventoryModule,
    OrdersModule,
    MemberPortalModule,
  ],
})
export class AppModule {}
