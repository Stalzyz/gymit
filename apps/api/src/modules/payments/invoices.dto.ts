import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const PERCENT = /^(100(\.0{1,4})?|[1-9]?\d(\.\d{1,4})?)$/;
const ITEM_TYPE = /^(MEMBERSHIP|PT|SERVICE|MANUAL)$/;

export class InvoiceItemDto {
  @IsString() @Matches(ITEM_TYPE) itemType!: string;
  @IsOptional() @IsUUID('4') itemId?: string;
  @IsString() @Length(1, 255) description!: string;
  @IsOptional() @IsString() @Matches(MONEY) quantity?: string;
  @IsString() @Matches(MONEY) unitPrice!: string;
  @IsOptional() @IsString() @Matches(PERCENT) taxRate?: string;
  @IsOptional() @IsString() @Length(1, 20) hsnSacCode?: string;
}

export class CreateInvoiceDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsString() @Length(2, 160) customerName!: string;
  @IsOptional() @IsString() @Length(2, 10) customerStateCode?: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsString() @Length(1, 4000) notes?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => InvoiceItemDto)
  items!: InvoiceItemDto[];
  @IsOptional() @IsBoolean() issue?: boolean;
}

export class InvoiceQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsUUID('4') memberId?: string;
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(DRAFT|ISSUED|PAID|PARTIAL|VOID)$/) status?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}

export class CreditNoteDto {
  @IsString() @Length(1, 60) number!: string;
  @IsString() @Matches(MONEY) amount!: string;
  @IsOptional() @IsString() @Length(1, 1000) reason?: string;
}
