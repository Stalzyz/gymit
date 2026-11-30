import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  BillingInterval,
  Prisma,
  SubscriptionInvoiceStatus,
  SubscriptionStatus,
} from '@prisma/client';
import type { RazorpayWebhookEvent } from '@gym-saas/validation';
import type { PlatformIdentity } from '../access-control/request.types';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { withTenantTransaction } from '../database/tenant-transaction';
import type { TenantContext } from '@gym-saas/types';
import { RazorpayService } from '../../modules/payments/razorpay.service';
import { PLATFORM_SYSTEM_ACTOR_ID, syncSubscriptionLifecycle } from './subscription-lifecycle';
import type {
  BillingQueryDto,
  CreateCouponDto,
  CreatePlanDto,
  CreateSubscriptionDto,
  OrganizationQueryDto,
  RecordUsageDto,
  SubscriptionCheckoutDto,
  UpdatePlanDto,
} from './saas-billing.dto';

const INTERVAL_MONTHS: Record<BillingInterval, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  YEARLY: 12,
};

const addMonths = (from: Date, months: number): Date => {
  const result = new Date(from);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
};

const fiscalYear = (date: Date): string => {
  const year = date.getUTCFullYear();
  return date.getUTCMonth() >= 3 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
};

const decimal = (value: number): Prisma.Decimal => new Prisma.Decimal(value.toFixed(2));

@Injectable()
export class SaasBillingService {
  constructor(
    private readonly prisma: PlatformPrismaService,
    private readonly tenantPrisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly razorpay: RazorpayService,
  ) {}

