import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { AppConfigModule } from '../config/config.module';
import { PaymentsModule } from '../../modules/payments/payments.module';
import {
  PlatformRazorpayWebhookController,
  SaasBillingController,
  TenantBillingController,
} from './saas-billing.controller';
import { SaasBillingService } from './saas-billing.service';

@Module({
  imports: [AuditModule, AppConfigModule, PaymentsModule],
  controllers: [
    SaasBillingController,
    TenantBillingController,
    PlatformRazorpayWebhookController,
  ],
  providers: [SaasBillingService],
  exports: [SaasBillingService],
})
export class SaasBillingModule {}
