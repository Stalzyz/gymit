import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  CreateMembershipPlanDto,
  CreatePlanVersionDto,
  UpdateMembershipPlanDto,
} from './membership-plans.dto';
import { MembershipPlansService } from './membership-plans.service';

@Controller('membership-plans')
export class MembershipPlansController {
  constructor(private readonly plans: MembershipPlansService) {}

  @Get()
  @RequirePermissions('memberships.view')
  list(@Req() request: Request): Promise<unknown[]> {
    return this.plans.list(requireTenant(request));
  }

  // Static route stays above :id so "catalogue" is never treated as a plan id.
  @Get('catalogue')
  @RequirePermissions('memberships.view')
  catalogue(@Req() request: Request): Promise<unknown[]> {
    return this.plans.catalogue(requireTenant(request));
  }

  @Get(':id')
  @RequirePermissions('memberships.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.plans.get(requireTenant(request), id);
  }

  @Post()
  @RequirePermissions('memberships.manage')
  create(@Req() request: Request, @Body() dto: CreateMembershipPlanDto): Promise<unknown> {
    return this.plans.create(requireTenant(request), dto);
  }

  @Patch(':id')
  @RequirePermissions('memberships.manage')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMembershipPlanDto,
  ): Promise<unknown> {
    return this.plans.update(requireTenant(request), id, dto);
  }

  @Post(':id/versions')
  @RequirePermissions('memberships.manage')
  createVersion(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreatePlanVersionDto,
  ): Promise<unknown> {
    return this.plans.createVersion(requireTenant(request), id, dto);
  }

  @Get(':id/versions')
  @RequirePermissions('memberships.view')
  listVersions(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.plans.listVersions(requireTenant(request), id);
  }
}
