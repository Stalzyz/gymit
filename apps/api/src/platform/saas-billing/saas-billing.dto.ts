import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { BillingInterval, CouponStatus } from '@prisma/client';

export class OrganizationQueryDto {
  @IsOptional() @IsString() @Length(1, 120) search?: string;
  @IsOptional() @IsString() @Length(2, 40) status?: string;
}

export class PlatformReasonDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class CreatePlanDto {
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsString() @Length(0, 300) description?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceMonthly!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceQuarterly?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceYearly?: number;
  @IsOptional() @IsEnum(BillingInterval) billingInterval?: BillingInterval;
  @IsOptional() @IsInt() @Min(0) @Max(365) trialDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(90) graceDays?: number;
  @IsArray() @IsString({ each: true }) featuresJson!: string[];
  @IsObject() limitsJson!: Record<string, number>;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdatePlanDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(0, 300) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceMonthly?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceQuarterly?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) priceYearly?: number;
  @IsOptional() @IsEnum(BillingInterval) billingInterval?: BillingInterval;
  @IsOptional() @IsInt() @Min(0) @Max(365) trialDays?: number;
  @IsOptional() @IsInt() @Min(0) @Max(90) graceDays?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) featuresJson?: string[];
  @IsOptional() @IsObject() limitsJson?: Record<string, number>;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class CreateCouponDto {
  @IsString() @Length(2, 40) code!: string;
  @IsOptional() @IsString() @Length(0, 200) description?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) percentOff?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) amountOff?: number;
  @IsOptional() @IsUUID('4') appliesToPlanId?: string;
  @IsOptional() @IsInt() @Min(1) maxRedemptions?: number;
  @IsOptional() @IsEnum(CouponStatus) status?: CouponStatus;
  @IsOptional() @IsDateString() expiresAt?: string;
}

export class CreateSubscriptionDto {
  @IsUUID('4') organizationId!: string;
  @IsUUID('4') planId!: string;
  @IsOptional() @IsEnum(BillingInterval) interval?: BillingInterval;
  @IsOptional() @IsString() @Length(2, 40) couponCode?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) trialDays?: number;
}

export class SubscriptionCheckoutDto {
  @IsOptional() @IsEnum(BillingInterval) interval?: BillingInterval;
  @IsOptional() @IsString() @Length(2, 40) couponCode?: string;
}

export class RecordUsageDto {
  @IsUUID('4') organizationId!: string;
  @IsString() @Length(1, 60) metric!: string;
  @IsInt() @Min(0) quantity!: number;
  @IsOptional() @IsDateString() recordedAt?: string;
}

export class BillingQueryDto {
  @IsOptional() @IsUUID('4') organizationId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
