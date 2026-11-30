import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { RolesService } from './roles.service';
import { AssignRolesDto, CreateRoleDto, UpdateRoleDto } from './roles.dto';

@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('roles.manage')
  list(@Req() request: Request): Promise<unknown[]> {
    return this.roles.listRoles(requireTenant(request));
  }

  @Post()
  @RequirePermissions('roles.manage')
  create(@Req() request: Request, @Body() dto: CreateRoleDto): Promise<unknown> {
    return this.roles.createRole(requireTenant(request), dto);
  }

  @Patch(':id')
  @RequirePermissions('roles.manage')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateRoleDto,
  ): Promise<unknown> {
    return this.roles.updateRole(requireTenant(request), id, dto);
  }

  @Post('assign')
  @RequirePermissions('roles.manage')
  assign(@Req() request: Request, @Body() dto: AssignRolesDto): Promise<{ assigned: number }> {
    return this.roles.assignRoles(requireTenant(request), dto);
  }
}

@Controller('permissions')
export class PermissionsController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermissions('roles.manage')
  list(): { data: readonly string[] } {
    return { data: this.roles.listPermissions() };
  }
}
