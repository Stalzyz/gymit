import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { CryptoModule } from '../../platform/crypto/crypto.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AutomationController } from './automation.controller';
import { AutomationEngineService } from './automation-engine.service';
import { AutomationQueueService } from './automation-queue.service';
import { AutomationRateLimitService } from './automation-rate-limit.service';
import { AutomationService } from './automation.service';

@Module({
  imports: [AuditModule, CryptoModule, NotificationsModule],
  controllers: [AutomationController],
  providers: [
    AutomationRateLimitService,
    AutomationQueueService,
    AutomationEngineService,
    AutomationService,
  ],
  exports: [AutomationService, AutomationEngineService],
})
export class AutomationModule {}
