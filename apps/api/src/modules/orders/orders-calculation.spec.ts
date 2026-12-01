import { describe, expect, it } from 'vitest';
import { calculateOrderTotals } from './orders-calculation';

describe('POS order money rules', () => {
  it('sums discounted line totals before tax', () => {
    const totals = calculateOrderTotals(
      [{ quantity: 2, unitPrice: '500.00', discountType: 'FIXED_AMOUNT', discountValue: '100', taxable: true }],
      { discountType: 'NONE', taxRate: '0', collectTax: false },
    );
    expect(totals.lines[0]?.lineTotal).toBe('800.00');
    expect(totals.subtotal).toBe('800.00');
    expect(totals.tax).toBe('0.00');
    expect(totals.grandTotal).toBe('800.00');
  });

  it('applies percentage line discounts and floors the discounted price at zero', () => {
    const totals = calculateOrderTotals(
      [{ quantity: 3, unitPrice: '200.00', discountType: 'PERCENTAGE', discountValue: '50', taxable: true }],
      { discountType: 'NONE', taxRate: '0', collectTax: false },
    );
    expect(totals.lines[0]?.discountedPrice).toBe('100.00');
    expect(totals.subtotal).toBe('300.00');
    expect(totals.grandTotal).toBe('300.00');
  });

  it('computes taxable totals after the order discount and applies the configured tax rate', () => {
    const totals = calculateOrderTotals([{ quantity: 2, unitPrice: '500.00', taxable: true }], {
      discountType: 'PERCENTAGE',
      discountValue: '10',
      taxRate: '5',
      collectTax: true,
    });
    expect(totals.subtotal).toBe('1000.00');
    expect(totals.discount).toBe('100.00');
    expect(totals.tax).toBe('45.00');
    expect(totals.grandTotal).toBe('945.00');
  });

  it('can disable tax collection', () => {
    const totals = calculateOrderTotals([{ quantity: 1, unitPrice: '500.00', taxable: true }], {
      discountType: 'NONE',
      taxRate: '5',
      collectTax: false,
    });
    expect(totals.tax).toBe('0.00');
    expect(totals.grandTotal).toBe('500.00');
  });
});
