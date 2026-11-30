import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { RazorpayWebhookEvent } from '@gym-saas/validation';
import { PlatformPrismaService } from '../../platform/database/platform-prisma.service';
import type { FinanceActor } from '../finance/ledger.service';
import { PaymentsService } from './payments.service';
import { RazorpayService } from './razorpay.service';

const CAPTURE_EVENTS = new Set(['payment.captured', 'order.paid']);
const REFUND_EVENTS = new Set(['refund.created', 'refund.processed']);

/**
 * Webhook tenant resolution never reads payload notes: only a stored gateway
 * order id, stored payment id or stored receipt may identify the tenant. The
 * platform client is intentionally confined to this signature-verified path.
 */
@Injectable()
export class PaymentWebhookService {
  constructor(
    private readonly platform: PlatformPrismaService,
    private readonly razorpay: RazorpayService,
    private readonly payments: PaymentsService,
  ) {}

  async handle(
    rawBody: Buffer,
    signature: string | undefined,
    event: RazorpayWebhookEvent,
    headerEventId?: string,
  ): Promise<{ success: true; duplicate: boolean; ignored?: boolean }> {
    if (!signature || !this.razorpay.verifyWebhookSignature(rawBody, signature)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Razorpay webhook signature verification failed',
      });
    }
    const eventId =
      headerEventId ?? createHash('sha256').update(rawBody).digest('hex');
    const gatewayPaymentId = event.payload.payment?.entity.id;
    const orderId = event.payload.payment?.entity.order_id ?? event.payload.order?.entity.id;
    const receipt = event.payload.order?.entity.receipt;
    const refundEntity = event.payload.refund?.entity;

    if (CAPTURE_EVENTS.has(event.event)) {
      if (!orderId) throw new BadRequestException({ code: 'ORDER_ID_REQUIRED', message: 'Missing gateway order id' });
      const stored = await this.resolveByOrder(orderId, receipt);
      const result = await this.payments.captureForWebhook(
        this.systemActor(stored.organizationId, stored.createdBy, stored.currency),
        {
          orderId,
          paymentId: gatewayPaymentId,
          event: {
            id: eventId,
            type: event.event,
            payload: event as unknown as Record<string, unknown>,
          },
        },
      );
      return { success: true, duplicate: result.duplicate };
    }

    if (REFUND_EVENTS.has(event.event)) {
      if (!refundEntity) {
        throw new BadRequestException({ code: 'REFUND_ENTITY_REQUIRED', message: 'Missing refund entity' });
      }
      const stored = await this.resolveByPayment(refundEntity.payment_id);
      const amount = refundEntity.amount
        ? (refundEntity.amount / 100).toFixed(2)
        : undefined;
      if (!amount) {
        throw new BadRequestException({ code: 'REFUND_AMOUNT_REQUIRED', message: 'Missing refund amount' });
      }
      await this.payments.refundForWebhook(
        this.systemActor(stored.organizationId, stored.createdBy, stored.currency),
        stored.id,
        { amount, reason: `Gateway refund ${refundEntity.id}` },
        `gateway:${refundEntity.id}`,
        refundEntity.id,
      );
      return { success: true, duplicate: false };
    }

    return { success: true, duplicate: false, ignored: true };
  }

  private async resolveByOrder(
    orderId: string,
    receipt?: string,
  ): Promise<{ id: string; organizationId: string; createdBy: string; currency: string }> {
    const byOrder = await this.platform.payment.findFirst({
      where: { gateway: 'razorpay', gatewayOrderId: orderId },
      select: {
        id: true,
        organizationId: true,
        createdBy: true,
        invoice: { select: { currency: true } },
      },
    });
    if (byOrder) {
      return {
        id: byOrder.id,
        organizationId: byOrder.organizationId,
        createdBy: byOrder.createdBy,
        currency: byOrder.invoice?.currency ?? 'INR',
      };
    }
    if (receipt?.startsWith('pay_')) {
      const byReceipt = await this.platform.payment.findUnique({
        where: { id: receipt.slice(4) },
        select: {
          id: true,
          organizationId: true,
          createdBy: true,
          invoice: { select: { currency: true } },
        },
      });
      if (byReceipt) {
        return {
          id: byReceipt.id,
          organizationId: byReceipt.organizationId,
          createdBy: byReceipt.createdBy,
          currency: byReceipt.invoice?.currency ?? 'INR',
        };
      }
    }
    throw new NotFoundException({
      code: 'GATEWAY_ORDER_NOT_FOUND',
      message: 'No stored payment matches the gateway order or receipt',
    });
  }

  private async resolveByPayment(
    gatewayPaymentId: string,
  ): Promise<{ id: string; organizationId: string; createdBy: string; currency: string }> {
    const payment = await this.platform.payment.findFirst({
      where: { gateway: 'razorpay', gatewayPaymentId },
      select: {
        id: true,
        organizationId: true,
        createdBy: true,
        invoice: { select: { currency: true } },
      },
    });
    if (!payment) {
      throw new NotFoundException({
        code: 'GATEWAY_PAYMENT_NOT_FOUND',
        message: 'No stored payment matches the gateway payment id',
      });
    }
    return {
      id: payment.id,
      organizationId: payment.organizationId,
      createdBy: payment.createdBy,
      currency: payment.invoice?.currency ?? 'INR',
    };
  }

  private systemActor(
    organizationId: string,
    userId: string,
    currency: string,
  ): FinanceActor {
    return { organizationId, userId, requestId: 'webhook', currency };
  }
}
