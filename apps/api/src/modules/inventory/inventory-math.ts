import { BadRequestException } from '@nestjs/common';
import type { StockMovementType } from '@gym-saas/types';

const DIRECTION: Record<StockMovementType, 1 | -1> = {
  OPENING: 1,
  PURCHASE: 1,
  ADJUSTMENT_IN: 1,
  RETURN: 1,
  ADJUSTMENT_OUT: -1,
  DAMAGE: -1,
  SALE: -1,
};

export function normalizeSku(value: string): string {
  return value.trim().toUpperCase();
}

export function assertStockMovementDirection(type: StockMovementType, quantityDelta: number): void {
  const direction = DIRECTION[type];
  if (!direction) {
    throw new BadRequestException({
      code: 'STOCK_MOVEMENT_TYPE_INVALID',
      message: 'Unknown stock movement type',
    });
  }
  const valid = direction === 1 ? quantityDelta > 0 : quantityDelta < 0;
  if (!valid) {
    throw new BadRequestException({
      code: 'STOCK_MOVEMENT_DIRECTION_INVALID',
      message: `${type} requires a ${direction === 1 ? 'positive' : 'negative'} quantity delta`,
    });
  }
}

export function nextStockBalance(
  current: { quantityOnHand: number; reservedQuantity: number },
  quantityDelta: number,
): number {
  const next = current.quantityOnHand + quantityDelta;
  if (next < 0 || next < current.reservedQuantity) {
    throw new BadRequestException({
      code: 'INSUFFICIENT_STOCK',
      message: 'Stock adjustment would exceed available quantity',
    });
  }
  return next;
}
