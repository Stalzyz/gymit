import { IsEmail, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

export class RegisterDto {
  @IsString() @Length(2, 120) name!: string;
  @IsEmail() @Length(5, 254) email!: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
  @IsString() @Length(12, 128) password!: string;
  @IsString() @Length(2, 120) organizationName!: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() password!: string;
  @IsOptional() @IsString() @Length(6, 12) code?: string;
  @IsOptional() @IsString() @Length(8, 80) recoveryCode?: string;
}

export class EnableUserMfaDto {
  @IsString() @Length(6, 12) code!: string;
}

export class DisableUserMfaDto {
  @IsString() @Length(6, 12) code!: string;
}

export class RefreshDto {
  // The refresh token travels in an httpOnly cookie. An empty body is expected.
}

export class ForgotPasswordDto {
  @IsEmail() email!: string;
}

export class ResetPasswordDto {
  @IsString() @Length(20, 200) token!: string;
  @IsString() @Length(12, 128) password!: string;
}

export class SwitchOrganizationDto {
  @IsUUID() organizationId!: string;
  @IsOptional() @IsUUID() outletId?: string;
}
