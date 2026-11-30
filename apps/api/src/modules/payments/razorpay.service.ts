import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../platform/config/config.service';

export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
}

const gatewayError = (message: string): ServiceUnavailableException =>
  new ServiceUnavailableException({ code: 'PAYMENT_GATEWAY_UNAVAILABLE', message });

/** Platform Razorpay account only; per-org credentials are reserved, not in use. */
@Injectable()
export class RazorpayService {
  constructor(private readonly config: AppConfigService) {}

  get keyId(): string | undefined {
    return this.config.values.RAZORPAY_KEY_ID;
  }

  get configured(): boolean {
    return !!this.keyId && !!this.config.values.RAZORPAY_KEY_SECRET;
  }

  requireWebhookSecret(): string {
    const secret = this.config.values.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) throw gatewayError('Razorpay webhook secret is not configured');
    return secret;
  }

  async createOrder(input: {
    amountMinor: number;
    currency: string;
    receipt: string;
  }): Promise<RazorpayOrder> {
    const keyId = this.keyId;
    const secret = this.config.values.RAZORPAY_KEY_SECRET;
    if (!keyId || !secret) throw gatewayError('Razorpay credentials are not configured');

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountMinor,
        currency: input.currency,
        receipt: input.receipt,
      }),
    });
    if (!response.ok) throw gatewayError(`Razorpay order creation failed (${response.status})`);
    const body = (await response.json()) as Partial<RazorpayOrder>;
    if (!body.id) throw gatewayError('Razorpay order creation returned no order id');
    return {
      id: body.id,
      amount: body.amount ?? input.amountMinor,
      currency: body.currency ?? input.currency,
      receipt: body.receipt ?? input.receipt,
    };
  }

  /** HMAC over the exact raw bytes of the webhook body. */
  verifyWebhookSignature(rawBody: Buffer, signature: string): boolean {
    return this.matches(createHmac('sha256', this.requireWebhookSecret()).update(rawBody).digest('hex'), signature);
  }

  /** Razorpay signs `${orderId}|${paymentId}` with the account secret. */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    const secret = this.config.values.RAZORPAY_KEY_SECRET;
    if (!secret) throw gatewayError('Razorpay credentials are not configured');
    const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
    return this.matches(expected, signature);
  }

  private matches(expected: string, provided: string): boolean {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
