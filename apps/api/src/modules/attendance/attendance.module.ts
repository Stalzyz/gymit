import { Module } from '@nestjs/common';
import { AuditModule } from '../../platform/audit/audit.module';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { DEVICE_ADAPTERS, MockDeviceAdapter, type DeviceAdapter } from './device-adapter';
import { DeviceCredentialsService } from './device-credentials.service';
import { QrService } from './qr.service';

@Module({
  imports: [TenantModule, AuditModule],
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    QrService,
    DeviceCredentialsService,
    MockDeviceAdapter,
    {
      provide: DEVICE_ADAPTERS,
      useFactory: (mock: MockDeviceAdapter): DeviceAdapter[] => [mock],
      inject: [MockDeviceAdapter],
    },
  ],
  exports: [AttendanceService, QrService],
})
export class AttendanceModule {}
