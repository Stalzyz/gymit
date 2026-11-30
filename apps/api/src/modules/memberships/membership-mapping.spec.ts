import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysRemaining,
  isCheckinAllowed,
  mapMembership,
  todayUtc,
} from './membership-mapping';

const now = new Date('2026-11-29T12:30:00.000Z');

describe('membership date and response mapping', () => {
  it('adds calendar months and clamps end-of-month dates', () => {
    expect(addMonths(new Date('2026-01-31T00:00:00.000Z'), 1).toISOString()).toBe(
      '2026-02-28T00:00:00.000Z',
    );
    expect(addMonths(new Date('2024-01-31T00:00:00.000Z'), 1).toISOString()).toBe(
      '2024-02-29T00:00:00.000Z',
    );
    expect(addDays(new Date('2026-11-29T00:00:00.000Z'), 3).toISOString()).toBe(
      '2026-12-02T00:00:00.000Z',
    );
  });

  it('computes daysRemaining and check-in permission from status and expiry', () => {
    const soon = new Date('2026-12-02T00:00:00.000Z');
    const past = new Date('2026-11-28T00:00:00.000Z');
    expect(daysRemaining(soon, now)).toBe(3);
    expect(daysRemaining(todayUtc(now), now)).toBe(0);
    expect(isCheckinAllowed('ACTIVE', soon, now)).toBe(true);
    expect(isCheckinAllowed('EXPIRING', soon, now)).toBe(true);
    expect(isCheckinAllowed('FROZEN', soon, now)).toBe(false);
    expect(isCheckinAllowed('ACTIVE', past, now)).toBe(false);
  });

  it('maps money to strings and exposes computed fields', () => {
    const mapped = mapMembership(
      {
        id: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
        memberId: '33333333-3333-4333-8333-333333333333',
        planId: '44444444-4444-4444-8444-444444444444',
        planVersionId: '55555555-5555-4555-8555-555555555555',
        startDate: new Date('2026-11-29T00:00:00.000Z'),
        expiryDate: new Date('2026-12-02T00:00:00.000Z'),
        status: 'ACTIVE',
        paidAmount: new Prisma.Decimal('1500.00'),
        autoRenew: true,
        frozenDays: 3,
        createdAt: now,
        updatedAt: now,
        planVersion: {
          id: '55555555-5555-4555-8555-555555555555',
          version: 1,
          price: new Prisma.Decimal('1500.00'),
          taxRate: new Prisma.Decimal('0.1000'),
        },
      },
      now,
    ) as Record<string, unknown>;

    expect(mapped.paidAmount).toBe('1500');
    expect((mapped.planVersion as Record<string, unknown>).price).toBe('1500');
    expect(mapped.daysRemaining).toBe(3);
    expect(mapped.isCheckinAllowed).toBe(true);
    expect(JSON.stringify(mapped)).not.toContain('Decimal');
  });
});
