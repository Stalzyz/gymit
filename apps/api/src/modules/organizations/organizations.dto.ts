import { IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

const SAFE_IMAGE_SRC_REGEX = /^(https?:\/\/\S+|data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+)$/i;

export class CreateOrganizationDto {
  @IsString() @Length(2, 160) name!: string;
}

export class UpdateOrganizationDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{2}[0-9]{1,2}$/) stateCode?: string;
  @IsOptional() @IsString() @MaxLength(500_000) @Matches(SAFE_IMAGE_SRC_REGEX) logoUrl?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_+\-/]{1,64}$/) timezone?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) primaryColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) secondaryColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) accentColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) backgroundColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) surfaceColor?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9A-Fa-f]{6}$/) textColor?: string;

  // GST & Invoice settings
  @IsOptional() @IsString() @MaxLength(160) legalName?: string;
  @IsOptional() @IsString() @MaxLength(20) gstin?: string;
  @IsOptional() @IsString() @MaxLength(20) pan?: string;
  @IsOptional() @IsString() @MaxLength(500) billingAddress?: string;
  @IsOptional() @IsString() @MaxLength(16) sacCode?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) defaultTaxRate?: number;
  @IsOptional() @IsString() @MaxLength(24) invoicePrefix?: string;
  @IsOptional() @IsString() @MaxLength(1000) invoiceTerms?: string;

  // Bank & UPI QR payment details
  @IsOptional() @IsString() @MaxLength(120) bankName?: string;
  @IsOptional() @IsString() @MaxLength(120) accountHolder?: string;
  @IsOptional() @IsString() @MaxLength(40) accountNumber?: string;
  @IsOptional() @IsString() @MaxLength(20) ifscCode?: string;
  @IsOptional() @IsString() @MaxLength(120) upiId?: string;
  @IsOptional() @IsString() @MaxLength(500_000) @Matches(SAFE_IMAGE_SRC_REGEX) paymentQrUrl?: string;
  @IsOptional() @IsString() @MaxLength(200) address?: string;
  @IsOptional() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @IsString() @MaxLength(50) addressStateCode?: string;
  @IsOptional() @IsString() @MaxLength(10) postalCode?: string;
  @IsOptional() @IsString() @MaxLength(160) email?: string;
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(30) whatsappNumber?: string;
}
