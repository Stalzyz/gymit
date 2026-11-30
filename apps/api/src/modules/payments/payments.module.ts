import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { FinanceModule } from '../finance/finance.module';
import { InvoicesController } from './invoices.controller';
import { InvoicesService } from './invoices.service';
import { PaymentWebhookController, PaymentsController } from './payments.controller';
import { PaymentWebhookService } from './payment-webhook.service';
import { PaymentsService } from './payments.service';
import { RazorpayService } from './razorpay.service';

@Module({
  imports: [TenantModule, AuditModule, FinanceModule],
  controllers: [PaymentsController, PaymentWebhookController, InvoicesController],
  providers: [
    PaymentsService,
    PaymentWebhookService,
    InvoicesService,
    RazorpayService,
    IdempotencyService,
  ],
  exports: [PaymentsService, InvoicesService, RazorpayService],
})
export class PaymentsModule {}
