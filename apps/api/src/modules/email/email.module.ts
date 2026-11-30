import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { EmailController, EmailIntegrationsController } from './email.controller';
import { EmailService } from './email.service';
import { EmailWebhookController } from './email-webhook.controller';
import { EmailWebhookService } from './email-webhook.service';

@Module({
  imports: [AuditModule],
  controllers: [EmailIntegrationsController, EmailController, EmailWebhookController],
  providers: [EmailService, EmailWebhookService, IdempotencyService],
  exports: [EmailService],
})
export class EmailModule {}
