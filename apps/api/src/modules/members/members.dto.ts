import { Type } from 'class-transformer';
import {
  IsBoolean,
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

export class ListMembersQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @Length(1, 120) search?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(ACTIVE|INACTIVE|SUSPENDED)$/) status?: string;
}

export class CreateMemberDto {
  @IsString() @Length(2, 40) @Matches(/^[A-Za-z0-9_-]+$/) memberCode!: string;
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone!: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() @Length(1, 20) gender?: string;
  @IsOptional() @IsDateString() dob?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
}

export class UpdateMemberDto {
  @IsOptional() @IsString() @Length(2, 40) @Matches(/^[A-Za-z0-9_-]+$/) memberCode?: string;
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() @Length(1, 20) gender?: string;
  @IsOptional() @IsDateString() dob?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(ACTIVE|INACTIVE|SUSPENDED)$/) status?: string;
}

export class UpsertMemberProfileDto {
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() @Length(2, 160) emergencyContactName?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) emergencyContactPhone?: string;
  @IsOptional() @IsString() medicalNotes?: string;
  @IsOptional() @IsString() goals?: string;
}

export class CreateMemberNoteDto {
  @IsString() @Length(1, 4000) note!: string;
  @IsOptional() @IsBoolean() isPinned?: boolean;
}

export class CreateMemberTagDto {
  @IsString() @Length(1, 80) name!: string;
}

export class AssignMemberTagDto {
  @IsUUID('4') tagId!: string;
}

export class CreateMemberDocumentDto {
  @IsString() @Length(1, 512) fileKey!: string;
  @IsString() @Length(1, 60) documentType!: string;
}
