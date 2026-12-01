import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { OrdersService } from './orders.service';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService, private readonly tenants: TenantContextService) {}

  @Post()
  @RequirePermissions('order.create')
  create(
    @Req() request: Request,
    @Body() dto: {
      outletId: string;
      source?: 'POS' | 'MANUAL';
      lines: {
        productId: string;
        quantity: number;
        unitPrice: string;
        discountType?: string;
        discountValue?: string;
        taxable?: boolean;
      }[];
      customerName?: string;
      memberId?: string;
      idempotencyKey?: string;
    },
  ) {
    const context = requireTenant(request);
    return this.orders.create(context, dto);
  }

  @Get()
  @RequirePermissions('order.view')
  list(@Req() request: Request, @Query() query: { outletId?: string }) {
    const context = requireTenant(request);
    return this.orders.get(context, '').then((r) => [r.id]);
  }

  @Get(':id')
  @RequirePermissions('order.view')
  get(@Req() request: Request, @Param('id') id: string) {
    const context = requireTenant(request);
    return this.orders.get(context, id);
  }

  @Patch(':id/complete')
  @RequirePermissions('order.complete')
  complete(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: { paymentId?: string; notes?: string },
  ) {
    const context = requireTenant(request);
    return this.orders.complete(context, id, dto);
  }
}