import type { AttendanceMethodValue } from './attendance.types';

export interface DeviceConnection {
  deviceIdentifier: string;
  outletId: string;
  credentials?: Record<string, unknown>;
}

export interface DeviceTestResult {
  ok: boolean;
  message: string;
}

export interface DeviceIngestEvent extends DeviceConnection {
  eventId: string;
  payload: Record<string, unknown>;
}

export interface DeviceIngestResult {
  ok: boolean;
  memberId?: string;
  externalUserId?: string;
  method?: AttendanceMethodValue;
  detectedAt?: string;
  message: string;
}

/** Vendor-neutral boundary. Only the MOCK provider is implemented in Phase 2. */
export interface DeviceAdapter {
  readonly provider: string;
  test(connection: DeviceConnection): Promise<DeviceTestResult>;
  ingest?(event: DeviceIngestEvent): Promise<DeviceIngestResult>;
}

export const DEVICE_ADAPTERS = Symbol('DEVICE_ADAPTERS');

export class MockDeviceAdapter implements DeviceAdapter {
  readonly provider = 'MOCK';

  async test(connection: DeviceConnection): Promise<DeviceTestResult> {
    return {
      ok: true,
      message: `Mock device ${connection.deviceIdentifier} responded successfully`,
    };
  }

  async ingest(event: DeviceIngestEvent): Promise<DeviceIngestResult> {
    const externalUserId =
      typeof event.payload.externalUserId === 'string' ? event.payload.externalUserId : undefined;
    const biometric =
      externalUserId !== undefined ||
      event.payload.biometric === true ||
      event.payload.method === 'BIOMETRIC';
    return {
      ok: true,
      ...(externalUserId !== undefined ? { externalUserId } : {}),
      method: biometric ? 'BIOMETRIC' : 'MANUAL',
      detectedAt: new Date().toISOString(),
      message: `Mock device ${event.deviceIdentifier} accepted event ${event.eventId}`,
    };
  }
}
