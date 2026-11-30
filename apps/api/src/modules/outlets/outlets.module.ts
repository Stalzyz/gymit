import { Module } from '@nestjs/common';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { OutletsController } from './outlets.controller';
import { OutletsService } from './outlets.service';

@Module({
  imports: [TenantModule],
  controllers: [OutletsController],
  providers: [OutletsService],
})
export class OutletsModule {}
