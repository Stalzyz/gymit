import { Type } from 'class-transformer';
import {
  IsBoolean, IsDateString, IsInt, IsObject, IsOptional, IsString,
  IsUUID, Length, Matches, Max, Min,
} from 'class-validator';
import type { AutomationGraph } from '@gym-saas/types';

export class CreateWorkflowDto {
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsString() @Length(0, 2000) description?: string;
  @IsString() @Length(1, 120) triggerType!: string;
  @IsObject() graph!: AutomationGraph;
  @IsOptional() @IsObject() triggerConfig?: Record<string, unknown>;
}

export class UpdateWorkflowDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsString() @Length(1, 120) triggerType?: string;
  @IsOptional() @IsObject() graph?: AutomationGraph;
  @IsOptional() @IsObject() triggerConfig?: Record<string, unknown>;
}

export class GraphDto {
  @IsObject() graph!: AutomationGraph;
}

export class TestWorkflowDto {
  @IsOptional() @IsString() @Length(1, 120) eventType?: string;
  @IsOptional() @IsObject() payload?: Record<string, unknown>;
  @IsOptional() @IsUUID() memberId?: string;
}

export class DuplicateWorkflowDto {
  @IsString() @Length(2, 160) name!: string;
}

export class ListExecutionsDto {
  @IsOptional() @IsUUID() workflowId?: string;
  @IsOptional() @IsString() @Matches(/^(PENDING|RUNNING|WAITING|COMPLETED|FAILED|CANCELLED)$/)
  status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class PublishEventDto {
  @IsUUID() eventId!: string;
  @IsString() @Length(1, 120) type!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) version?: number;
  @IsDateString() occurredAt!: string;
  @IsObject() entity!: { type: string; id: string };
  @IsOptional() @IsUUID() outletId?: string;
  @IsObject() payload?: Record<string, unknown>;
}

export class CreateScheduleDto {
  @IsString() @Length(2, 120) name!: string;
  @IsString() @Length(4, 200) rrule!: string;
  @IsDateString() nextRunAt!: string;
  @IsOptional() @IsObject() config?: Record<string, unknown>;
}

export class UpdateScheduleDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(4, 200) rrule?: string;
  @IsOptional() @IsDateString() nextRunAt?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class SetWebhookSecretDto {
  @IsString() @Length(1, 80) nodeId!: string;
  @IsString() @Length(8, 512) secret!: string;
}

export class StartRetryDto {
  @IsOptional() @IsString() @Length(1, 80) nodeId?: string;
}
