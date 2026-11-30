import { Type } from 'class-transformer';
import {
  IsArray,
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

const PROVIDER = /^(RESEND|SMTP|SES)$/;
const EVENT_TYPE = /^(SENT|DELIVERED|BOUNCE|COMPLAINT|OPEN|CLICK|UNSUBSCRIBE)$/;

export class ConnectEmailDto {
  @IsString() @Length(4, 254) senderEmail!: string;
  @IsString() @Matches(PROVIDER) provider!: string;
  @IsObject() secret!: Record<string, string>;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) dailyLimit?: number;
}

export class EmailTemplateDto {
  @IsString() @Length(2, 120) name!: string;
  @IsString() @Length(1, 200) subject!: string;
  @IsString() @Length(1, 100_000) htmlContent!: string;
  @IsOptional() @IsArray() @IsString({ each: true }) variablesJson?: string[];
}

export class UpdateEmailTemplateDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(1, 200) subject?: string;
  @IsOptional() @IsString() @Length(1, 100_000) htmlContent?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) variablesJson?: string[];
}

export class CreateEmailCampaignDto {
  @IsUUID('4') templateId!: string;
  @IsOptional() @IsUUID('4') accountId?: string;
  @IsString() @Length(2, 120) name!: string;
  @IsObject() audienceFilterJson!: Record<string, unknown>;
  @IsOptional() @IsDateString() scheduledAt?: string;
}

export class ScheduleEmailCampaignDto {
  @IsDateString() scheduledAt!: string;
}

export class ListEmailEventsDto {
  @IsOptional() @IsUUID('4') campaignId?: string;
  @IsOptional() @Matches(EVENT_TYPE) type?: string;
}
