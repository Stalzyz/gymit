import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';
import { RegisterDto } from './auth.dto';

/** Why a code was requested. Controllers choose the value; the service never infers it. */
export const OTP_PURPOSES = [
  'LOGIN',
  'REGISTRATION',
  'EMAIL_VERIFICATION',
  'WHATSAPP_VERIFICATION',
  'PASSWORD_RESET',
] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const OTP_CHANNELS = ['EMAIL', 'WHATSAPP'] as const;
export type OtpChannel = (typeof OTP_CHANNELS)[number];

/** USER is a global identity; MEMBER is a tenant-scoped portal identity. */
export const OTP_AUDIENCES = ['USER', 'MEMBER'] as const;
export type OtpAudience = (typeof OTP_AUDIENCES)[number];

export class OtpRequestDto {
  @IsIn(OTP_PURPOSES) purpose!: OtpPurpose;
  @IsIn(OTP_CHANNELS) channel!: OtpChannel;
  @IsIn(OTP_AUDIENCES) audience!: OtpAudience;
  /** Email address or E.164 WhatsApp number, depending on channel. */
  @IsString() @Length(3, 254) contact!: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsUUID() memberId?: string;
  @IsOptional() @IsUUID() organizationId?: string;
}

export class OtpResendDto {
  @IsString() @Length(20, 128) challengeId!: string;
}

export class OtpVerifyDto {
  @IsString() @Length(20, 128) challengeId!: string;
  @IsString() @Length(6, 6) @Matches(/^[0-9]{6}$/) code!: string;
}

/** Google authorization-code requests: no ID token is ever accepted from a browser. */
export class GoogleAuthorizationDto {
  @IsIn(OTP_PURPOSES) purpose!: OtpPurpose;
  @IsIn(OTP_AUDIENCES) audience!: OtpAudience;
}

export class GoogleCallbackDto {
  @IsString() @Length(1, 512) code!: string;
  @IsString() @Length(1, 128) state!: string;
}

// --- Public (frontend) contract ------------------------------------------------
// These DTOs are the only HTTP surface. They map to the internal enums above;
// callers never see the internal purposes or audiences.

export const EXTERNAL_AUTH_AUDIENCES = ['STAFF', 'MEMBER', 'PLATFORM'] as const;
export type ExternalAuthAudience = (typeof EXTERNAL_AUTH_AUDIENCES)[number];

export const EXTERNAL_OTP_PURPOSES = [
  'EMAIL_VERIFICATION',
  'PASSWORDLESS_LOGIN',
  'PASSWORD_RECOVERY',
  'WHATSAPP_VERIFICATION',
  'WHATSAPP_LOGIN',
] as const;
export type ExternalOtpPurpose = (typeof EXTERNAL_OTP_PURPOSES)[number];

export class AuthOtpRequestDto {
  @IsIn(EXTERNAL_AUTH_AUDIENCES) audience!: ExternalAuthAudience;
  @IsIn(OTP_CHANNELS) channel!: OtpChannel;
  @IsIn(EXTERNAL_OTP_PURPOSES) purpose!: ExternalOtpPurpose;
  @IsOptional() @IsEmail() @Length(5, 254) email?: string;
  @IsOptional() @IsString() @Length(8, 20) whatsappNumber?: string;
}

export class AuthOtpResendDto {
  @IsString() @Length(20, 128) challengeId!: string;
}

/** `code` is the six-digit OTP; `mfaCode`/`recoveryCode` are the platform second factor. */
export class AuthOtpVerifyDto {
  @IsString() @Length(20, 128) challengeId!: string;
  @IsOptional() @IsString() @Length(6, 6) @Matches(/^[0-9]{6}$/) code?: string;
  @IsOptional() @IsString() @Length(6, 8) mfaCode?: string;
  @IsOptional() @IsString() @Length(10, 80) recoveryCode?: string;
}

export class GoogleStartDto {
  @IsIn(EXTERNAL_AUTH_AUDIENCES) audience!: ExternalAuthAudience;
  @IsIn(['LOGIN', 'LINK'] as const) purpose!: 'LOGIN' | 'LINK';
}

export class RegisterWithVerificationDto extends RegisterDto {
  @IsOptional() @Matches(/^\+?[0-9]{8,15}$/) whatsappNumber?: string;
  @IsOptional() @IsBoolean() skipWhatsappVerification?: boolean;
}

/** Accepts either the emailed token or a verified OTP challenge. */
export class PasswordResetWithOtpDto {
  @IsOptional() @IsString() @Length(20, 200) token?: string;
  @IsOptional() @IsString() @Length(20, 128) challengeId?: string;
  @IsOptional() @IsString() @Length(6, 6) @Matches(/^[0-9]{6}$/) code?: string;
  @IsString() @Length(12, 128) password!: string;
}
