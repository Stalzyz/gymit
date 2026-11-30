import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { razorpayWebhookSchema } from '@gym-saas/validation';
import type { Request } from 'express';
import {
  AllowWhenSubscriptionInactive,
  Public,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { PaymentWebhookService } from './payment-webhook.service';
import {
  CreateCheckoutDto,
  CreatePaymentDto,
  PaymentQueryDto,
  RefundPaymentDto,
  VerifyCheckoutDto,
} from './payments.dto';
import { PaymentsService } from './payments.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for payment writes',
    });
  }
  return key;
};

@Controller('payments')
@AllowWhenSubscriptionInactive()
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('checkout')
  @RequirePermissions('payments.create')
  checkout(@Req() request: Request, @Body() dto: CreateCheckoutDto): Promise<unknown> {
    return this.payments.checkout(requireTenant(request), dto);
  }

  @Post('verify')
  @RequirePermissions('payments.create')
  verify(@Req() request: Request, @Body() dto: VerifyCheckoutDto): Promise<unknown> {
    return this.payments.verifyCheckout(requireTenant(request), dto);
  }

  @Get()
  @RequirePermissions('payments.view')
  list(@Req() request: Request, @Query() query: PaymentQueryDto): Promise<unknown> {
    return this.payments.list(requireTenant(request), query);
  }

  @Post()
  @RequirePermissions('payments.create')
  create(@Req() request: Request, @Body() dto: CreatePaymentDto): Promise<unknown> {
    return this.payments.create(requireTenant(request), dto, idempotencyKey(request));
  }

  @Get(':id')
  @RequirePermissions('payments.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.payments.get(requireTenant(request), id);
  }

  @Post(':id/refund')
  @RequirePermissions('payments.refund')
  refund(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: RefundPaymentDto,
  ): Promise<unknown> {
    return this.payments.refund(requireTenant(request), id, dto, idempotencyKey(request));
  }
}

@Controller('webhooks')
export class PaymentWebhookController {
  constructor(private readonly webhooks: PaymentWebhookService) {}

  @Post('razorpay')
  @Public()
  handle(
    @Req() request: Request & { rawBody?: Buffer },
    @Body() body: unknown,
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ): Promise<unknown> {
    const parsed = razorpayWebhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'INVALID_WEBHOOK_PAYLOAD',
        message: 'Razorpay webhook payload is malformed',
      });
    }
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.webhooks.handle(rawBody, signature, parsed.data, eventId);
  }
}
