import { Module } from '@nestjs/common';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { EmailModule } from '../email/email.module';
import { WhatsAppModule } from '../whatsapp/whatsapp.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [WhatsAppModule, EmailModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, IdempotencyService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
