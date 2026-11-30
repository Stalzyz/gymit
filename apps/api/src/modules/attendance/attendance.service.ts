import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  Prisma,
  type AttendanceDevice as PrismaAttendanceDevice,
  type AttendanceRecord as PrismaAttendanceRecord,
  type AttendanceSetting as PrismaAttendanceSetting,
  type DeviceEvent as PrismaDeviceEvent,
  type Member as PrismaMember,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type {
  AttendanceQueryDto,
  AttendanceReportQueryDto,
  CreateDeviceDto,
  DeviceEventDto,
  UpsertAttendanceSettingsDto,
} from './attendance.dto';
import { isAttendanceMethod, isUuid, type AttendanceMethodValue } from './attendance.types';
import {
  DEVICE_ADAPTERS,
  type DeviceAdapter,
  type DeviceConnection,
  type DeviceIngestEvent,
} from './device-adapter';
import { DeviceCredentialsService } from './device-credentials.service';
import { QrService } from './qr.service';

const RESULT_KEY = '__attendanceResult';
const DAY_MS = 24 * 60 * 60 * 1000;

interface StoredFailure {
  code: string;
  status: number;
  message: string;
}

const ERROR_CODES: Record<number, string> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'PERMISSION_DENIED',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'BUSINESS_RULE_FAILED',
};

const fallbackCode = (status: number): string => ERROR_CODES[status] ?? 'INTERNAL_ERROR';

const duplicateCheckIn = (): ConflictException =>
  new ConflictException({
    code: 'DUPLICATE_CHECK_IN',
    message: 'Member already has an open check-in',
  });

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const startOfToday = (): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
};

const dayBounds = (): { from: Date; to: Date } => {
  const from = startOfToday();
  return { from, to: new Date(from.getTime() + DAY_MS) };
};

