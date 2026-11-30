import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  CancelMembershipDto,
  ExpiringMembershipsQueryDto,
  FreezeMembershipDto,
  ListMembershipsQueryDto,
  RenewMembershipDto,
} from './memberships.dto';
import { MembershipsService } from './memberships.service';

@Controller('memberships')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RequirePermissions('memberships.view')
  list(@Req() request: Request, @Query() query: ListMembershipsQueryDto): Promise<unknown> {
    return this.memberships.list(requireTenant(request), query);
  }

  // Static route stays above :id so "expiring" is never treated as a membership id.
  @Get('expiring')
  @RequirePermissions('memberships.view')
  expiring(
    @Req() request: Request,
    @Query() query: ExpiringMembershipsQueryDto,
  ): Promise<unknown[]> {
    return this.memberships.listExpiring(requireTenant(request), query);
  }

  @Get(':id')
  @RequirePermissions('memberships.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.memberships.get(requireTenant(request), id);
  }

  @Post(':id/activate')
  @RequirePermissions('memberships.manage')
  activate(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.memberships.activate(requireTenant(request), id);
  }

  @Post(':id/renew')
  @RequirePermissions('memberships.manage')
  renew(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: RenewMembershipDto,
  ): Promise<unknown> {
    return this.memberships.renew(requireTenant(request), id, dto);
  }

  @Post(':id/freeze')
  @RequirePermissions('memberships.manage')
  freeze(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: FreezeMembershipDto,
  ): Promise<unknown> {
    return this.memberships.freeze(requireTenant(request), id, dto);
  }

  @Post(':id/unfreeze')
  @RequirePermissions('memberships.manage')
  unfreeze(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.memberships.unfreeze(requireTenant(request), id);
  }

  @Post(':id/cancel')
  @RequirePermissions('memberships.manage')
  cancel(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CancelMembershipDto,
  ): Promise<unknown> {
    return this.memberships.cancel(requireTenant(request), id, dto);
  }
}
