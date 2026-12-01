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

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const TAX_RATE = /^\d{1,3}(\.\d{1,4})?$/;
const SKU = /^[A-Za-z0-9._-]{2,64}$/;
const UNIT_TYPE = /^(PIECE|BOX|KG|LITRE|SACHET|BOTTLE|SERVICE)$/;
const MOVEMENT_TYPE = /^(OPENING|PURCHASE|ADJUSTMENT_IN|ADJUSTMENT_OUT|DAMAGE|SALE|RETURN)$/;
const REFERENCE_TYPE = /^(PURCHASE|SALE|REFUND|AUDIT|MANUAL)$/;

export class ListProductsQueryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @Matches(/^(ACTIVE|ARCHIVED|ALL)$/) status?: string;
  @IsOptional() @IsString() @Length(1, 120) search?: string;
}

export class CreateRetailProductDto {
  @IsString() @Length(2, 64) @Matches(SKU) sku!: string;
  @IsString() @Length(2, 160) name!: string;
  @IsOptional() @IsString() @Length(1, 2000) description?: string;
  @IsOptional() @IsString() @Length(2, 80) category?: string;
  @IsOptional() @Matches(UNIT_TYPE) unitType?: string;
  @IsOptional() @IsString() @Length(1, 20) hsnCode?: string;
  @IsString() @Matches(MONEY) salePrice!: string;
  @IsOptional() @IsString() @Matches(MONEY) costPrice?: string;
  @IsOptional() @IsString() @Matches(TAX_RATE) taxRate?: string;
  @IsOptional() @IsBoolean() trackInventory?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) lowStockThreshold?: number;
}

export class UpdateRetailProductDto {
  @IsOptional() @IsString() @Length(2, 64) @Matches(SKU) sku?: string;
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Length(1, 2000) description?: string;
  @IsOptional() @IsString() @Length(2, 80) category?: string;
  @IsOptional() @Matches(UNIT_TYPE) unitType?: string;
  @IsOptional() @IsString() @Length(1, 20) hsnCode?: string;
  @IsOptional() @IsString() @Matches(MONEY) salePrice?: string;
  @IsOptional() @IsString() @Matches(MONEY) costPrice?: string;
  @IsOptional() @IsString() @Matches(TAX_RATE) taxRate?: string;
  @IsOptional() @IsBoolean() trackInventory?: boolean;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) lowStockThreshold?: number;
}

export class ListBalancesQueryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
}

export class AdjustStockDto {
  @IsUUID('4') outletId!: string;
  @Matches(MOVEMENT_TYPE) movementType!: string;
  @Type(() => Number) @IsInt() @Min(-1_000_000) @Max(1_000_000) quantityDelta!: number;
  @IsOptional() @IsString() @Length(1, 500) reason?: string;
  @IsOptional() @Matches(REFERENCE_TYPE) referenceType?: string;
  @IsOptional() @IsUUID('4') referenceId?: string;
}

export class ListMovementsQueryDto {
  @IsOptional() @IsUUID('4') outletId?: string;
  @IsOptional() @IsUUID('4') productId?: string;
  @IsOptional() @IsDateString() from?: string;
  @IsOptional() @IsDateString() to?: string;
}
