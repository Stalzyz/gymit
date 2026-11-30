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

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const PAYMENT_METHOD = /^(CASH|UPI|CARD|BANK_TRANSFER|CHEQUE|GATEWAY|OTHER)$/;
const PAYMENT_STATUS = /^(PENDING|CAPTURED|FAILED|REFUNDED|PARTIALLY_REFUNDED)$/;

export class PaymentQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @Matches(PAYMENT_STATUS) status?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CreatePaymentDto {
  @IsOptional() @IsString() @Length(1, 160) reference?: string;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsString() @Matches(MONEY) amount!: string;
  @IsOptional() @Matches(PAYMENT_METHOD) method?: string;
  @IsOptional() @IsDateString() paidAt?: string;
  @IsOptional() @IsString() @Length(1, 4000) notes?: string;
  @IsOptional() autoAllocate?: boolean;
}

export class RefundPaymentDto {
  @IsString() @Matches(MONEY) amount!: string;
  @IsOptional() @IsString() @Length(1, 1000) reason?: string;
}

export class CreateCheckoutDto {
  @IsUUID('4') invoiceId!: string;
  @IsOptional() @IsString() @Matches(MONEY) amount?: string;
}

export class VerifyCheckoutDto {
  @IsString() @Length(1, 160) razorpayOrderId!: string;
  @IsString() @Length(1, 160) razorpayPaymentId!: string;
  @IsString() @Length(1, 200) razorpaySignature!: string;
}
