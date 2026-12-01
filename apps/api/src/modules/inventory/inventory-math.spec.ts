import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertStockMovementDirection,
  nextStockBalance,
  normalizeSku,
} from './inventory-math';

describe('inventory stock rules', () => {
  it('normalizes SKUs to a stable uppercase form', () => {
    expect(normalizeSku('  whey-1kg  ')).toBe('WHEY-1KG');
  });

  it('accepts inbound and outbound movement directions', () => {
    expect(() => assertStockMovementDirection('PURCHASE', 10)).not.toThrow();
    expect(() => assertStockMovementDirection('DAMAGE', -2)).not.toThrow();
  });

  it('rejects a mismatched movement direction', () => {
    expect(() => assertStockMovementDirection('PURCHASE', -1)).toThrow(BadRequestException);
    expect(() => assertStockMovementDirection('SALE', 1)).toThrow(BadRequestException);
    expect(() => assertStockMovementDirection('ADJUSTMENT_IN', 0)).toThrow(BadRequestException);
  });

  it('blocks adjustments below zero or below the reserved quantity', () => {
    expect(nextStockBalance({ quantityOnHand: 10, reservedQuantity: 2 }, -3)).toBe(7);
    expect(() => nextStockBalance({ quantityOnHand: 2, reservedQuantity: 0 }, -3)).toThrow(
      BadRequestException,
    );
    expect(() => nextStockBalance({ quantityOnHand: 10, reservedQuantity: 8 }, -3)).toThrow(
      BadRequestException,
    );
  });
});
