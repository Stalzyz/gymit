import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import {
  CrmDashboardController,
  EnquiriesController,
  LeadSourcesController,
  TrialsController,
} from './crm.controller';
import { CrmService } from './crm.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [
    LeadSourcesController,
    EnquiriesController,
    CrmDashboardController,
    TrialsController,
  ],
  providers: [CrmService],
  exports: [CrmService],
})
export class CrmModule {}
