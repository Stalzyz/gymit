import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class ListTrainersQueryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(ACTIVE|INACTIVE)$/) status?: string;
}

export class CreateTrainerDto {
  @IsUUID('4') organizationUserId!: string;
  @IsUUID('4') outletId!: string;
  @IsOptional() @IsString() @Length(1, 160) specialization?: string | null;
  @IsOptional() @IsString() @Length(1, 1000) bio?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @Length(1, 200, { each: true })
  certifications?: string[];
}

export class UpdateTrainerDto {
  @IsOptional() @Matches(/^(ACTIVE|INACTIVE)$/) status?: string;
  @IsOptional() @IsString() @Length(1, 160) specialization?: string | null;
  @IsOptional() @IsString() @Length(1, 1000) bio?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @Length(1, 200, { each: true })
  certifications?: string[];
}

export class CreateAvailabilityDto {
  @Type(() => Number) @IsInt() @Min(0) @Max(6) dayOfWeek!: number;
  @Matches(TIME_OF_DAY) startTime!: string;
  @Matches(TIME_OF_DAY) endTime!: string;
}

export class CreateTrainerAssignmentDto {
  @IsUUID('4') memberId!: string;
  @IsOptional() @Matches(ISO_DATETIME) endsAt?: string | null;
}

export class ListSessionsQueryDto {
  @IsOptional() @IsUUID('4') trainerId?: string;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @Matches(ISO_DATETIME) from?: string;
  @IsOptional() @Matches(ISO_DATETIME) to?: string;
}

export class CreateTrainerSessionDto {
  @IsUUID('4') trainerId!: string;
  @IsOptional() @IsUUID('4') memberId?: string | null;
  @IsUUID('4') outletId!: string;
  @IsString() @Length(2, 160) title!: string;
  @Matches(ISO_DATETIME) scheduledAt!: string;
  @Type(() => Number) @IsInt() @Min(15) @Max(480) durationMinutes!: number;
}

export class CreateExerciseDto {
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsString() @Length(1, 80) muscleGroup?: string | null;
  @IsOptional() @IsString() @Length(1, 80) equipment?: string | null;
  @IsOptional() @IsString() @Length(1, 1000) description?: string | null;
}

export class CreateWorkoutPlanDto {
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsString() @Length(1, 1000) description?: string | null;
}

export class WorkoutPlanItemDto {
  @IsUUID('4') exerciseId!: string;
  @Type(() => Number) @IsInt() @Min(0) @Max(6) dayIndex!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) sets?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) reps?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3600) restSeconds?: number | null;
  @IsOptional() @IsString() @Length(1, 1000) notes?: string | null;
}

export class WorkoutPlanItemsDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => WorkoutPlanItemDto)
  items!: WorkoutPlanItemDto[];
}

export class CreateDietPlanDto {
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsString() @Length(1, 1000) description?: string | null;
}

export class DietMealDto {
  @Matches(/^(BREAKFAST|LUNCH|DINNER|SNACK)$/) mealType!: string;
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @Length(1, 500, { each: true })
  foods!: string[];
  @IsOptional() @IsString() @Length(1, 1000) notes?: string | null;
}

export class DietMealsDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => DietMealDto)
  meals!: DietMealDto[];
}

export class AssignPlanDto {
  @IsUUID('4') memberId!: string;
  @Matches(DATE_ONLY) startDate!: string;
  @IsOptional() @Matches(DATE_ONLY) endDate?: string | null;
}

export class CreateMeasurementDto {
  @Matches(ISO_DATETIME) measuredAt!: string;
  @IsOptional() @Matches(/^\d{1,6}(\.\d{1,2})?$/) weightKg?: string | null;
  @IsOptional() @Matches(/^\d{1,5}(\.\d{1,2})?$/) bodyFatPct?: string | null;
  @IsOptional() @Matches(/^\d{1,5}(\.\d{1,2})?$/) bmi?: string | null;
  @IsOptional() @IsString() @Length(1, 1000) notes?: string | null;
}

export class ListClassesQueryDto {
  @IsOptional() @Matches(ISO_DATETIME) from?: string;
  @IsOptional() @Matches(ISO_DATETIME) to?: string;
}

export class CreateClassDto {
  @IsUUID('4') outletId!: string;
  @IsOptional() @IsUUID('4') trainerId?: string | null;
  @IsString() @Length(2, 160) title!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity!: number;
  @Matches(ISO_DATETIME) startAt!: string;
  @Matches(ISO_DATETIME) endAt!: string;
  @IsOptional() @IsString() @Length(1, 200) recurrenceRule?: string | null;
}

export class BookClassDto {
  @IsUUID('4') memberId!: string;
}
