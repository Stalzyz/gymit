import { Type } from 'class-transformer';
import {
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

const CHANNEL = /^(WHATSAPP|EMAIL)$/;
const PURPOSE = /^(MARKETING|UTILITY|AUTHENTICATION)$/;
const STATUS = /^(OPT_IN|OPT_OUT)$/;

export class SendNotificationDto {
  @IsString() @Matches(CHANNEL) channel!: string;
  @IsString() @Length(4, 254) recipient!: string;
  @IsString() @Matches(PURPOSE) purpose!: string;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @IsString() @Length(1, 120) templateName?: string;
  @IsOptional() @IsObject() templateVariables?: Record<string, string>;
  @IsOptional() @IsString() @Length(1, 4000) sessionText?: string;
  @IsOptional() @IsString() @Length(1, 200) subject?: string;
  @IsOptional() @IsString() @Length(1, 100_000) htmlContent?: string;
}

export class ListNotificationsDto {
  @IsOptional() @Matches(CHANNEL) channel?: string;
  @IsOptional() @IsString() @Length(1, 40) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SetConsentDto {
  @IsUUID('4') memberId!: string;
  @IsString() @Matches(CHANNEL) channel!: string;
  @IsString() @Matches(PURPOSE) purpose!: string;
  @IsString() @Matches(STATUS) status!: string;
  @IsString() @Length(1, 120) source!: string;
}

export class SuppressDto {
  @IsString() @Matches(CHANNEL) channel!: string;
  @IsString() @Length(4, 254) recipient!: string;
  @IsString() @Length(1, 500) reason!: string;
}
