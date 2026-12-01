import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
