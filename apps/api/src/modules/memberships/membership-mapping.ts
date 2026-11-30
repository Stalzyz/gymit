import type { Prisma } from '@prisma/client';

export const DAY_MS = 86_400_000;

type Money = Prisma.Decimal | string | number;

export const moneyString = (value: Money): string => value.toString();

export const startOfUtcDay = (value: Date): Date =>
  new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));

export const todayUtc = (now: Date = new Date()): Date => startOfUtcDay(now);

export const parseDateOnly = (value: string | undefined, now: Date = new Date()): Date =>
  value === undefined ? todayUtc(now) : startOfUtcDay(new Date(value));

export const addDays = (date: Date, days: number): Date =>
  new Date(startOfUtcDay(date).getTime() + days * DAY_MS);

/** Calendar-month addition with end-of-month clamping (Jan 31 + 1 month = Feb 28/29). */
export const addMonths = (date: Date, months: number): Date => {
  const source = startOfUtcDay(date);
  const target = new Date(Date.UTC(source.getUTCFullYear(), source.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      Math.min(source.getUTCDate(), lastDay),
    ),
  );
};

export const daysRemaining = (expiryDate: Date, now: Date = new Date()): number =>
  Math.ceil((startOfUtcDay(expiryDate).getTime() - todayUtc(now).getTime()) / DAY_MS);

export const isCheckinAllowed = (status: string, expiryDate: Date, now: Date = new Date()): boolean =>
  (status === 'ACTIVE' || status === 'EXPIRING') && daysRemaining(expiryDate, now) >= 0;

export interface MembershipFreezeForMapping {
  id: string;
  membershipId: string;
  startDate: Date;
  endDate: Date;
  reason: string | null;
  createdBy: string;
  createdAt: Date;
}

export interface MembershipHistoryForMapping {
  id: string;
  membershipId: string;
  eventType: string;
  oldValue: Prisma.JsonValue;
  newValue: Prisma.JsonValue;
  actorId: string;
  occurredAt: Date;
}

export interface MembershipForMapping {
  id: string;
  organizationId: string;
  memberId: string;
  planId: string;
  planVersionId: string;
  startDate: Date;
  expiryDate: Date;
  status: string;
  paidAmount: Prisma.Decimal;
  autoRenew: boolean;
  frozenDays: number;
  createdAt: Date;
  updatedAt: Date;
  member?: { id: string; memberCode: string; name: string; outletId?: string | null } | null;
  plan?: { id: string; name: string; category: string; durationMonths: number } | null;
  planVersion?: {
    id: string;
    version: number;
    price: Prisma.Decimal;
    taxRate: Prisma.Decimal;
  } | null;
  freezes?: MembershipFreezeForMapping[];
  history?: MembershipHistoryForMapping[];
}

export const membershipSnapshot = (
  membership: Pick<
    MembershipForMapping,
    | 'id'
    | 'status'
    | 'startDate'
    | 'expiryDate'
    | 'paidAmount'
    | 'autoRenew'
    | 'frozenDays'
    | 'planId'
    | 'planVersionId'
  >,
): Record<string, unknown> => ({
  id: membership.id,
  status: membership.status,
  startDate: membership.startDate.toISOString().slice(0, 10),
  expiryDate: membership.expiryDate.toISOString().slice(0, 10),
  paidAmount: moneyString(membership.paidAmount),
  autoRenew: membership.autoRenew,
  frozenDays: membership.frozenDays,
  planId: membership.planId,
  planVersionId: membership.planVersionId,
});

export function mapMembership(
  membership: MembershipForMapping,
  now: Date = new Date(),
): Record<string, unknown> {
  return {
    id: membership.id,
    organizationId: membership.organizationId,
    memberId: membership.memberId,
    planId: membership.planId,
    planVersionId: membership.planVersionId,
    startDate: membership.startDate.toISOString().slice(0, 10),
    expiryDate: membership.expiryDate.toISOString().slice(0, 10),
    status: membership.status,
    paidAmount: moneyString(membership.paidAmount),
    autoRenew: membership.autoRenew,
    frozenDays: membership.frozenDays,
    daysRemaining: daysRemaining(membership.expiryDate, now),
    isCheckinAllowed: isCheckinAllowed(membership.status, membership.expiryDate, now),
    createdAt: membership.createdAt.toISOString(),
    updatedAt: membership.updatedAt.toISOString(),
    ...(membership.member
      ? {
          member: {
            id: membership.member.id,
            memberCode: membership.member.memberCode,
            name: membership.member.name,
          },
        }
      : {}),
    ...(membership.plan
      ? {
          plan: {
            id: membership.plan.id,
            name: membership.plan.name,
            category: membership.plan.category,
            durationMonths: membership.plan.durationMonths,
          },
        }
      : {}),
    ...(membership.planVersion
      ? {
          planVersion: {
            id: membership.planVersion.id,
            version: membership.planVersion.version,
            price: moneyString(membership.planVersion.price),
            taxRate: moneyString(membership.planVersion.taxRate),
          },
        }
      : {}),
    ...(membership.freezes ? { freezes: membership.freezes.map(mapFreeze) } : {}),
    ...(membership.history ? { history: membership.history.map(mapHistory) } : {}),
  };
}

const mapFreeze = (freeze: MembershipFreezeForMapping): Record<string, unknown> => ({
  id: freeze.id,
  membershipId: freeze.membershipId,
  startDate: freeze.startDate.toISOString().slice(0, 10),
  endDate: freeze.endDate.toISOString().slice(0, 10),
  reason: freeze.reason,
  createdBy: freeze.createdBy,
  createdAt: freeze.createdAt.toISOString(),
});

const mapHistory = (entry: MembershipHistoryForMapping): Record<string, unknown> => ({
  id: entry.id,
  membershipId: entry.membershipId,
  eventType: entry.eventType,
  oldValue: entry.oldValue,
  newValue: entry.newValue,
  actorId: entry.actorId,
  occurredAt: entry.occurredAt.toISOString(),
});
