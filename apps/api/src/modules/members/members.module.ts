import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [MembersController],
  providers: [MembersService],
  exports: [MembersService],
})
export class MembersModule {}
