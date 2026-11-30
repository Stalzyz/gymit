import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  AuthOnly,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireSession, requireTenant } from '../../platform/tenant/tenant-context.service';
import { OrganizationsService } from './organizations.service';
import { CreateOrganizationDto, UpdateOrganizationDto } from './organizations.dto';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  /** The org switcher is auth-only: no tenant has been selected yet. */
  @Get()
  @AuthOnly()
  list(@Req() request: Request) {
    return this.organizations.listForUser(requireSession(request.auth).userId);
  }

  @Post()
  @AuthOnly()
  create(@Req() request: Request, @Body() dto: CreateOrganizationDto) {
    return this.organizations.provision(requireSession(request.auth).userId, dto);
  }

  @Get(':id')
  @RequirePermissions('organizations.view')
  get(@Req() request: Request, @Param('id') id: string) {
    return this.organizations.get(requireTenant(request), id);
  }

  @Patch(':id')
  @RequirePermissions('organizations.manage')
  update(@Req() request: Request, @Param('id') id: string, @Body() dto: UpdateOrganizationDto) {
    return this.organizations.update(requireTenant(request), id, dto);
  }
}