const payloadObject = (value: Prisma.JsonValue): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
    private readonly qr: QrService,
    private readonly credentials: DeviceCredentialsService,
    @Inject(DEVICE_ADAPTERS) private readonly adapters: DeviceAdapter[],
  ) {}

  async list(context: TenantContext, query: AttendanceQueryDto): Promise<unknown> {
    return this.paged(context, query);
  }

  async history(context: TenantContext, query: AttendanceQueryDto): Promise<unknown> {
    return this.paged(context, query);
  }

  async today(context: TenantContext): Promise<unknown[]> {
    const { from, to } = dayBounds();
    const records = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceRecord.findMany({
        where: this.whereFor(context, { from: from.toISOString(), to: to.toISOString() }),
        orderBy: { checkIn: 'desc' },
      }),
    );
    return records.map((record) => this.mapRecord(record));
  }

  async inside(context: TenantContext): Promise<unknown[]> {
    const records = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceRecord.findMany({
        where: this.whereFor(context, {}, { checkOut: null }),
        orderBy: { checkIn: 'desc' },
      }),
    );
    return records.map((record) => this.mapRecord(record));
  }

  async report(context: TenantContext, query: AttendanceReportQueryDto): Promise<unknown[]> {
    const from = query.from !== undefined ? new Date(query.from) : undefined;
    const to = query.to !== undefined ? new Date(query.to) : undefined;
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const records = await tx.attendanceRecord.findMany({
        where: {
          organizationId: context.organizationId,
          ...(context.allowedOutletIds === 'ALL'
            ? {}
            : { outletId: { in: context.allowedOutletIds } }),
          ...(from || to
            ? { checkIn: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
            : {}),
        },
        select: { memberId: true, checkIn: true, checkOut: true },
      });

      const memberIds = [...new Set(records.map((record) => record.memberId))];
      const members =
        memberIds.length === 0
          ? []
          : await tx.member.findMany({
              where: { organizationId: context.organizationId, id: { in: memberIds } },
              select: { id: true, memberCode: true, name: true },
            });
      const totals = new Map<string, { checkIns: number; totalMs: number; lastSeenAt: Date | null }>();
      for (const record of records) {
        const current = totals.get(record.memberId) ?? {
          checkIns: 0,
          totalMs: 0,
          lastSeenAt: null,
        };
        current.checkIns += 1;
        if (record.checkOut && record.checkOut.getTime() >= record.checkIn.getTime()) {
          current.totalMs += record.checkOut.getTime() - record.checkIn.getTime();
        }
        if (!current.lastSeenAt || record.checkIn > current.lastSeenAt) {
          current.lastSeenAt = record.checkIn;
        }
        totals.set(record.memberId, current);
      }

      return members.map((member) => {
        const total = totals.get(member.id)!;
        return {
          memberId: member.id,
          memberCode: member.memberCode,
          name: member.name,
          checkIns: total.checkIns,
          totalMinutes: Math.floor(total.totalMs / 60_000),
          lastSeenAt: total.lastSeenAt?.toISOString() ?? null,
        };
      });
    });
  }

  async checkIn(
    context: TenantContext,
    input: { memberId: string; outletId?: string; method?: string; eventId?: string },
  ): Promise<unknown> {
    const method = this.resolveMethod(input.method);
    const record = await this.performCheckIn(context, {
      memberId: input.memberId,
      ...(input.outletId !== undefined ? { outletId: input.outletId } : {}),
      method,
      ...(input.eventId !== undefined && isUuid(input.eventId)
        ? { sourceEventId: input.eventId }
        : {}),
    });
    await this.writeAudit(context, 'attendance.check_in', record.id, 'attendance_record', `method=${method}`);
    return this.mapRecord(record);
  }

  async checkOut(context: TenantContext, memberId: string): Promise<unknown> {
    const record = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findMemberTx(tx, context, memberId);
      const open = await tx.attendanceRecord.findFirst({
        where: { organizationId: context.organizationId, memberId, checkOut: null },
        select: { id: true },
      });
      if (!open) {
        throw new NotFoundException({
          code: 'NO_OPEN_CHECK_IN',
          message: 'Member does not have an open check-in',
        });
      }
      return tx.attendanceRecord.update({
        where: { id: open.id },
        data: { checkOut: new Date() },
      });
    });
    await this.writeAudit(context, 'attendance.check_out', record.id, 'attendance_record');
    return this.mapRecord(record);
  }

  async issueQr(context: TenantContext, memberId: string): Promise<{ token: string; expiresAt: string }> {
    await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findMemberTx(tx, context, memberId);
      await this.assertMembershipReadyTx(tx, context, memberId);
    });
    return this.qr.issue(context.organizationId, memberId);
  }

  /** Read-only verification: signature, expiry, membership and tenant scope are checked. */
  async verifyQr(context: TenantContext, token: string): Promise<Record<string, unknown>> {
    const claims = this.qr.verify(token, context.organizationId);
    const member = await withTenantTransaction(this.prisma, context, async (tx) => {
      const found = await this.findMemberTx(tx, context, claims.memberId);
      await this.assertMembershipReadyTx(tx, context, claims.memberId);
      return found;
    });
    return {
      ...claims,
      expiresAt: new Date(claims.exp * 1000).toISOString(),
      member: { id: member.id, memberCode: member.memberCode, name: member.name },
    };
  }

  async qrCheckIn(context: TenantContext, token: string): Promise<unknown> {
    const claims = await this.qr.consume(token, context.organizationId);
    const record = await this.performCheckIn(context, { memberId: claims.memberId, method: 'QR' });
    await this.writeAudit(context, 'attendance.check_in', record.id, 'attendance_record', 'method=QR');
    return this.mapRecord(record);
  }

  async listDevices(context: TenantContext): Promise<unknown[]> {
    const devices = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceDevice.findMany({
        where: {
          organizationId: context.organizationId,
          ...(context.allowedOutletIds === 'ALL'
            ? {}
            : { outletId: { in: context.allowedOutletIds } }),
        },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return devices.map((device) => this.mapDevice(device));
  }

  async createDevice(context: TenantContext, dto: CreateDeviceDto): Promise<unknown> {
    this.tenants.assertOutletAccess(context, dto.outletId);
    const encrypted = dto.credentials !== undefined ? this.credentials.encrypt(dto.credentials) : undefined;
    const device = await withTenantTransaction(this.prisma, context, async (tx) => {
      try {
        const created = await tx.attendanceDevice.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            outletId: dto.outletId,
            deviceIdentifier: dto.deviceIdentifier,
            provider: dto.provider ?? 'MOCK',
          },
        });
        if (encrypted) {
          await tx.deviceCredential.create({
            data: {
              id: randomUUID(),
              organizationId: context.organizationId,
              deviceId: created.id,
              encryptedCredentials: encrypted.encryptedCredentials,
              ...(encrypted.encryptedDek !== undefined
                ? { encryptedDek: encrypted.encryptedDek }
                : {}),
              nonce: encrypted.nonce,
              authTag: encrypted.authTag,
            },
          });
        }
        return created;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictException({
            code: 'DEVICE_IDENTIFIER_EXISTS',
            message: 'Device identifier already exists in this organization',
          });
        }
        throw error;
      }
    });
    await this.writeAudit(context, 'attendance.device_created', device.id, 'attendance_device');
    return this.mapDevice(device);
  }

  async testDevice(context: TenantContext, deviceId: string): Promise<Record<string, unknown>> {
    const device = await withTenantTransaction(this.prisma, context, (tx) =>
      this.findDeviceTx(tx, context, deviceId),
    );
    const adapter = this.adapterFor(device.provider);
    const connection = await this.deviceConnection(context, device);
    const startedAt = Date.now();
    const result = await adapter.test(connection);
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (!result.ok) {
      throw new ServiceUnavailableException({
        code: 'DEVICE_TEST_FAILED',
        message: result.message,
      });
    }
    await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceDevice.update({
        where: { id: device.id },
        data: { lastSeenAt: new Date() },
      }),
    );
    await this.writeAudit(context, 'attendance.device_tested', device.id, 'attendance_device');
    return { ok: true, provider: adapter.provider, latencyMs, message: result.message };
  }

  async ingestDeviceEvent(
    context: TenantContext,
    deviceId: string,
    dto: DeviceEventDto,
  ): Promise<Record<string, unknown>> {
    const device = await withTenantTransaction(this.prisma, context, (tx) =>
      this.findDeviceTx(tx, context, deviceId),
    );

    // Reserve the event before any attendance write; the unique index is the
    // idempotency authority. A racing insert is re-read in a fresh transaction
    // because a failed statement aborts its PostgreSQL transaction.
    const lookup = (): Promise<PrismaDeviceEvent | null> =>
      withTenantTransaction(this.prisma, context, (tx) =>
        tx.deviceEvent.findUnique({
          where: {
            organizationId_deviceId_eventId: {
              organizationId: context.organizationId,
              deviceId,
              eventId: dto.eventId,
            },
          },
        }),
      );

    const existing = await lookup();
    if (existing) {
      if (existing.processedAt !== null) return this.existingEventResult(existing);
    } else {
      try {
        await withTenantTransaction(this.prisma, context, (tx) =>
          tx.deviceEvent.create({
            data: {
              id: randomUUID(),
              organizationId: context.organizationId,
              deviceId,
              eventId: dto.eventId,
              payload: dto.payload as unknown as Prisma.InputJsonValue,
            },
          }),
        );
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
      }
    }
    const raced = await lookup();
    if (!raced) {
      throw new BadRequestException({
        code: 'DEVICE_EVENT_DUPLICATE',
        message: 'Device event could not be reserved',
      });
    }
    if (raced.processedAt !== null) return this.existingEventResult(raced);
    const event = raced;

    let result: Record<string, unknown>;
    try {
      result = await this.processDeviceEvent(context, device, {
        eventId: event.eventId,
        payload: payloadObject(event.payload),
      });
    } catch (error) {
      const failure = this.serializeFailure(error);
      await withTenantTransaction(this.prisma, context, (tx) =>
        tx.deviceEvent.update({
          where: { id: event.id },
          data: { processedAt: new Date(), error: JSON.stringify(failure) },
        }),
      );
      throw error;
    }

    const storedPayload = {
      ...payloadObject(event.payload),
      [RESULT_KEY]: result,
    } as unknown as Prisma.InputJsonValue;
    await withTenantTransaction(this.prisma, context, (tx) =>
      tx.deviceEvent.update({
        where: { id: event.id },
        data: { processedAt: new Date(), payload: storedPayload },
      }),
    );
    if (typeof result.id === 'string') {
      await this.writeAudit(
        context,
        'attendance.device_check_in',
        result.id,
        'attendance_record',
        `event=${event.eventId}`,
      );
    }
    return result;
  }

  async getSettings(context: TenantContext, requestedOutletId?: string): Promise<unknown> {
    const outletId = this.resolveSettingsOutlet(context, requestedOutletId);
    const setting = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceSetting.findUnique({
        where: {
          organizationId_outletId: { organizationId: context.organizationId, outletId },
        },
      }),
    );
    return setting
      ? this.mapSetting(setting)
      : { outletId, configurationJson: {} };
  }

  async upsertSettings(
    context: TenantContext,
    dto: UpsertAttendanceSettingsDto,
  ): Promise<unknown> {
    const outletId = this.resolveSettingsOutlet(context, dto.outletId);
    const configuration = dto.configurationJson as unknown as Prisma.InputJsonValue;
    const setting = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.attendanceSetting.upsert({
        where: {
          organizationId_outletId: { organizationId: context.organizationId, outletId },
        },
        create: {
          id: randomUUID(),
          organizationId: context.organizationId,
          outletId,
          configurationJson: configuration,
        },
        update: { configurationJson: configuration },
      }),
    );
    await this.writeAudit(context, 'attendance.settings_updated', setting.id, 'attendance_setting');
    return this.mapSetting(setting);
  }

  private async paged(context: TenantContext, query: AttendanceQueryDto): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.whereFor(context, query);
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const [items, total] = await Promise.all([
        tx.attendanceRecord.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { checkIn: 'desc' },
        }),
        tx.attendanceRecord.count({ where }),
      ]);
      return { items, total };
    });
    return {
      data: result.items.map((item) => this.mapRecord(item)),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  private whereFor(
    context: TenantContext,
    query: AttendanceQueryDto,
    extra: Prisma.AttendanceRecordWhereInput = {},
  ): Prisma.AttendanceRecordWhereInput {
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);
    const from = query.from !== undefined ? new Date(query.from) : undefined;
    const to = query.to !== undefined ? new Date(query.to) : undefined;
    return {
      organizationId: context.organizationId,
      ...(query.memberId !== undefined ? { memberId: query.memberId } : {}),
      ...(query.outletId !== undefined ? { outletId: query.outletId } : {}),
      ...(context.allowedOutletIds === 'ALL'
        ? {}
        : { outletId: { in: context.allowedOutletIds } }),
      ...(from || to
        ? { checkIn: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
        : {}),
      ...extra,
    };
  }

  private async performCheckIn(
    context: TenantContext,
    input: {
      memberId: string;
      outletId?: string;
      method: AttendanceMethodValue;
      sourceEventId?: string;
    },
  ): Promise<PrismaAttendanceRecord> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const member = await this.findMemberTx(tx, context, input.memberId);
      await this.assertMembershipReadyTx(tx, context, input.memberId);
      const outletId = this.resolveOutlet(context, input.outletId, member);

      const open = await tx.attendanceRecord.findFirst({
        where: { organizationId: context.organizationId, memberId: input.memberId, checkOut: null },
        select: { id: true },
      });
      if (open) throw duplicateCheckIn();

      try {
        return await tx.attendanceRecord.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            outletId,
            memberId: input.memberId,
            checkIn: new Date(),
            method: input.method,
            createdBy: context.userId,
            ...(input.sourceEventId !== undefined ? { sourceEventId: input.sourceEventId } : {}),
          },
        });
      } catch (error) {
        // The partial unique index is the authority under concurrent check-ins.
        if (isUniqueViolation(error)) throw duplicateCheckIn();
        throw error;
      }
    });
  }

  private async findMemberTx(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
  ): Promise<PrismaMember> {
    const member = await tx.member.findFirst({
      where: { id: memberId, organizationId: context.organizationId, deletedAt: null },
    });
    if (!member) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });
    }
    this.assertScopedOutlet(context, member);
    return member;
  }

  private async assertMembershipReadyTx(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
  ): Promise<void> {
    const membership = await tx.memberMembership.findFirst({
      where: {
        organizationId: context.organizationId,
        memberId,
        status: { in: ['ACTIVE', 'EXPIRING'] },
        expiryDate: { gte: startOfToday() },
      },
      select: { id: true },
    });
    if (!membership) {
      throw new UnprocessableEntityException({
        code: 'MEMBERSHIP_NOT_CHECKIN_READY',
        message: 'Member does not have an active membership that permits check-in',
      });
    }
  }

  private assertScopedOutlet(context: TenantContext, member: { outletId: string | null }): void {
    if (context.allowedOutletIds === 'ALL') return;
    if (!member.outletId || !context.allowedOutletIds.includes(member.outletId)) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });
    }
  }

  private resolveOutlet(
    context: TenantContext,
    requestedOutletId: string | undefined,
    member: { outletId: string | null },
  ): string {
    if (requestedOutletId !== undefined) {
      this.tenants.assertOutletAccess(context, requestedOutletId);
      return requestedOutletId;
    }
    if (context.outletId !== undefined) {
      this.tenants.assertOutletAccess(context, context.outletId);
      return context.outletId;
    }
    if (member.outletId !== null) {
      this.tenants.assertOutletAccess(context, member.outletId);
      return member.outletId;
    }
    throw new BadRequestException({
      code: 'OUTLET_REQUIRED',
      message: 'Select an outlet before checking in this member',
    });
  }

  private resolveMethod(value: string | undefined): AttendanceMethodValue {
    if (value === undefined) return 'STAFF';
    if (!isAttendanceMethod(value)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Unsupported attendance method',
      });
    }
    return value;
  }

  private async findDeviceTx(
    tx: TenantPrismaClient,
    context: TenantContext,
    deviceId: string,
  ): Promise<PrismaAttendanceDevice> {
    const device = await tx.attendanceDevice.findFirst({
      where: { id: deviceId, organizationId: context.organizationId },
    });
    if (!device) {
      throw new NotFoundException({ code: 'DEVICE_NOT_FOUND', message: 'Device not found' });
    }
    this.tenants.assertOutletAccess(context, device.outletId);
    return device;
  }

  private adapterFor(provider: string): DeviceAdapter {
    const adapter = this.adapters.find((item) => item.provider === provider);
    if (!adapter) {
      throw new BadRequestException({
        code: 'DEVICE_PROVIDER_UNSUPPORTED',
        message: `Device provider ${provider} is not supported`,
      });
    }
    return adapter;
  }

  private async deviceConnection(
    context: TenantContext,
    device: PrismaAttendanceDevice,
  ): Promise<DeviceConnection> {
    const credential = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.deviceCredential.findFirst({
        where: { organizationId: context.organizationId, deviceId: device.id },
        orderBy: { createdAt: 'desc' },
      }),
    );
    const connection: DeviceConnection = {
      deviceIdentifier: device.deviceIdentifier,
      outletId: device.outletId,
    };
    if (credential) {
      connection.credentials = this.credentials.decrypt({
        encryptedCredentials: credential.encryptedCredentials,
        ...(credential.encryptedDek !== null ? { encryptedDek: credential.encryptedDek } : {}),
        nonce: credential.nonce,
        authTag: credential.authTag,
      });
    }
    return connection;
  }

  private async processDeviceEvent(
    context: TenantContext,
    device: PrismaAttendanceDevice,
    event: { eventId: string; payload: Record<string, unknown> },
  ): Promise<Record<string, unknown>> {
    const adapter = this.adapterFor(device.provider);
    const connection = await this.deviceConnection(context, device);
    const ingestEvent: DeviceIngestEvent = {
      ...connection,
      eventId: event.eventId,
      payload: event.payload,
    };
    const ingested = adapter.ingest ? await adapter.ingest(ingestEvent) : undefined;
    const externalUserId =
      typeof event.payload.externalUserId === 'string'
        ? event.payload.externalUserId
        : typeof ingested?.externalUserId === 'string'
          ? ingested.externalUserId
          : undefined;
    const mapping = externalUserId
      ? await withTenantTransaction(this.prisma, context, (tx) =>
          tx.biometricMapping.findFirst({
            where: {
              organizationId: context.organizationId,
              deviceId: device.id,
              externalUserId,
            },
          }),
        )
      : undefined;
    const memberId =
      typeof event.payload.memberId === 'string'
        ? event.payload.memberId
        : mapping?.memberId ?? ingested?.memberId;
    if (!memberId) {
      throw new NotFoundException({
        code: 'MEMBER_NOT_FOUND',
        message: 'Device event did not identify a member',
      });
    }

    const biometric =
      mapping !== undefined ||
      event.payload.biometric === true ||
      event.payload.method === 'BIOMETRIC' ||
      ingested?.method === 'BIOMETRIC';
    const method: AttendanceMethodValue = biometric ? 'BIOMETRIC' : 'MANUAL';
    const record = await this.performCheckIn(context, {
      memberId,
      outletId: device.outletId,
      method,
      ...(isUuid(event.eventId) ? { sourceEventId: event.eventId } : {}),
    });
    return this.mapRecord(record);
  }

  private existingEventResult(event: PrismaDeviceEvent): Record<string, unknown> {
    if (event.error !== null) {
      const failure = this.parseFailure(event.error);
      throw new HttpException({ code: failure.code, message: failure.message }, failure.status);
    }
    const stored = payloadObject(event.payload)[RESULT_KEY];
    if (stored !== null && typeof stored === 'object' && !Array.isArray(stored)) {
      return {
        ...(stored as Record<string, unknown>),
        duplicate: true,
        code: 'DEVICE_EVENT_DUPLICATE',
      };
    }
    return {
      ok: true,
      duplicate: true,
      code: 'DEVICE_EVENT_DUPLICATE',
      eventId: event.eventId,
      message: 'Device event was already processed',
    };
  }

  private serializeFailure(error: unknown): StoredFailure {
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const response = error.getResponse();
      const object = response !== null && typeof response === 'object' ? response : {};
      const code =
        'code' in object && typeof object.code === 'string' ? object.code : fallbackCode(status);
      const rawMessage = 'message' in object ? object.message : undefined;
      const message = Array.isArray(rawMessage)
        ? rawMessage.map(String).join('; ')
        : typeof rawMessage === 'string'
          ? rawMessage
          : 'Request failed';
      return { code, status, message };
    }
    return {
      code: 'DEVICE_EVENT_FAILED',
      status: 500,
      message: 'Device event could not be processed',
    };
  }

  private parseFailure(raw: string): StoredFailure {
    try {
      const parsed = JSON.parse(raw) as Partial<StoredFailure>;
      if (
        typeof parsed.code === 'string' &&
        typeof parsed.status === 'number' &&
        typeof parsed.message === 'string'
      ) {
        return { code: parsed.code, status: parsed.status, message: parsed.message };
      }
    } catch {
      // Use the generic failure below for legacy or unreadable rows.
    }
    return {
      code: 'DEVICE_EVENT_FAILED',
      status: 500,
      message: 'Device event could not be processed',
    };
  }

  private resolveSettingsOutlet(context: TenantContext, requestedOutletId?: string): string {
    const outletId = requestedOutletId ?? context.outletId;
    if (!outletId) {
      throw new BadRequestException({
        code: 'OUTLET_REQUIRED',
        message: 'Select an outlet to read or update attendance settings',
      });
    }
    this.tenants.assertOutletAccess(context, outletId);
    return outletId;
  }

  private mapRecord(record: PrismaAttendanceRecord): Record<string, unknown> {
    return {
      id: record.id,
      memberId: record.memberId,
      outletId: record.outletId,
      checkIn: record.checkIn.toISOString(),
      checkOut: record.checkOut?.toISOString() ?? null,
      method: record.method,
    };
  }

  private mapDevice(device: PrismaAttendanceDevice): Record<string, unknown> {
    return {
      id: device.id,
      outletId: device.outletId,
      deviceIdentifier: device.deviceIdentifier,
      provider: device.provider,
      status: device.status,
      lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
    };
  }

  private mapSetting(setting: PrismaAttendanceSetting): Record<string, unknown> {
    return {
      outletId: setting.outletId,
      configurationJson: setting.configurationJson,
    };
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType = 'attendance_record',
    reason?: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(reason !== undefined ? { reason } : {}),
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
