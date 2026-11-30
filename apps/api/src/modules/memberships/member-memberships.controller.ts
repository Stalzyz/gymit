import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { CreateMemberMembershipDto } from './memberships.dto';
import { MembershipsService } from './memberships.service';

@Controller('members')
export class MemberMembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Post(':id/memberships')
  @RequirePermissions('memberships.manage')
  create(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateMemberMembershipDto,
  ): Promise<unknown> {
    return this.memberships.createForMember(requireTenant(request), id, dto);
  }

  @Get(':id/memberships')
  @RequirePermissions('memberships.view')
  list(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.memberships.listForMember(requireTenant(request), id);
  }
}
