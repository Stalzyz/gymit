import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

export class CreateMembershipPlanDto {
  @IsString() @Length(2, 120) name!: string;
  @Matches(/^(MEMBERSHIP|PT|SERVICE)$/) category!: string;
  @Type(() => Number) @IsInt() @Min(1) durationMonths!: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) initialPrice!: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(1) taxRate?: number;
}

export class UpdateMembershipPlanDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @Matches(/^(MEMBERSHIP|PT|SERVICE)$/) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) durationMonths?: number;
  @IsOptional() @Matches(/^(ACTIVE|ARCHIVED)$/) status?: string;
}

export class CreatePlanVersionDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price!: number;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(1) taxRate?: number;
  @IsOptional() @IsDateString() effectiveFrom?: string;
}
