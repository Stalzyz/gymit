import { Prisma } from '@prisma/client';

export type OrderDiscountType = 'NONE' | 'FIXED_AMOUNT' | 'PERCENTAGE';

export interface OrderLineInput {
  quantity: number;
  unitPrice: string;
  discountType?: OrderDiscountType;
  discountValue?: string;
  taxable?: boolean;
}

export interface OrderTaxInput {
  rate: string;
  compounded?: boolean;
}

export interface CalculatedOrderLine {
  quantity: number;
  unitPrice: string;
  discountType: OrderDiscountType;
  discountValue: string;
  discountedPrice: string;
  lineTotal: string;
  taxable: boolean;
}

export interface OrderTotals {
  lines: CalculatedOrderLine[];
  subtotal: string;
  tax: string;
  discount: string;
  grandTotal: string;
}

const D = (value: string | number | Prisma.Decimal): Prisma.Decimal => new Prisma.Decimal(String(value));
const round = (value: Prisma.Decimal): Prisma.Decimal => value.toDecimalPlaces(2);
const money = (value: Prisma.Decimal): string => value.toFixed(2);

export function calculateOrderLine(item: OrderLineInput): CalculatedOrderLine {
  const price = D(item.unitPrice);
  const quantity = D(item.quantity);
  const discountType = item.discountType && item.discountType !== 'NONE' ? item.discountType : 'NONE';
  const discountValue = D(item.discountValue ?? '0');
  const discountedPrice =
    discountType === 'FIXED_AMOUNT'
      ? price.minus(discountValue)
      : discountType === 'PERCENTAGE'
        ? price.minus(price.times(discountValue).dividedBy(100).toDecimalPlaces(2))
        : price;
  const normalizedDiscountedPrice = discountedPrice.lt(0) ? D(0) : discountedPrice;
  const lineTotal = round(normalizedDiscountedPrice.times(quantity));
  return {
    quantity: item.quantity,
    unitPrice: money(price),
    discountType,
    discountValue: money(discountValue),
    discountedPrice: money(normalizedDiscountedPrice),
    lineTotal: money(lineTotal),
    taxable: item.taxable ?? true,
  };
}

export function calculateOrderTotals(
  lines: OrderLineInput[],
  options: { discountType?: OrderDiscountType; discountValue?: string; taxRate?: string; collectTax?: boolean },
): OrderTotals {
  const calculated = lines.map((line) => calculateOrderLine(line));
  const subtotal = round(calculated.reduce((sum, line) => sum.plus(D(line.lineTotal)), D(0)));
  const discountType = options.discountType && options.discountType !== 'NONE' ? options.discountType : 'NONE';
  const discountValue = D(options.discountValue ?? '0');
  const discountTotal =
    discountType === 'FIXED_AMOUNT'
      ? round(discountValue)
      : discountType === 'PERCENTAGE'
        ? round(subtotal.times(discountValue).dividedBy(100))
        : D(0);
  const taxableSubtotal = round(
    calculated
      .filter((line) => line.taxable)
      .reduce((sum, line) => sum.plus(D(line.lineTotal)), D(0)),
  );
  const taxableDiscount = round(
    discountType === 'PERCENTAGE'
      ? discountTotal
      : discountTotal.lt(taxableSubtotal)
        ? discountTotal
        : taxableSubtotal,
  );
  const taxBase = round(taxableSubtotal.minus(taxableDiscount));
  const collectTax = options.collectTax ?? true;
  const taxRate = D(options.taxRate ?? '0');
  const tax = collectTax && taxRate.gt(0) ? round(taxBase.times(taxRate).dividedBy(100)) : D(0);
  const grandTotal = round(subtotal.plus(tax).minus(discountTotal));
  return {
    lines: calculated,
    subtotal: money(subtotal),
    tax: money(tax),
    discount: money(discountTotal),
    grandTotal: money(grandTotal),
  };
}
