import { Prisma } from '@prisma/client';

export interface AllocatableInvoice {
  id: string;
  total: Prisma.Decimal;
  allocated: Prisma.Decimal;
  credited: Prisma.Decimal;
  issuedAt: Date | null;
  createdAt: Date;
}

export interface AllocationResult {
  invoiceId: string;
  amount: string;
}

export interface AllocationPlan {
  allocations: AllocationResult[];
  remaining: string;
}

const money = (value: Prisma.Decimal): string => value.toDecimalPlaces(2).toFixed(2);

/**
 * Approved policy: oldest unpaid invoice first; anything left over stays as an
 * unallocated advance on the payment. Credit notes reduce the amount due.
 */
export function planFifoAllocation(
  invoices: AllocatableInvoice[],
  paymentAmount: Prisma.Decimal,
): AllocationPlan {
  const ordered = [...invoices].sort((a, b) => {
    const aTime = (a.issuedAt ?? a.createdAt).getTime();
    const bTime = (b.issuedAt ?? b.createdAt).getTime();
    return aTime - bTime || a.id.localeCompare(b.id);
  });

  let remaining = paymentAmount;
  const allocations: AllocationResult[] = [];
  for (const invoice of ordered) {
    if (remaining.lte(0)) break;
    const due = invoice.total.minus(invoice.allocated).minus(invoice.credited);
    if (due.lte(0)) continue;
    const amount = Prisma.Decimal.min(due, remaining).toDecimalPlaces(2);
    allocations.push({ invoiceId: invoice.id, amount: money(amount) });
    remaining = remaining.minus(amount);
  }
  return { allocations, remaining: money(remaining) };
}
