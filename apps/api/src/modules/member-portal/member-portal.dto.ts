import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Max,
  Matches,
  Min,
} from 'class-validator';

export class MemberLoginDto {
  @IsEmail() @Length(5, 254) email!: string;
  @IsString() @Length(1, 128) password!: string;
}

export class CreateMemberInvitationDto {
  @IsUUID('4') memberId!: string;
  @IsOptional() @IsEmail() @Length(5, 254) email?: string;
}

export class AcceptMemberInvitationDto {
  @IsString() @Length(20, 200) token!: string;
  @IsOptional() @IsString() @Length(12, 128) password?: string;
  @IsOptional() @IsString() @Length(2, 120) name?: string;
}

export class UpdateMemberProfileDto {
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
  @IsOptional() @IsEmail() @Length(5, 254) email?: string;
  @IsOptional() @IsString() @Length(1, 20) gender?: string | null;
  @IsOptional() @IsDateString() dob?: string | null;
  @IsOptional() @IsString() @Length(0, 1000) address?: string | null;
  @IsOptional() @IsString() @Length(0, 160) emergencyContactName?: string | null;
  @IsOptional() @IsString() @Length(0, 20) emergencyContactPhone?: string | null;
  @IsOptional() @IsString() @Length(0, 1000) medicalNotes?: string | null;
  @IsOptional() @IsString() @Length(0, 1000) goals?: string | null;
}

export class RegisterMemberDeviceDto {
  @IsEnum(['WEB', 'ANDROID', 'IOS']) platform!: 'WEB' | 'ANDROID' | 'IOS';
  @IsString() @Length(20, 512) token!: string;
}

export class CreateMemberSupportDto {
  @IsString() @Length(2, 160) subject!: string;
  @IsString() @Length(5, 4000) message!: string;
}

export class CreateMemberReferralDto {
  @IsOptional() @IsEmail() @Length(5, 254) invitedEmail?: string;
}

export class MemberRenewalDto {
  @IsOptional() @IsUUID('4') planVersionId?: string;
}

export class MemberPageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SubmitClassFeedbackDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @Length(0, 2000) comment?: string;
}

export class SubmitHealthQuestionnaireDto {
  @IsObject() answers!: Record<string, unknown>;
}
