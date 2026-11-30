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
  ValidateNested,
} from 'class-validator';

const PHONE = /^[0-9+\s-]{8,20}$/;
const TEMPLATE_STATUS = /^(PENDING|APPROVED|REJECTED|DISABLED)$/;
const TEMPLATE_CATEGORY = /^(MARKETING|UTILITY|AUTHENTICATION)$/;
const MESSAGE_STATUS = /^(QUEUED|SENT|DELIVERED|READ|FAILED)$/;
const CAMPAIGN_STATUS = /^(DRAFT|SCHEDULED|SENDING|SENT|CANCELLED)$/;

export class ConnectWhatsAppDto {
  @IsString() @Length(4, 80) wabaId!: string;
  @IsString() @Length(4, 80) phoneNumberId!: string;
  @IsString() @Length(8, 4096) accessToken!: string;
  @IsOptional() @IsString() @Length(1, 80) businessId?: string;
  @IsString() @Matches(PHONE) displayPhone!: string;
}

export class TemplateItemDto {
  @IsString() @Length(1, 120) metaTemplateId!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsString() @Matches(TEMPLATE_CATEGORY) category!: string;
  @IsString() @Matches(TEMPLATE_STATUS) status!: string;
  @IsOptional() @IsString() @Length(2, 10) language?: string;
  @IsOptional() @IsObject() componentsJson?: Record<string, unknown>;
}

export class SyncTemplatesDto {
  @IsUUID('4') accountId!: string;
  @IsArray() @ValidateNested({ each: true }) @Type(() => TemplateItemDto)
  templates!: TemplateItemDto[];
}

export class SendWhatsAppDto {
  @IsString() @Matches(PHONE) recipient!: string;
  @IsOptional() @IsString() @Length(1, 120) templateName?: string;
  @IsOptional() @IsObject() templateVariables?: Record<string, string>;
  @IsOptional() @IsString() @Length(1, 4000) sessionText?: string;
}

export class ListWhatsAppMessagesDto {
  @IsOptional() @IsUUID('4') accountId?: string;
  @IsOptional() @Matches(MESSAGE_STATUS) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AssignConversationDto {
  @IsOptional() @IsUUID('4') assignedUserId?: string | null;
}

export class ConversationReplyDto {
  @IsString() @Length(1, 4000) content!: string;
}

export class CreateWhatsAppCampaignDto {
  @IsUUID('4') accountId!: string;
  @IsUUID('4') templateId!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsObject() audienceFilterJson!: Record<string, unknown>;
  @IsOptional() @IsDateString() scheduledAt?: string;
}

export class ScheduleCampaignDto {
  @IsDateString() scheduledAt!: string;
}

export class ListCampaignsDto {
  @IsOptional() @Matches(CAMPAIGN_STATUS) status?: string;
}
