import { IsEmail, IsOptional, IsString, IsUUID, IsUrl, Length, Matches } from 'class-validator';

export class PlatformLoginDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
  @IsOptional() @IsString() @Length(6, 8) code?: string;
  @IsOptional() @IsString() @Length(10, 40) recoveryCode?: string;
}

export class EnableMfaDto {
  @IsString() @Length(6, 8) code!: string;
}

export class PlatformReasonDto {
  @IsString() @Length(3, 500) reason!: string;
}

export class UpdatePlatformOrganizationDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsUrl() logoUrl?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{2}[0-9]{1,2}$/) stateCode?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_+\-/]{1,64}$/) timezone?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) primaryColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) secondaryColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) accentColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) backgroundColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) surfaceColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) textColor?: string;
}

export class UpdatePlatformOwnerDto {
  @IsString() @Length(2, 120) ownerName!: string;
  @IsEmail() ownerEmail!: string;
}

export class CreatePlatformOrganizationDto {
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Length(2, 120) ownerName!: string;
  @IsEmail() ownerEmail!: string;
  @IsString() @Length(12, 128) ownerPassword!: string;
}

export class AuditQueryDto {
  @IsOptional() @IsUUID('4') organizationId?: string;
}
