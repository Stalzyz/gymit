import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [InventoryController],
  providers: [InventoryService],
  exports: [InventoryService],
})
export class InventoryModule {}
