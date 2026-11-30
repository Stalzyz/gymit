import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PlatformModule } from '../platform-auth/platform.module';
import { TenantModule } from '../tenant/tenant.module';
import { AuthGuard } from './auth.guard';
import { CsrfGuard } from './csrf.guard';
import { MemberGuard } from './member.guard';
import { PermissionGuard, SubscriptionGuard, TenantGuard } from './tenant.guard';
import { PasswordLoginGuard } from './password-login.guard';
import { PlatformGuard } from './platform.guard';

@Module({
  imports: [AuditModule, AuthModule, PlatformModule, TenantModule],
  providers: [
    PasswordLoginGuard,
    AuthGuard,
    CsrfGuard,
    MemberGuard,
    TenantGuard,
    SubscriptionGuard,
    PermissionGuard,
    PlatformGuard,
  ],
  exports: [
    PasswordLoginGuard,
    AuthGuard,
    CsrfGuard,
    MemberGuard,
    TenantGuard,
    SubscriptionGuard,
    PermissionGuard,
    PlatformGuard,
  ],
})
export class AccessControlModule {}
