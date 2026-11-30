import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  RequireLimit,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { OutletsService } from './outlets.service';
import { CreateOutletDto, ListOutletsQueryDto, UpdateOutletDto } from './outlets.dto';

@Controller('outlets')
export class OutletsController {
  constructor(private readonly outlets: OutletsService) {}

  @Get()
  @RequirePermissions('outlets.view')
  list(@Req() request: Request, @Query() query: ListOutletsQueryDto): Promise<unknown[]> {
    return this.outlets.list(requireTenant(request), query.outletId);
  }

  @Post()
  @RequirePermissions('outlets.manage')
  @RequireLimit('outlets')
  create(@Req() request: Request, @Body() dto: CreateOutletDto): Promise<unknown> {
    return this.outlets.create(requireTenant(request), dto);
  }

  @Get(':id')
  @RequirePermissions('outlets.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.outlets.get(requireTenant(request), id);
  }

  @Patch(':id')
  @RequirePermissions('outlets.manage')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateOutletDto,
  ): Promise<unknown> {
    return this.outlets.update(requireTenant(request), id, dto);
  }
}
