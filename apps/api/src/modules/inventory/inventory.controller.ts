import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  AdjustStockDto,
  CreateRetailProductDto,
  ListBalancesQueryDto,
  ListMovementsQueryDto,
  ListProductsQueryDto,
  UpdateRetailProductDto,
} from './inventory.dto';
import { InventoryService } from './inventory.service';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('products')
  @RequirePermissions('inventory.view')
  products(@Req() request: Request, @Query() query: ListProductsQueryDto): Promise<unknown> {
    return this.inventory.listProducts(requireTenant(request), query);
  }

  @Post('products')
  @RequirePermissions('inventory.manage')
  createProduct(@Req() request: Request, @Body() dto: CreateRetailProductDto): Promise<unknown> {
    return this.inventory.createProduct(requireTenant(request), dto);
  }

  @Get('products/:id')
  @RequirePermissions('inventory.view')
  product(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.inventory.getProduct(requireTenant(request), id);
  }

  @Patch('products/:id')
  @RequirePermissions('inventory.manage')
  updateProduct(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateRetailProductDto,
  ): Promise<unknown> {
    return this.inventory.updateProduct(requireTenant(request), id, dto);
  }

  @Delete('products/:id')
  @RequirePermissions('inventory.manage')
  archiveProduct(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.inventory.archiveProduct(requireTenant(request), id);
  }

  @Post('products/:id/stock-adjustments')
  @RequirePermissions('inventory.manage')
  adjustStock(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AdjustStockDto,
  ): Promise<unknown> {
    return this.inventory.adjustStock(requireTenant(request), id, dto);
  }

  @Get('balances')
  @RequirePermissions('inventory.view')
  balances(@Req() request: Request, @Query() query: ListBalancesQueryDto): Promise<unknown> {
    return this.inventory.balances(requireTenant(request), query);
  }

  @Get('movements')
  @RequirePermissions('inventory.view')
  movements(@Req() request: Request, @Query() query: ListMovementsQueryDto): Promise<unknown> {
    return this.inventory.movements(requireTenant(request), query);
  }
}
