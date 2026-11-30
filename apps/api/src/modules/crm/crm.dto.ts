import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';

const ENQUIRY_STATUS = /^(NEW|CONTACTED|QUALIFIED|FOLLOW_UP|TRIAL|CONVERTED|LOST)$/;
const ACTIVITY_TYPE = /^(CALL|WHATSAPP|EMAIL|VISIT|NOTE|STATUS_CHANGE|ASSIGNMENT)$/;
const TASK_STATUS = /^(PENDING|IN_PROGRESS|COMPLETED|CANCELLED)$/;
const TRIAL_STATUS = /^(SCHEDULED|COMPLETED|CANCELLED|NO_SHOW)$/;

export class CreateLeadSourceDto {
  @IsString() @Length(1, 120) name!: string;
}

export class ListEnquiriesQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Matches(ENQUIRY_STATUS) status?: string;
  @IsOptional() @IsUUID('4') sourceId?: string;
}

export class CreateEnquiryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') sourceId?: string;
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone!: string;
  @IsOptional() @IsString() @Length(1, 254) email?: string;
  @IsOptional() @IsString() @Length(1, 160) interestedIn?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) score?: number;
  @IsOptional() @IsUUID('4') assignTo?: string;
}

export class UpdateEnquiryDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
  @IsOptional() @IsString() @Length(1, 254) email?: string;
  @IsOptional() @IsString() @Length(1, 160) interestedIn?: string;
  @IsOptional() @Matches(ENQUIRY_STATUS) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) score?: number;
}

export class AssignLeadDto {
  @IsUUID('4') userId!: string;
  @IsOptional() @IsString() @Length(1, 4000) note?: string;
}

export class CreateLeadActivityDto {
  @Matches(ACTIVITY_TYPE) activityType!: string;
  @IsString() @Length(1, 4000) description!: string;
}

export class CreateFollowUpDto {
  @IsOptional() @IsUUID('4') assignedTo?: string;
  @IsDateString() dueAt!: string;
  @IsOptional() @IsString() @Length(1, 4000) note?: string;
}

export class CompleteFollowUpDto {
  @Matches(/^(COMPLETED|CANCELLED)$/) status!: string;
  @IsOptional() @IsString() @Length(1, 4000) note?: string;
}

export class ConvertEnquiryDto {
  @IsString() @Length(2, 40) @Matches(/^[A-Za-z0-9_-]+$/) memberCode!: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') planVersionId?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @Matches(/^\d+(\.\d{1,2})?$/) paidAmount?: string;
}

export class ListTasksQueryDto {
  @IsOptional() @Matches(TASK_STATUS) status?: string;
  @IsOptional() @IsUUID('4') assignedTo?: string;
}

export class CreateTaskDto {
  @IsString() @Length(1, 160) title!: string;
  @IsOptional() @IsString() @Length(1, 4000) description?: string;
  @IsOptional() @IsUUID('4') assignedTo?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @Matches(/^(enquiry|member|invoice)$/) relatedType?: string;
  @IsOptional() @IsUUID('4') relatedId?: string;
}

export class UpdateTaskDto {
  @IsOptional() @IsString() @Length(1, 160) title?: string;
  @IsOptional() @IsString() @Length(1, 4000) description?: string;
  @IsOptional() @IsUUID('4') assignedTo?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @Matches(TASK_STATUS) status?: string;
}

export class ListTrialsQueryDto {
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CreateTrialDto {
  @IsOptional() @IsUUID('4') enquiryId?: string;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsUUID('4') outletId!: string;
  @IsDateString() scheduledAt!: string;
  @IsOptional() @IsUUID('4') trainerId?: string;
  @IsOptional() @IsString() @Length(1, 4000) notes?: string;
}

export class UpdateTrialDto {
  @IsOptional() @Matches(TRIAL_STATUS) status?: string;
  @IsOptional() @IsDateString() scheduledAt?: string;
  @IsOptional() @IsString() @Length(1, 4000) notes?: string;
}
