import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { FitnessController } from './fitness.controller';
import { FitnessService } from './fitness.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [FitnessController],
  providers: [FitnessService, IdempotencyService],
  exports: [FitnessService],
})
export class FitnessModule {}