  private async audit(
    identity: PlatformIdentity,
    action: string,
    reason: string,
    requestId?: string,
    organizationId?: string,
    targetId?: string,
  ): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorType: 'PLATFORM',
        actorId: identity.platformUserId,
        action,
        ...(organizationId ? { organizationId } : {}),
        ...(targetId ? { targetType: 'subscription', targetId } : {}),
        reason,
        ...(requestId ? { requestId } : {}),
      },
    });
  }

  async listOrganizations(query: OrganizationQueryDto, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.organizations.list', 'Support organization lookup', requestId);
    const organizations = await this.prisma.organization.findMany({
      where: {
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' } },
                { slug: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        subscriptions: {
          where: { status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
          take: 1,
          include: { plan: { select: { name: true, featuresJson: true, limitsJson: true } } },
        },
        _count: { select: { members: true, outlets: true, organizationUsers: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return organizations.map((organization) => ({
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
      status: organization.status,
      deletedAt: organization.deletedAt,
      retentionExpiresAt: organization.retentionExpiresAt,
      createdAt: organization.createdAt,
      counts: organization._count,
      subscription: organization.subscriptions[0]
        ? {
            id: organization.subscriptions[0].id,
            status: organization.subscriptions[0].status,
            currentPeriodEnd: organization.subscriptions[0].currentPeriodEnd,
            plan: organization.subscriptions[0].plan,
          }
        : null,
    }));
  }

  async getOrganizationUsage(id: string, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.organizations.usage', 'Usage dashboard lookup', requestId, id);
    const organization = await this.prisma.organization.findUnique({ where: { id }, select: { id: true } });
    if (!organization) throw new NotFoundException('Organization not found');
    const [grouped, members, outlets, staff] = await Promise.all([
      this.prisma.usageRecord.groupBy({
        by: ['metric'],
        where: { organizationId: id },
        _sum: { quantity: true },
      }),
      this.prisma.member.count({ where: { organizationId: id } }),
      this.prisma.outlet.count({ where: { organizationId: id } }),
      this.prisma.organizationUser.count({ where: { organizationId: id } }),
    ]);
    return {
      organizationId: id,
      totals: Object.fromEntries(grouped.map((row) => [row.metric, row._sum.quantity ?? 0])),
      current: { members, outlets, staff },
    };
  }

  async reactivateOrganization(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    await this.prisma.organization.findUniqueOrThrow({ where: { id } });
    const updated = await this.prisma.organization.update({
      where: { id },
      data: { status: 'ACTIVE', deletedAt: null, retentionExpiresAt: null },
    });
    await this.prisma.subscription.updateMany({
      where: { organizationId: id, status: 'SUSPENDED' },
      data: { status: 'ACTIVE' },
    });
    await this.audit(identity, 'platform.organization.reactivated', reason, requestId, id);
    return updated;
  }

  async softDeleteOrganization(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const retainedUntil = new Date(Date.now() + 90 * 86_400_000);
    const updated = await this.prisma.organization.update({
      where: { id },
      data: { status: 'SUSPENDED', deletedAt: new Date(), retentionExpiresAt: retainedUntil },
    });
    await this.prisma.subscription.updateMany({
      where: { organizationId: id, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
      data: { status: 'SUSPENDED' },
    });
    await this.audit(identity, 'platform.organization.soft_deleted', reason, requestId, id);
    return { ...updated, retentionDays: 90 };
  }

  async restoreOrganization(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const updated = await this.prisma.organization.update({
      where: { id },
      data: { status: 'ACTIVE', deletedAt: null, retentionExpiresAt: null },
    });
    await this.prisma.subscription.updateMany({
      where: { organizationId: id, status: 'SUSPENDED' },
      data: { status: 'ACTIVE' },
    });
    await this.audit(identity, 'platform.organization.restored', reason, requestId, id);
    return updated;
  }

  async exportOrganization(id: string, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.organization.exported', 'Retention export', requestId, id);
    const [organization, subscriptions, invoices, usage] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id } }),
      this.prisma.subscription.findMany({ where: { organizationId: id } }),
      this.prisma.subscriptionInvoice.findMany({ where: { organizationId: id } }),
      this.prisma.usageRecord.findMany({ where: { organizationId: id } }),
    ]);
    if (!organization) throw new NotFoundException('Organization not found');
    return {
      exportedAt: new Date().toISOString(),
      organization,
      subscriptions,
      invoices,
      usage,
    };
  }

  async purgeOrganization(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
      select: { deletedAt: true, retentionExpiresAt: true },
    });
    if (!organization?.deletedAt || !organization.retentionExpiresAt) {
      throw new BadRequestException({
        code: 'RETENTION_NOT_STARTED',
        message: 'Organization must be soft-deleted before purge',
      });
    }
    if (organization.retentionExpiresAt > new Date()) {
      throw new ConflictException({
        code: 'RETENTION_WINDOW_ACTIVE',
        message: 'Retention window has not elapsed',
      });
    }
    /*
     * AUTHORISED PURGE PATH (DB risk R1). A plain organization.delete() relies
     * on FK cascades, but the immutability triggers raise on DELETE of an ISSUED
     * invoice or a POSTED journal entry, so a tenant with real accounting data
     * can fail mid-cascade and be left partially purged. This is the only path
     * allowed to suspend those four triggers, and it does so inside a single
     * SECURITY DEFINER database transaction scoped to one organization: the
     * function re-checks the retention window, deletes immutable rows in child
     * -> parent order, re-enables the triggers, and writes the
     * `platform.organization.purged` audit row (actor, reason, request id and
     * deleted-row counts) in the same commit. EXECUTE is granted only to the
     * platform role, and that role is reachable here solely through the MFA +
     * `platform.organizations.write` guarded controller route. Normal tenant
     * and business flows cannot call it, and the trigger definitions are never
     * weakened globally.
     */
    const [result] = await this.prisma.$queryRaw<Array<{ result: { purged: boolean } }>>`
      SELECT "purge_organization_authorized"(
        ${id}::uuid,
        ${identity.platformUserId}::uuid,
        ${reason},
        ${requestId ?? null}::text
      ) AS result
    `;
    if (!result?.result?.purged) {
      throw new Error('Authorized organization purge did not complete');
    }
    return { id, purged: true };
  }

  async listPlans(identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.plans.list', 'Plan catalogue lookup', requestId);
    return this.prisma.subscriptionPlan.findMany({ orderBy: { createdAt: 'asc' } });
  }

  async createPlan(dto: CreatePlanDto, identity: PlatformIdentity, requestId?: string) {
    const plan = await this.prisma.subscriptionPlan.create({
      data: {
        name: dto.name,
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        priceMonthly: decimal(dto.priceMonthly),
        ...(dto.priceQuarterly !== undefined ? { priceQuarterly: decimal(dto.priceQuarterly) } : {}),
        ...(dto.priceYearly !== undefined ? { priceYearly: decimal(dto.priceYearly) } : {}),
        billingInterval: dto.billingInterval ?? 'MONTHLY',
        trialDays: dto.trialDays ?? 14,
        graceDays: dto.graceDays ?? 7,
        featuresJson: dto.featuresJson,
        limitsJson: dto.limitsJson,
        isActive: dto.isActive ?? true,
      },
    });
    await this.audit(identity, 'platform.plan.created', `Created plan ${dto.name}`, requestId, undefined, plan.id);
    return plan;
  }

  async updatePlan(id: string, dto: UpdatePlanDto, identity: PlatformIdentity, requestId?: string) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Plan not found');
    const updated = await this.prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.priceMonthly !== undefined ? { priceMonthly: decimal(dto.priceMonthly) } : {}),
        ...(dto.priceQuarterly !== undefined ? { priceQuarterly: decimal(dto.priceQuarterly) } : {}),
        ...(dto.priceYearly !== undefined ? { priceYearly: decimal(dto.priceYearly) } : {}),
        ...(dto.billingInterval !== undefined ? { billingInterval: dto.billingInterval } : {}),
        ...(dto.trialDays !== undefined ? { trialDays: dto.trialDays } : {}),
        ...(dto.graceDays !== undefined ? { graceDays: dto.graceDays } : {}),
        ...(dto.featuresJson !== undefined ? { featuresJson: dto.featuresJson } : {}),
        ...(dto.limitsJson !== undefined ? { limitsJson: dto.limitsJson } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    await this.audit(identity, 'platform.plan.updated', `Updated plan ${existing.name}`, requestId, undefined, id);
    return updated;
  }

  async listCoupons(identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.coupons.list', 'Coupon lookup', requestId);
    return this.prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
  }

  async createCoupon(dto: CreateCouponDto, identity: PlatformIdentity, requestId?: string) {
    const coupon = await this.prisma.coupon.create({
      data: {
        code: dto.code.toUpperCase(),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.percentOff !== undefined ? { percentOff: dto.percentOff } : {}),
        ...(dto.amountOff !== undefined ? { amountOff: decimal(dto.amountOff) } : {}),
        ...(dto.appliesToPlanId !== undefined ? { appliesToPlanId: dto.appliesToPlanId } : {}),
        ...(dto.maxRedemptions !== undefined ? { maxRedemptions: dto.maxRedemptions } : {}),
        status: dto.status ?? 'ACTIVE',
        ...(dto.expiresAt !== undefined ? { expiresAt: new Date(dto.expiresAt) } : {}),
      },
    });
    await this.audit(identity, 'platform.coupon.created', `Created coupon ${coupon.code}`, requestId, undefined, coupon.id);
    return coupon;
  }

  async listSubscriptions(organizationId: string | undefined, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.subscriptions.list', 'Subscription lookup', requestId, organizationId);
    return this.prisma.subscription.findMany({
      where: organizationId ? { organizationId } : {},
      include: { plan: true, coupon: { select: { code: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async getSubscription(id: string, identity: PlatformIdentity, requestId?: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      include: { plan: true, organization: { select: { id: true, name: true, slug: true } } },
    });
    if (!subscription) throw new NotFoundException('Subscription not found');
    await this.audit(
      identity,
      'platform.subscription.read',
      'Subscription detail lookup',
      requestId,
      subscription.organizationId,
      id,
    );
    return subscription;
  }

  async createSubscription(
    dto: CreateSubscriptionDto,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const [organization, plan] = await Promise.all([
      this.prisma.organization.findUnique({ where: { id: dto.organizationId }, select: { id: true } }),
      this.prisma.subscriptionPlan.findUnique({ where: { id: dto.planId } }),
    ]);
    if (!organization) throw new NotFoundException('Organization not found');
    if (!plan) throw new NotFoundException('Plan not found');

    const existing = await this.prisma.subscription.findFirst({
      where: { organizationId: dto.organizationId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
    });
    if (existing) {
      throw new ConflictException({
        code: 'SUBSCRIPTION_EXISTS',
        message: 'Organization already has a live subscription',
      });
    }

    let couponId: string | undefined;
    if (dto.couponCode) {
      const coupon = await this.prisma.coupon.findUnique({
        where: { code: dto.couponCode.toUpperCase() },
      });
      if (
        !coupon ||
        coupon.status !== 'ACTIVE' ||
        (coupon.expiresAt && coupon.expiresAt <= new Date()) ||
        (coupon.maxRedemptions !== null && coupon.redemptions >= coupon.maxRedemptions) ||
        (coupon.appliesToPlanId && coupon.appliesToPlanId !== plan.id)
      ) {
        throw new BadRequestException({ code: 'COUPON_INVALID', message: 'Coupon cannot be applied' });
      }
      couponId = coupon.id;
      await this.prisma.coupon.update({
        where: { id: coupon.id },
        data: { redemptions: { increment: 1 } },
      });
    }

    const interval = dto.interval ?? plan.billingInterval;
    const trialDays = dto.trialDays ?? plan.trialDays;
    const now = new Date();
    const trialEndsAt = trialDays > 0 ? new Date(now.getTime() + trialDays * 86_400_000) : null;
    const subscription = await this.prisma.$transaction([
      this.prisma.subscription.create({
        data: {
          organizationId: dto.organizationId,
          planId: plan.id,
          ...(couponId ? { couponId } : {}),
          status: trialEndsAt ? 'TRIALING' : 'ACTIVE',
          currentPeriodStart: now,
          currentPeriodEnd: trialEndsAt ?? addMonths(now, INTERVAL_MONTHS[interval]),
          ...(trialEndsAt ? { trialEndsAt } : {}),
        },
      }),
      this.prisma.organization.update({
        where: { id: dto.organizationId },
        data: { status: trialEndsAt ? 'TRIAL' : 'ACTIVE' },
      }),
    ]);
    await this.audit(
      identity,
      'platform.subscription.created',
      `Created subscription on ${plan.name}`,
      requestId,
      dto.organizationId,
      subscription[0].id,
    );
    return subscription[0];
  }

  async cancelSubscription(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const subscription = await this.prisma.subscription.findUnique({ where: { id } });
    if (!subscription) throw new NotFoundException('Subscription not found');
    const updated = await this.prisma.subscription.update({
      where: { id },
      data: { cancelAtPeriodEnd: true },
    });
    await this.audit(identity, 'platform.subscription.cancel_scheduled', reason, requestId, subscription.organizationId, id);
    return updated;
  }

  async resumeSubscription(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    const subscription = await this.prisma.subscription.findUnique({ where: { id } });
    if (!subscription) throw new NotFoundException('Subscription not found');
    const updated = await this.prisma.subscription.update({
      where: { id },
      data: { cancelAtPeriodEnd: false, ...(subscription.status === 'CANCELLED' ? { status: 'ACTIVE' } : {}) },
    });
    if (subscription.status === 'CANCELLED') {
      await this.prisma.organization.update({
        where: { id: subscription.organizationId },
        data: { status: 'ACTIVE' },
      });
    }
    await this.audit(identity, 'platform.subscription.resumed', reason, requestId, subscription.organizationId, id);
    return updated;
  }

  async createCheckout(
    id: string,
    dto: SubscriptionCheckoutDto,
    identity: PlatformIdentity,
    requestId?: string,
  ) {
    await syncSubscriptionLifecycle(this.prisma, (await this.subscriptionOrgId(id)));
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      include: { plan: true, organization: { select: { id: true, name: true } }, coupon: true },
    });
    if (!subscription) throw new NotFoundException('Subscription not found');

    const interval = dto.interval ?? subscription.plan.billingInterval;
    const base =
      interval === 'YEARLY'
        ? subscription.plan.priceYearly
        : interval === 'QUARTERLY'
          ? subscription.plan.priceQuarterly
          : subscription.plan.priceMonthly;
    if (!base) throw new BadRequestException('Plan does not support this billing interval');
    let total = Number(base);
    if (subscription.coupon?.percentOff) {
      total = Math.round(total * (100 - subscription.coupon.percentOff)) / 100;
    } else if (subscription.coupon?.amountOff) {
      total = Math.max(0, total - Number(subscription.coupon.amountOff));
    }

    const now = new Date();
    const invoiceNumber = await this.nextInvoiceNumber(now);
    const invoice = await this.prisma.subscriptionInvoice.create({
      data: {
        organizationId: subscription.organizationId,
        subscriptionId: id,
        invoiceNumber,
        status: 'OPEN',
        amount: decimal(total),
        taxAmount: decimal(0),
        totalAmount: decimal(total),
        currency: 'INR',
        periodStart: now,
        periodEnd: addMonths(
          subscription.currentPeriodEnd > now ? subscription.currentPeriodEnd : now,
          INTERVAL_MONTHS[interval],
        ),
      },
    });

    let orderId = `mock_order_${invoice.id}`;
    let gateway: 'mock' | 'razorpay' = 'mock';
    let keyId = '';
    if (this.razorpay.configured) {
      const order = await this.razorpay.createOrder({
        amountMinor: Math.round(total * 100),
        currency: 'INR',
        receipt: invoiceNumber,
      });
      orderId = order.id;
      gateway = 'razorpay';
      keyId = this.razorpay.keyId ?? '';
    } else if (this.config.values.NODE_ENV === 'production') {
      throw new BadRequestException({
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
        message: 'Razorpay credentials are required outside local development',
      });
    }

    await this.prisma.subscriptionInvoice.update({
      where: { id: invoice.id },
      data: { razorpayOrderId: orderId },
    });
    await this.audit(
      identity,
      'platform.subscription.checkout_created',
      `Created ${gateway} checkout ${invoiceNumber}`,
      requestId,
      subscription.organizationId,
      id,
    );
    return {
      invoiceId: invoice.id,
      invoiceNumber,
      orderId,
      amount: total,
      amountMinor: Math.round(total * 100),
      currency: 'INR',
      gateway,
      keyId,
    };
  }

  async handleRenewalWebhook(
    rawBody: Buffer,
    signature: string | undefined,
    eventId: string | undefined,
    payload: RazorpayWebhookEvent,
  ) {
    if (!signature || !this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException({
        code: 'WEBHOOK_SIGNATURE_INVALID',
        message: 'Razorpay platform webhook signature verification failed',
      });
    }
    if (!eventId) {
      throw new BadRequestException({ code: 'WEBHOOK_EVENT_ID_REQUIRED', message: 'Event id is required' });
    }

    const existing = await this.prisma.platformWebhookEvent.findUnique({
      where: { provider_eventId: { provider: 'razorpay', eventId } },
    });
    if (existing) return { duplicate: true, eventId };

    const payment = payload.payload.payment?.entity;
    const orderId = payment?.order_id ?? payload.payload.order?.entity.id;
    const invoice = orderId
      ? await this.prisma.subscriptionInvoice.findUnique({ where: { razorpayOrderId: orderId } })
      : null;
    if (!invoice || !payment) return { ignored: true, eventId };

    if (payment.amount !== undefined) {
      const expected = Math.round(Number(invoice.totalAmount) * 100);
      if (payment.amount !== expected) {
        throw new BadRequestException({
          code: 'WEBHOOK_AMOUNT_MISMATCH',
          message: 'Webhook amount does not match the platform invoice',
        });
      }
    }

    try {
      await this.prisma.platformWebhookEvent.create({
        data: {
          provider: 'razorpay',
          eventId,
          payloadHash: createHash('sha256').update(rawBody).digest('hex'),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return { duplicate: true, eventId };
      }
      throw error;
    }

    const subscription = await this.prisma.subscription.findUnique({
      where: { id: invoice.subscriptionId },
      include: { plan: { select: { graceDays: true } } },
    });
    if (!subscription) throw new NotFoundException('Subscription not found');

    let nextStatus: SubscriptionStatus = subscription.status;
    let invoiceStatus: SubscriptionInvoiceStatus = invoice.status;
    let graceEndsAt = subscription.graceEndsAt;
    let paidAt: Date | null = invoice.paidAt;

    if (payload.event === 'payment.captured') {
      invoiceStatus = 'PAID';
      paidAt = new Date();
      nextStatus = 'ACTIVE';
      graceEndsAt = null;
    } else if (payload.event === 'payment.failed') {
      invoiceStatus = 'FAILED';
      nextStatus = 'PAST_DUE';
      graceEndsAt = new Date(Date.now() + subscription.plan.graceDays * 86_400_000);
    }

    await this.prisma.$transaction([
      this.prisma.subscriptionInvoice.update({
        where: { id: invoice.id },
        data: {
          status: invoiceStatus,
          paidAt,
          razorpayPaymentId: payment.id ?? null,
          failureReason: payload.event === 'payment.failed' ? 'Razorpay payment failed' : null,
        },
      }),
      this.prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          status: nextStatus,
          graceEndsAt,
          trialEndsAt: payload.event === 'payment.captured' ? null : subscription.trialEndsAt,
          currentPeriodStart:
            payload.event === 'payment.captured' ? invoice.periodStart : subscription.currentPeriodStart,
          currentPeriodEnd:
            payload.event === 'payment.captured' ? invoice.periodEnd : subscription.currentPeriodEnd,
          lastFailureAt: payload.event === 'payment.failed' ? new Date() : subscription.lastFailureAt,
        },
      }),
      this.prisma.organization.update({
        where: { id: subscription.organizationId },
        data: { status: nextStatus === 'ACTIVE' ? 'ACTIVE' : 'PAST_DUE' },
      }),
      ...(payload.event === 'payment.captured'
        ? [
            this.prisma.platformLedgerEntry.create({
              data: {
                organizationId: subscription.organizationId,
                subscriptionInvoiceId: invoice.id,
                entryType: 'CHARGE',
                amount: invoice.totalAmount,
                currency: invoice.currency,
                reference: orderId ?? invoice.razorpayOrderId ?? 'platform-checkout',
              },
            }),
          ]
        : []),
      this.prisma.auditLog.create({
        data: {
          organizationId: subscription.organizationId,
          actorType: 'SYSTEM',
          actorId: PLATFORM_SYSTEM_ACTOR_ID,
          action: `platform.subscription.webhook_${payload.event}`,
          targetType: 'subscription',
          targetId: subscription.id,
          reason: `Razorpay event ${eventId}`,
        },
      }),
    ]);

    return { processed: true, eventId, invoiceId: invoice.id, subscriptionId: subscription.id, status: nextStatus };
  }

  async listInvoices(query: BillingQueryDto, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.invoices.list', 'Platform invoice lookup', requestId, query.organizationId);
    return this.prisma.subscriptionInvoice.findMany({
      where: {
        ...(query.organizationId ? { organizationId: query.organizationId } : {}),
        ...(query.from || query.to
          ? {
              issuedAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      include: { organization: { select: { id: true, name: true, slug: true } } },
      orderBy: { issuedAt: 'desc' },
      take: 200,
    });
  }

  async getInvoice(id: string, identity: PlatformIdentity, requestId?: string) {
    const invoice = await this.prisma.subscriptionInvoice.findUnique({
      where: { id },
      include: { ledgerEntries: true },
    });
    if (!invoice) throw new NotFoundException('Platform invoice not found');
    await this.audit(
      identity,
      'platform.invoice.read',
      'Platform invoice detail lookup',
      requestId,
      invoice.organizationId,
      id,
    );
    return invoice;
  }

  async revenue(query: BillingQueryDto, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.revenue.read', 'Revenue dashboard lookup', requestId);
    const windowStart = query.from ? new Date(query.from) : new Date(Date.now() - 30 * 86_400_000);
    const [live, cancelled, collected] = await Promise.all([
      this.prisma.subscription.findMany({
        where: { status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
        include: { plan: true },
      }),
      this.prisma.subscription.count({
        where: { status: 'CANCELLED', updatedAt: { gte: windowStart } },
      }),
      this.prisma.platformLedgerEntry.aggregate({
        where: { entryType: 'CHARGE', occurredAt: { gte: windowStart } },
        _sum: { amount: true },
      }),
    ]);
    const normalizedMonthly = live.reduce((sum, subscription) => {
      const price = Number(subscription.plan.priceMonthly);
      const factor = INTERVAL_MONTHS[subscription.plan.billingInterval];
      return sum + price / factor;
    }, 0);
    const mrr = Math.round(normalizedMonthly * 100) / 100;
    const churnBase = live.length + cancelled;
    return {
      mrr,
      arr: Math.round(mrr * 12 * 100) / 100,
      activeSubscriptions: live.length,
      cancelledInWindow: cancelled,
      churnRate: churnBase === 0 ? 0 : cancelled / churnBase,
      collectedInWindow: Number(collected._sum.amount ?? 0),
      windowStart,
    };
  }

  async usageDashboard(query: BillingQueryDto, identity: PlatformIdentity, requestId?: string) {
    await this.audit(identity, 'platform.usage.read', 'Usage dashboard lookup', requestId, query.organizationId);
    const grouped = await this.prisma.usageRecord.groupBy({
      by: ['metric'],
      where: {
        ...(query.organizationId ? { organizationId: query.organizationId } : {}),
        ...(query.from || query.to
          ? {
              recordedAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      _sum: { quantity: true },
    });
    return Object.fromEntries(grouped.map((row) => [row.metric, row._sum.quantity ?? 0]));
  }

  async recordUsage(dto: RecordUsageDto, identity: PlatformIdentity, requestId?: string) {
    await this.audit(
      identity,
      'platform.usage.recorded',
      `Recorded ${dto.quantity} ${dto.metric}`,
      requestId,
      dto.organizationId,
    );
    const recordedAt = dto.recordedAt ? new Date(dto.recordedAt) : startOfUtcDay(new Date());
    return this.prisma.usageRecord.upsert({
      where: {
        organizationId_metric_recordedAt: {
          organizationId: dto.organizationId,
          metric: dto.metric,
          recordedAt,
        },
      },
      create: {
        organizationId: dto.organizationId,
        metric: dto.metric,
        quantity: dto.quantity,
        recordedAt,
      },
      update: { quantity: dto.quantity },
    });
  }

  /** Tenant read models use the normal RLS app role, never the platform role. */
  async tenantInvoices(tenant: TenantContext): Promise<unknown[]> {
    return withTenantTransaction(
      this.tenantPrisma,
      { organizationId: tenant.organizationId, userId: tenant.userId },
      (tx) =>
        tx.subscriptionInvoice.findMany({
          orderBy: { issuedAt: 'desc' },
          take: 100,
        }),
    );
  }

  async tenantUsage(tenant: TenantContext): Promise<unknown[]> {
    return withTenantTransaction(
      this.tenantPrisma,
      { organizationId: tenant.organizationId, userId: tenant.userId },
      (tx) =>
        tx.usageRecord.findMany({
          orderBy: { recordedAt: 'desc' },
          take: 100,
        }),
    );
  }

  private async subscriptionOrgId(id: string): Promise<string> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id },
      select: { organizationId: true },
    });
    if (!subscription) throw new NotFoundException('Subscription not found');
    return subscription.organizationId;
  }

  private async nextInvoiceNumber(now: Date): Promise<string> {
    const prefix = `PSUB/${fiscalYear(now)}/`;
    const count = await this.prisma.subscriptionInvoice.count({
      where: { invoiceNumber: { startsWith: prefix } },
    });
    return `${prefix}${String(count + 1).padStart(6, '0')}`;
  }
}

const startOfUtcDay = (date: Date): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
