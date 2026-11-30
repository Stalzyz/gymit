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

const PAYMENT_METHOD = /^(CASH|UPI|CARD|BANK_TRANSFER|CHEQUE|GATEWAY|OTHER)$/;
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export class FinanceRangeQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsUUID('4') accountId?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class FinanceReportQueryDto {
  @Matches(/^(income-expense|outstanding)$/) type: string = 'income-expense';
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CreateExpenseCategoryDto {
  @IsString() @Length(2, 120) name!: string;
  @IsOptional() @IsUUID('4') ledgerAccountId?: string;
}

export class CreateExpenseDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') categoryId?: string;
  @IsString() @Matches(MONEY) amount!: string;
  @IsString() @Matches(ISO_DATE) date!: string;
  @IsOptional() @Matches(PAYMENT_METHOD) paymentMethod?: string;
  @IsOptional() @IsString() @Length(1, 4000) description?: string;
  @IsOptional() @IsString() @Length(1, 512) fileKey?: string;
  @IsOptional() isRecurring?: boolean;
}

export class UpdateExpenseDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') categoryId?: string;
  @IsOptional() @IsString() @Matches(MONEY) amount?: string;
  @IsOptional() @IsString() @Matches(ISO_DATE) date?: string;
  @IsOptional() @Matches(PAYMENT_METHOD) paymentMethod?: string;
  @IsOptional() @IsString() @Length(1, 4000) description?: string;
  @IsOptional() @IsString() @Length(1, 512) fileKey?: string;
  @IsOptional() isRecurring?: boolean;
}

export class ReverseJournalEntryDto {
  @IsString() @Length(1, 500) reason!: string;
}
