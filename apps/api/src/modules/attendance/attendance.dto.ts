import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class AttendanceQueryDto {
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AttendanceReportQueryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CheckInDto {
  @IsUUID('4') memberId!: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(QR|BIOMETRIC|MANUAL|STAFF)$/) method?: string;
  /** Non-UUID ids are accepted for device adapters but are not stored as sourceEventId. */
  @IsOptional() @IsString() @Length(1, 160) eventId?: string;
}

export class CheckOutDto {
  @IsUUID('4') memberId!: string;
}

export class QrTokenDto {
  @IsUUID('4') memberId!: string;
}

export class QrVerifyDto {
  @IsString() @Length(10, 2048) token!: string;
}

export class CreateDeviceDto {
  @IsUUID('4') outletId!: string;
  @IsString() @Length(1, 120) deviceIdentifier!: string;
  @IsOptional() @Matches(/^MOCK$/) provider?: string;
  @IsOptional() @IsObject() credentials?: Record<string, unknown>;
}

export class DeviceEventDto {
  @IsString() @Length(1, 160) eventId!: string;
  @IsObject() payload!: Record<string, unknown>;
}

export class AttendanceSettingsQueryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
}

export class UpsertAttendanceSettingsDto {
  @IsUUID('4') outletId!: string;
  @IsObject() configurationJson!: Record<string, unknown>;
}
