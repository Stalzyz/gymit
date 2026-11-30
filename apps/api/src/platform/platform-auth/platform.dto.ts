import { IsEmail, IsOptional, IsString, IsUUID, Length } from 'class-validator';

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

export class AuditQueryDto {
  @IsOptional() @IsUUID('4') organizationId?: string;
}
