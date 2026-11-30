import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  RequirePasswordLogin,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { CookieService } from '../../platform/auth/cookie.service';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { InvitationsService } from './invitations.service';
import { AcceptInvitationDto, CreateInvitationDto } from './invitations.dto';

@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly invitations: InvitationsService,
    private readonly cookies: CookieService,
  ) {}

  @Post()
  @RequirePermissions('staff.manage')
  @RequirePasswordLogin()
  create(@Req() request: Request, @Body() dto: CreateInvitationDto): Promise<unknown> {
    return this.invitations.create(requireTenant(request), dto);
  }

  @Post('accept')
  @AllowAnonymous()
  @RequirePasswordLogin()
  async accept(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: AcceptInvitationDto,
  ): Promise<unknown> {
    const result = await this.invitations.accept(request, dto);
    this.cookies.setSessionCookies(response, result.tokens.accessToken, result.tokens.refreshToken);
    return { userId: result.userId, organizationId: result.organizationId };
  }
}
