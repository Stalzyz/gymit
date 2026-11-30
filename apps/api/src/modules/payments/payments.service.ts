import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import {
  LEDGER_CODES,
  type FinanceActor,
  LedgerService,
} from '../finance/ledger.service';
import { planFifoAllocation } from './payment-allocation';
import type {
  CreateCheckoutDto,
  CreatePaymentDto,
  PaymentQueryDto,
  RefundPaymentDto,
  VerifyCheckoutDto,
} from './payments.dto';
import { RazorpayService } from './razorpay.service';

type PaymentWithRelations = Prisma.PaymentGetPayload<{
  include: { allocations: true; refunds: true };
}>;

export interface GatewayCaptureInput {
  orderId: string;
  paymentId?: string;
  event?: {
    id: string;
    type: string;
    payload: Record<string, unknown>;
  };
}

export interface CaptureResult {
  payment: unknown;
  duplicate: boolean;
  changed: boolean;
}

const D = (value: Prisma.Decimal): string => value.toFixed(2);
const notFound = (): NotFoundException =>
  new NotFoundException({ code: 'PAYMENT_NOT_FOUND', message: 'Payment not found' });
const invalid = (code: string, message: string): UnprocessableEntityException =>
  new UnprocessableEntityException({ code, message });

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly ledger: LedgerService,
    private readonly idempotency: IdempotencyService,
    private readonly razorpay: RazorpayService,
    private readonly audit: AuditService,
    private readonly events: OutboxPublisherService,
  ) {}

  async list(context: TenantContext, query: PaymentQueryDto): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const where: Prisma.PaymentWhereInput = {
        organizationId: context.organizationId,
        ...(query.memberId !== undefined ? { memberId: query.memberId } : {}),
        ...(query.status !== undefined
          ? { status: query.status as Prisma.EnumPaymentStatusFilter }
          : {}),
        ...(query.from !== undefined || query.to !== undefined
          ? {
              paidAt: {
                ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                ...(query.to !== undefined ? { lt: new Date(query.to) } : {}),
              },
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        tx.payment.findMany({
          where,
          include: { allocations: true, refunds: true },
          orderBy: { paidAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.payment.count({ where }),
      ]);
      return { items, total };
    });
    return {
      data: result.items.map((payment) => this.mapPayment(payment)),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    const payment = await this.find(context, id);
    return this.mapPayment(payment);
  }

  async create(
    context: TenantContext,
    dto: CreatePaymentDto,
    idempotencyKey?: string,
  ): Promise<unknown> {
    if (dto.memberId !== undefined) await this.assertMember(context, dto.memberId);
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const claim = idempotencyKey
        ? await this.idempotency.claim(tx, context.organizationId, 'payment.create', idempotencyKey)
        : { duplicate: false, responseJson: null };
      if (claim.duplicate) return { ...(claim.responseJson as Record<string, unknown>), duplicate: true };

      const payment = await tx.payment.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          ...(dto.reference !== undefined ? { reference: dto.reference } : {}),
          ...(dto.memberId !== undefined ? { memberId: dto.memberId } : {}),
          amount: new Prisma.Decimal(dto.amount),
          method: (dto.method ?? 'CASH') as PaymentMethod,
          status: 'CAPTURED' as PaymentStatus,
          ...(dto.paidAt !== undefined ? { paidAt: new Date(dto.paidAt) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          createdBy: context.userId,
        },
        include: { allocations: true, refunds: true },
      });
      if (dto.autoAllocate !== false) await this.allocate(tx, context, payment);
      await this.ledger.post(tx, context, {
        reference: `payment:${payment.id}`,
        entryDate: payment.paidAt,
        description: 'Payment received',
        lines: [
          { accountCode: this.paymentAccountCode(payment.method), debit: D(payment.amount) },
          { accountCode: LEDGER_CODES.REVENUE, credit: D(payment.amount) },
        ],
      });
      await this.emit(tx, context, 'payment.received', payment.id, {
        amount: D(payment.amount),
        method: payment.method,
        memberId: payment.memberId,
      });

      const response = this.mapPayment(
        await this.reload(tx, context.organizationId, payment.id),
      ) as Record<string, unknown>;
      if (idempotencyKey) {
        await this.idempotency.complete(
          tx,
          context.organizationId,
          'payment.create',
          idempotencyKey,
          response,
        );
      }
      return response;
    });
    if (!('duplicate' in result)) {
      await this.writeAudit(context, 'payment.created', String(result['id'] ?? ''), 'payment');
    }
    return result;
  }

  async checkout(context: TenantContext, dto: CreateCheckoutDto): Promise<unknown> {
    const invoice = await withTenantTransaction(this.prisma, context, async (tx) => {
      const found = await tx.invoice.findFirst({
        where: { id: dto.invoiceId, organizationId: context.organizationId },
        include: { allocations: true, creditNotes: true },
      });
      if (!found) {
        throw new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Invoice not found' });
      }
      if (found.status === 'VOID' || found.status === 'DRAFT') {
        throw invalid('INVOICE_NOT_ISSUED', 'Only an issued invoice can be paid by gateway');
      }
      return found;
    });
    this.tenants.assertOutletAccess(context, invoice.outletId);

    const allocated = invoice.allocations.reduce(
      (sum, item) => sum.plus(item.allocatedAmount),
      new Prisma.Decimal(0),
    );
    const credited = invoice.creditNotes.reduce(
      (sum, item) => sum.plus(item.amount),
      new Prisma.Decimal(0),
    );
    const due = dto.amount
      ? new Prisma.Decimal(dto.amount)
      : invoice.total.minus(allocated).minus(credited);
    if (!dto.amount && due.lte(0)) throw invalid('INVOICE_ALREADY_PAID', 'Invoice has no amount due');

    const paymentId = randomUUID();
    const receipt = `pay_${paymentId}`;
    const order = await this.razorpay.createOrder({
      amountMinor: due.times(100).toDecimalPlaces(0).toNumber(),
      currency: invoice.currency,
      receipt,
    });

    await withTenantTransaction(this.prisma, context, async (tx) => {
      await tx.payment.create({
        data: {
          id: paymentId,
          organizationId: context.organizationId,
          memberId: invoice.memberId,
          invoiceId: invoice.id,
          amount: due,
          method: 'GATEWAY',
          status: 'PENDING',
          gateway: 'razorpay',
          gatewayOrderId: order.id,
          isReconciled: false,
          reference: order.id,
          createdBy: context.userId,
        },
      });
    });
    await this.writeAudit(context, 'payment.checkout_created', paymentId, 'payment');
    return {
      orderId: order.id,
      keyId: this.razorpay.keyId ?? '',
      amount: D(due),
      currency: invoice.currency,
      receipt,
    };
  }

  async verifyCheckout(context: TenantContext, dto: VerifyCheckoutDto): Promise<unknown> {
    if (!this.razorpay.verifyCheckoutSignature(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature)) {
      throw new BadRequestException({
        code: 'INVALID_GATEWAY_SIGNATURE',
        message: 'Gateway signature does not match the order and payment id',
      });
    }
    const result = await this.capture(context, {
      orderId: dto.razorpayOrderId,
      paymentId: dto.razorpayPaymentId,
    });
    await this.writeAudit(context, 'payment.verified', String((result.payment as { id?: string }).id ?? ''), 'payment');
    return result;
  }

  /** System-actor entry point used only by the signature-verified webhook. */
  async captureForWebhook(context: FinanceActor, input: GatewayCaptureInput): Promise<CaptureResult> {
    return this.capture(context, input);
  }

  async refund(
    context: TenantContext,
    paymentId: string,
    dto: RefundPaymentDto,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const result = await this.refundCore(context, paymentId, dto, idempotencyKey);
    await this.writeAudit(context, 'payment.refunded', paymentId, 'refund', dto.reason);
    return result;
  }

  async refundForWebhook(
    context: FinanceActor,
    paymentId: string,
    dto: RefundPaymentDto,
    idempotencyKey: string,
    gatewayRefundId: string,
  ): Promise<unknown> {
    return this.refundCore(context, paymentId, dto, idempotencyKey, gatewayRefundId);
  }

  private async refundCore(
    context: FinanceActor,
    paymentId: string,
    dto: RefundPaymentDto,
    idempotencyKey?: string,
    gatewayRefundId?: string,
  ): Promise<unknown> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const claim = idempotencyKey
        ? await this.idempotency.claim(tx, context.organizationId, 'payment.refund', idempotencyKey)
        : { duplicate: false, responseJson: null };
      if (claim.duplicate) return { ...(claim.responseJson as Record<string, unknown>), duplicate: true };

      const payment = await tx.payment.findFirst({
        where: { id: paymentId, organizationId: context.organizationId },
        include: { refunds: true },
      });
      if (!payment) throw notFound();
      if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') {
        throw invalid('PAYMENT_NOT_REFUNDABLE', 'Only captured payments can be refunded');
      }
      const refunded = payment.refunds
        .filter((refund) => refund.status !== 'FAILED')
        .reduce((sum, refund) => sum.plus(refund.amount), new Prisma.Decimal(0));
      const refundable = payment.amount.minus(refunded);
      const amount = new Prisma.Decimal(dto.amount);
      if (amount.lte(0) || amount.greaterThan(refundable)) {
        throw invalid('REFUND_EXCEEDS_CAPTURED', 'Refund exceeds the captured, unrefunded amount');
      }

      const refund = await tx.refund.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          paymentId,
          amount,
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          status: 'COMPLETED',
          processedAt: new Date(),
          ...(gatewayRefundId !== undefined ? { gatewayRefundId } : {}),
          createdBy: context.userId,
        },
      });
      // Refunds never touch memberships or invoice allocations.
      await tx.payment.update({
        where: { id: paymentId },
        data: {
          status: refunded.plus(amount).gte(payment.amount) ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
        },
      });
      await this.ledger.post(tx, context, {
        reference: `refund:${refund.id}`,
        entryDate: new Date(),
        description: 'Payment refunded',
        lines: [
          { accountCode: LEDGER_CODES.REFUNDS, debit: D(amount) },
          { accountCode: this.paymentAccountCode(payment.method), credit: D(amount) },
        ],
      });
      await this.emit(tx, context, 'refund.completed', refund.id, {
        paymentId,
        amount: D(amount),
      });
      const response = {
        id: refund.id,
        paymentId,
        amount: D(refund.amount),
        reason: refund.reason,
        status: refund.status,
        gatewayRefundId: refund.gatewayRefundId,
        createdAt: refund.createdAt.toISOString(),
      };
      if (idempotencyKey) {
        await this.idempotency.complete(
          tx,
          context.organizationId,
          'payment.refund',
          idempotencyKey,
          response,
        );
      }
      return response;
    });
  }

  private async capture(context: FinanceActor, input: GatewayCaptureInput): Promise<CaptureResult> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      let eventClaimed = false;
      if (input.event) {
        const inserted = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO "payment_gateway_events"
            ("id", "organizationId", "gateway", "eventId", "eventType", "orderId", "payload", "createdAt")
          VALUES
            (${randomUUID()}::uuid, ${context.organizationId}::uuid, 'razorpay',
             ${input.event.id}, ${input.event.type}, ${input.orderId},
             ${JSON.stringify(input.event.payload)}::jsonb, now())
          ON CONFLICT ("organizationId", "gateway", "eventId") DO NOTHING
          RETURNING "id"
        `;
        eventClaimed = inserted.length > 0;
        if (!eventClaimed) {
          const existing = await tx.paymentGatewayEvent.findUnique({
            where: {
              organizationId_gateway_eventId: {
                organizationId: context.organizationId,
                gateway: 'razorpay',
                eventId: input.event.id,
              },
            },
            select: { paymentId: true },
          });
          const payment = existing?.paymentId
            ? await tx.payment.findFirst({
                where: { id: existing.paymentId, organizationId: context.organizationId },
                include: { allocations: true, refunds: true },
              })
            : null;
          return {
            payment: payment ? this.mapPayment(payment) : { success: true },
            duplicate: true,
            changed: false,
          } satisfies CaptureResult;
        }
      }

      const payment = await tx.payment.findFirst({
        where: {
          organizationId: context.organizationId,
          gateway: 'razorpay',
          gatewayOrderId: input.orderId,
        },
        include: { allocations: true, refunds: true },
      });
      if (!payment) throw notFound();
      if (input.event) {
        await tx.paymentGatewayEvent.updateMany({
          where: {
            organizationId: context.organizationId,
            gateway: 'razorpay',
            eventId: input.event.id,
          },
          data: { paymentId: payment.id, processedAt: new Date() },
        });
      }

      const idempotencyKey = `${input.orderId}:${input.paymentId ?? ''}`;
      const claim = await this.idempotency.claim(
        tx,
        context.organizationId,
        'payment.capture',
        idempotencyKey,
      );
      if (claim.duplicate) {
        return {
          payment: claim.responseJson ?? { success: true },
          duplicate: true,
          changed: false,
        } satisfies CaptureResult;
      }

      let changed = false;
      if (payment.status !== 'CAPTURED') {
        changed = true;
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'CAPTURED',
            ...(input.paymentId !== undefined ? { gatewayPaymentId: input.paymentId } : {}),
            isReconciled: true,
          },
        });
        await this.allocate(tx, context, payment);
        await this.ledger.post(tx, context, {
          reference: `payment:${payment.id}`,
          entryDate: payment.paidAt,
          description: 'Gateway payment captured',
          lines: [
            { accountCode: LEDGER_CODES.GATEWAY_CLEARING, debit: D(payment.amount) },
            { accountCode: LEDGER_CODES.REVENUE, credit: D(payment.amount) },
          ],
        });
        await this.emit(tx, context, 'payment.received', payment.id, {
          amount: D(payment.amount),
          method: 'GATEWAY',
          memberId: payment.memberId,
          gatewayPaymentId: input.paymentId ?? null,
        });
      }
      const response = this.mapPayment(
        await this.reload(tx, context.organizationId, payment.id),
      ) as Record<string, unknown>;
      await this.idempotency.complete(
        tx,
        context.organizationId,
        'payment.capture',
        idempotencyKey,
        response,
      );
      return { payment: response, duplicate: false, changed } satisfies CaptureResult;
    });
    if (result.changed) {
      await this.audit.write({
        organizationId: context.organizationId,
        actorType: context.userId ? 'USER' : 'SYSTEM',
        actorId: context.userId,
        action: 'payment.captured',
        targetType: 'payment',
        targetId: String((result.payment as { id?: string }).id ?? ''),
        requestId: context.requestId,
      });
    }
    return result;
  }

  private async allocate(
    tx: TenantPrismaClient,
    context: FinanceActor,
    payment: { id: string; memberId: string | null; amount: Prisma.Decimal },
  ): Promise<void> {
    if (!payment.memberId) return; // Unallocated advance until explicitly assigned.
    const invoices = await tx.invoice.findMany({
      where: {
        organizationId: context.organizationId,
        memberId: payment.memberId,
        status: { in: ['ISSUED', 'PARTIAL'] },
      },
      include: { allocations: true, creditNotes: true },
    });
    const plan = planFifoAllocation(
      invoices.map((invoice) => ({
        id: invoice.id,
        total: invoice.total,
        allocated: invoice.allocations.reduce(
          (sum, item) => sum.plus(item.allocatedAmount),
          new Prisma.Decimal(0),
        ),
        credited: invoice.creditNotes.reduce(
          (sum, item) => sum.plus(item.amount),
          new Prisma.Decimal(0),
        ),
        issuedAt: invoice.issuedAt,
        createdAt: invoice.createdAt,
      })),
      payment.amount,
    );
    for (const allocation of plan.allocations) {
      await tx.paymentAllocation.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          paymentId: payment.id,
          invoiceId: allocation.invoiceId,
          allocatedAmount: new Prisma.Decimal(allocation.amount),
        },
      });
      const invoice = await tx.invoice.findFirst({
        where: { id: allocation.invoiceId, organizationId: context.organizationId },
        include: { allocations: true, creditNotes: true },
      });
      if (!invoice) continue;
      const allocated = invoice.allocations.reduce(
        (sum, item) => sum.plus(item.allocatedAmount),
        new Prisma.Decimal(0),
      );
      const credited = invoice.creditNotes.reduce(
        (sum, item) => sum.plus(item.amount),
        new Prisma.Decimal(0),
      );
      await tx.invoice.update({
        where: { id: invoice.id },
        data: { status: invoice.total.lte(allocated.plus(credited)) ? 'PAID' : 'PARTIAL' },
      });
    }
  }

  private async reload(
    tx: TenantPrismaClient,
    organizationId: string,
    id: string,
  ): Promise<PaymentWithRelations> {
    const payment = await tx.payment.findFirst({
      where: { id, organizationId },
      include: { allocations: true, refunds: true },
    });
    if (!payment) throw notFound();
    return payment;
  }

  private async find(context: TenantContext, id: string): Promise<PaymentWithRelations> {
    const payment = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.payment.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { allocations: true, refunds: true },
      }),
    );
    if (!payment) throw notFound();
    return payment;
  }

  private paymentAccountCode(method: PaymentMethod): string {
    if (method === 'BANK_TRANSFER') return LEDGER_CODES.BANK;
    if (method === 'UPI' || method === 'CARD' || method === 'GATEWAY') {
      return LEDGER_CODES.GATEWAY_CLEARING;
    }
    return LEDGER_CODES.CASH;
  }

  private mapPayment(payment: PaymentWithRelations): unknown {
    const allocated = payment.allocations.reduce(
      (sum, item) => sum.plus(item.allocatedAmount),
      new Prisma.Decimal(0),
    );
    const refunded = payment.refunds
      .filter((refund) => refund.status !== 'FAILED')
      .reduce((sum, refund) => sum.plus(refund.amount), new Prisma.Decimal(0));
    return {
      id: payment.id,
      reference: payment.reference,
      memberId: payment.memberId,
      amount: D(payment.amount),
      method: payment.method,
      status: payment.status,
      paidAt: payment.paidAt.toISOString(),
      gateway: payment.gateway,
      gatewayOrderId: payment.gatewayOrderId,
      gatewayPaymentId: payment.gatewayPaymentId,
      isReconciled: payment.isReconciled,
      amountRefunded: D(refunded),
      amountAllocated: D(allocated),
      unallocatedAmount: D(payment.amount.minus(allocated)),
    };
  }

  private async assertMember(context: TenantContext, memberId: string): Promise<void> {
    const member = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.member.findFirst({
        where: { id: memberId, organizationId: context.organizationId, deletedAt: null },
        select: { id: true },
      }),
    );
    if (!member) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });
    }
  }

  private async emit(
    tx: TenantPrismaClient,
    context: FinanceActor,
    eventType: string,
    entityId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.events.publishIfAbsent(tx, context.organizationId, {
      type: eventType,
      entityType: eventType.split('.')[0] ?? 'unknown',
      entityId,
      payload,
      idempotencyKey: `${eventType}:${entityId}`,
    });
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType: string,
    reason?: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(reason !== undefined ? { reason } : {}),
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
