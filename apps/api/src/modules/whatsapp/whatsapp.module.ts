import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { MetaWebhookController } from './meta-webhook.controller';
import { MetaWebhookService } from './meta-webhook.service';
import { LiveWhatsAppGateway, MockWhatsAppGateway } from './whatsapp.gateway';
import { WhatsAppController, WhatsAppIntegrationsController } from './whatsapp.controller';
import { WhatsAppService } from './whatsapp.service';

@Module({
  imports: [AuditModule],
  controllers: [WhatsAppIntegrationsController, WhatsAppController, MetaWebhookController],
  providers: [
    WhatsAppService,
    MetaWebhookService,
    MockWhatsAppGateway,
    LiveWhatsAppGateway,
    IdempotencyService,
  ],
  exports: [WhatsAppService, MetaWebhookService],
})
export class WhatsAppModule {}
