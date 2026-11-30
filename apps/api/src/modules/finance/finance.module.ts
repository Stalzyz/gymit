import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { LedgerService } from './ledger.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [FinanceController],
  providers: [FinanceService, LedgerService],
  exports: [FinanceService, LedgerService],
})
export class FinanceModule {}
