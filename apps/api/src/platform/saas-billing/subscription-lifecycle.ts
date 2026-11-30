import type { SubscriptionStatus } from '@prisma/client';
import type { PlatformPrismaService } from '../database/platform-prisma.service';

/** Stable actor id for automated platform state transitions. */
export const PLATFORM_SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000001';

export interface LifecycleSyncResult {
  status: SubscriptionStatus;
  graceEndsAt?: Date;
}

/**
 * Applies elapsed trial/grace/cancel-at-period-end transitions at request time.
 * The platform role bypasses RLS; this helper is deliberately used only by the
 * subscription guard and platform billing service, never by tenant handlers.
 */
export async function syncSubscriptionLifecycle(
  prisma: PlatformPrismaService,
  organizationId: string,
): Promise<LifecycleSyncResult | undefined> {
  const subscription = await prisma.subscription.findFirst({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    include: { plan: { select: { graceDays: true } } },
  });
  if (!subscription) return undefined;

  const now = new Date();
  let nextStatus = subscription.status;
  let graceEndsAt = subscription.graceEndsAt;

  if (subscription.status === 'TRIALING' && subscription.trialEndsAt && subscription.trialEndsAt <= now) {
    graceEndsAt = new Date(now.getTime() + subscription.plan.graceDays * 86_400_000);
    nextStatus = 'PAST_DUE';
  }
  if (subscription.status === 'PAST_DUE' && graceEndsAt && graceEndsAt <= now) {
    nextStatus = 'CANCELLED';
  }
  if (subscription.cancelAtPeriodEnd && subscription.currentPeriodEnd <= now) {
    nextStatus = 'CANCELLED';
  }
  if (nextStatus === subscription.status) {
    return { status: subscription.status, ...(graceEndsAt ? { graceEndsAt } : {}) };
  }

  await prisma.$transaction([
    prisma.subscription.update({
      where: { id: subscription.id },
      data: { status: nextStatus, graceEndsAt },
    }),
    prisma.organization.update({
      where: { id: organizationId },
      data: {
        status:
          nextStatus === 'ACTIVE' || nextStatus === 'TRIALING'
            ? 'ACTIVE'
            : nextStatus === 'PAST_DUE'
              ? 'PAST_DUE'
              : 'SUSPENDED',
      },
    }),
    prisma.auditLog.create({
      data: {
        organizationId,
        actorType: 'SYSTEM',
        actorId: PLATFORM_SYSTEM_ACTOR_ID,
        action: 'platform.subscription.status_synced',
        targetType: 'subscription',
        targetId: subscription.id,
        reason: `Lifecycle transition ${subscription.status} → ${nextStatus}`,
      },
    }),
  ]);
  return { status: nextStatus, ...(graceEndsAt ? { graceEndsAt } : {}) };
}
