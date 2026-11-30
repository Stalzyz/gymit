import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { MemberMembershipsController } from './member-memberships.controller';
import { MembershipsController } from './memberships.controller';
import { MembershipsService } from './memberships.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [MembershipsController, MemberMembershipsController],
  providers: [MembershipsService],
  exports: [MembershipsService],
})
export class MembershipsModule {}
