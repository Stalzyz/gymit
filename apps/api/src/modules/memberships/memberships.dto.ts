import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class ListMembershipsQueryDto {
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @Matches(/^(PENDING_PAYMENT|ACTIVE|FROZEN|EXPIRING|EXPIRED|CANCELLED)$/) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class ExpiringMembershipsQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) days?: number;
}

export class CreateMemberMembershipDto {
  @IsUUID('4') planVersionId!: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) paidAmount?: number;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}

export class RenewMembershipDto {
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) paidAmount?: number;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}

export class FreezeMembershipDto {
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsString() @Length(1, 500) reason?: string;
}

export class CancelMembershipDto {
  @IsOptional() @IsString() @Length(1, 500) reason?: string;
}
