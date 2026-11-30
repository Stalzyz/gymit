import { Prisma } from '@prisma/client';

export interface TaxableItemInput {
  itemType: string;
  itemId?: string;
  description: string;
  quantity?: string;
  unitPrice: string;
  taxRate?: string;
  hsnSacCode?: string;
}

export interface CalculatedItem {
  itemType: string;
  itemId: string | null;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  taxAmount: string;
  hsnSacCode: string | null;
  amount: string;
  baseAmount: string;
}

export interface TaxLine {
  label: 'CGST' | 'SGST' | 'IGST';
  rate: string;
  amount: string;
}

export interface TaxBreakup {
  lines: TaxLine[];
  taxableAmount: string;
  totalTax: string;
}

export interface InvoiceTotals {
  items: CalculatedItem[];
  subtotal: string;
  tax: string;
  total: string;
  breakup: TaxBreakup | null;
}

const D = (value: string | undefined): Prisma.Decimal =>
  new Prisma.Decimal(value ?? '0');
const money = (value: Prisma.Decimal): string => value.toDecimalPlaces(2).toFixed(2);

/** Exclusive GST: rate is a percent, CGST/SGST split intra-state and IGST inter-state. */
export function calculateInvoiceTotals(
  items: TaxableItemInput[],
  organizationStateCode: string | null,
  customerStateCode?: string,
): InvoiceTotals {
  const hasTax = items.some((item) => D(item.taxRate).greaterThan(0));
  if (hasTax && (!organizationStateCode || !customerStateCode)) {
    throw new Error('ORG_STATE_CODE_REQUIRED');
  }
  const intraState =
    hasTax && organizationStateCode!.toUpperCase() === customerStateCode!.toUpperCase();

  let subtotal = new Prisma.Decimal(0);
  let tax = new Prisma.Decimal(0);
  const calculated: CalculatedItem[] = items.map((item) => {
    const quantity = D(item.quantity ?? '1');
    const unitPrice = D(item.unitPrice);
    const rate = D(item.taxRate);
    const baseAmount = quantity.times(unitPrice).toDecimalPlaces(2);
    const itemTax = baseAmount.times(rate).dividedBy(100).toDecimalPlaces(2);
    subtotal = subtotal.plus(baseAmount);
    tax = tax.plus(itemTax);
    return {
      itemType: item.itemType,
      itemId: item.itemId ?? null,
      description: item.description,
      quantity: quantity.toFixed(2),
      unitPrice: money(unitPrice),
      taxRate: rate.toFixed(4),
      taxAmount: money(itemTax),
      hsnSacCode: item.hsnSacCode ?? null,
      amount: money(baseAmount.plus(itemTax)),
      baseAmount: money(baseAmount),
    };
  });

  subtotal = subtotal.toDecimalPlaces(2);
  tax = tax.toDecimalPlaces(2);
  const total = subtotal.plus(tax).toDecimalPlaces(2);

  const breakup: TaxBreakup | null = tax.greaterThan(0)
    ? {
        taxableAmount: money(subtotal),
        totalTax: money(tax),
        lines: intraState
          ? [
              {
                label: 'CGST',
                rate: (D(items.find((item) => D(item.taxRate).greaterThan(0))?.taxRate)
                  .dividedBy(2)
                  .toFixed(4)),
                amount: money(tax.dividedBy(2)),
              },
              {
                label: 'SGST',
                rate: (D(items.find((item) => D(item.taxRate).greaterThan(0))?.taxRate)
                  .dividedBy(2)
                  .toFixed(4)),
                amount: money(tax.minus(tax.dividedBy(2).toDecimalPlaces(2))),
              },
            ]
          : [
              {
                label: 'IGST',
                rate: D(items.find((item) => D(item.taxRate).greaterThan(0))?.taxRate).toFixed(4),
                amount: money(tax),
              },
            ],
      }
    : null;

  return {
    items: calculated,
    subtotal: money(subtotal),
    tax: money(tax),
    total: money(total),
    breakup,
  };
}

/** Indian financial year: April to March, rendered as 2026-27. */
export function indianFiscalYear(date: Date): string {
  const year = date.getUTCFullYear();
  const start = date.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}
