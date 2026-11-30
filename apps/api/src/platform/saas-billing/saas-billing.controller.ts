import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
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
  RequirePlatformPermissions,
} from '../access-control/access-control.decorators';
import { requireTenant } from '../tenant/tenant-context.service';
import {
  BillingQueryDto,
  CreateCouponDto,
  CreatePlanDto,
  CreateSubscriptionDto,
  PlatformReasonDto,
  RecordUsageDto,
  SubscriptionCheckoutDto,
  UpdatePlanDto,
} from './saas-billing.dto';
import { SaasBillingService } from './saas-billing.service';

const platformUser = (request: Request) => {
  if (!request.platformAuth) throw new Error('PlatformGuard did not populate request.platformAuth');
  return request.platformAuth;
};

@Controller('super-admin')
export class SaasBillingController {
  constructor(private readonly billing: SaasBillingService) {}

  @Post('organizations/:id/reactivate')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.organizations.write')
  reactivate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.reactivateOrganization(id, dto.reason, platformUser(request), request.requestId);
  }

  @Get('organizations/:id/usage')
  @RequirePlatformPermissions('platform.organizations.read')
  organizationUsage(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.billing.getOrganizationUsage(id, platformUser(request), request.requestId);
  }

  @Post('organizations/:id/soft-delete')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.organizations.write')
  softDelete(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.softDeleteOrganization(id, dto.reason, platformUser(request), request.requestId);
  }

  @Post('organizations/:id/restore')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.organizations.write')
  restore(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.restoreOrganization(id, dto.reason, platformUser(request), request.requestId);
  }

  @Get('organizations/:id/export')
  @RequirePlatformPermissions('platform.organizations.read')
  export(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<unknown> {
    return this.billing.exportOrganization(id, platformUser(request), request.requestId);
  }

  @Post('organizations/:id/purge')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.organizations.write')
  purge(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.purgeOrganization(id, dto.reason, platformUser(request), request.requestId);
  }

  @Get('plans')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  plans(@Req() request: Request): Promise<unknown> {
    return this.billing.listPlans(platformUser(request), request.requestId);
  }

  @Post('plans')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  createPlan(
    @Req() request: Request,
    @Body() dto: CreatePlanDto,
  ): Promise<unknown> {
    return this.billing.createPlan(dto, platformUser(request), request.requestId);
  }

  @Patch('plans/:id')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  updatePlan(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdatePlanDto,
  ): Promise<unknown> {
    return this.billing.updatePlan(id, dto, platformUser(request), request.requestId);
  }

  @Get('coupons')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  coupons(@Req() request: Request): Promise<unknown> {
    return this.billing.listCoupons(platformUser(request), request.requestId);
  }

  @Post('coupons')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  createCoupon(
    @Req() request: Request,
    @Body() dto: CreateCouponDto,
  ): Promise<unknown> {
    return this.billing.createCoupon(dto, platformUser(request), request.requestId);
  }

  @Get('subscriptions')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  subscriptions(
    @Req() request: Request,
    @Query() query: BillingQueryDto,
  ): Promise<unknown> {
    return this.billing.listSubscriptions(query.organizationId, platformUser(request), request.requestId);
  }

  @Post('subscriptions')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  createSubscription(
    @Req() request: Request,
    @Body() dto: CreateSubscriptionDto,
  ): Promise<unknown> {
    return this.billing.createSubscription(dto, platformUser(request), request.requestId);
  }

  @Get('subscriptions/:id')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  subscription(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.billing.getSubscription(id, platformUser(request), request.requestId);
  }

  @Post('subscriptions/:id/cancel')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.subscriptions.manage')
  cancelSubscription(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.cancelSubscription(id, dto.reason, platformUser(request), request.requestId);
  }

  @Post('subscriptions/:id/resume')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.subscriptions.manage')
  resumeSubscription(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.billing.resumeSubscription(id, dto.reason, platformUser(request), request.requestId);
  }

  @Post('subscriptions/:id/checkout')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.subscriptions.manage')
  checkout(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: SubscriptionCheckoutDto,
  ): Promise<unknown> {
    return this.billing.createCheckout(id, dto, platformUser(request), request.requestId);
  }

  @Get('invoices')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  invoices(@Req() request: Request, @Query() query: BillingQueryDto): Promise<unknown> {
    return this.billing.listInvoices(query, platformUser(request), request.requestId);
  }

  @Get('invoices/:id')
  @RequirePlatformPermissions('platform.subscriptions.manage')
  invoice(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.billing.getInvoice(id, platformUser(request), request.requestId);
  }

  @Get('revenue')
  @RequirePlatformPermissions('platform.organizations.read')
  revenue(@Req() request: Request, @Query() query: BillingQueryDto): Promise<unknown> {
    return this.billing.revenue(query, platformUser(request), request.requestId);
  }

  @Get('usage')
  @RequirePlatformPermissions('platform.organizations.read')
  usage(@Req() request: Request, @Query() query: BillingQueryDto): Promise<unknown> {
    return this.billing.usageDashboard(query, platformUser(request), request.requestId);
  }

  @Post('usage')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.subscriptions.manage')
  recordUsage(@Req() request: Request, @Body() dto: RecordUsageDto): Promise<unknown> {
    return this.billing.recordUsage(dto, platformUser(request), request.requestId);
  }
}

@Controller('billing')
@AllowWhenSubscriptionInactive()
export class TenantBillingController {
  constructor(private readonly billing: SaasBillingService) {}

  @Get('invoices')
  @RequirePermissions('finance.view')
  invoices(@Req() request: Request): Promise<unknown[]> {
    return this.billing.tenantInvoices(requireTenant(request));
  }

  @Get('usage')
  @RequirePermissions('reports.view')
  usage(@Req() request: Request): Promise<unknown[]> {
    return this.billing.tenantUsage(requireTenant(request));
  }
}

@Controller('webhooks/razorpay/platform')
export class PlatformRazorpayWebhookController {
  constructor(private readonly billing: SaasBillingService) {}

  @Post()
  @HttpCode(200)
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
        code: 'INVALID_PLATFORM_WEBHOOK_PAYLOAD',
        message: 'Platform Razorpay webhook payload is malformed',
      });
    }
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.billing.handleRenewalWebhook(rawBody, signature, eventId, parsed.data);
  }
}
