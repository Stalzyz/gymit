import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  RequirePasswordLogin,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { CookieService } from '../../platform/auth/cookie.service';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import { MemberAuthService } from './member-auth.service';
import {
  AcceptMemberInvitationDto,
  CreateMemberInvitationDto,
} from './member-portal.dto';

@Controller('member-invitations')
export class MemberInvitationController {
  constructor(
    private readonly auth: MemberAuthService,
    private readonly cookies: CookieService,
  ) {}

  @Post()
  @RequirePermissions('members.update')
  @RequirePasswordLogin()
  create(@Req() request: Request, @Body() dto: CreateMemberInvitationDto): Promise<unknown> {
    return this.auth.invite(requireTenant(request), dto);
  }

  @Post('accept')
  @AllowAnonymous()
  @HttpCode(200)
  @RequirePasswordLogin()
  async accept(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: AcceptMemberInvitationDto,
  ): Promise<unknown> {
    const result = await this.auth.accept(dto);
    this.cookies.setMemberSessionCookies(
      response,
      result.tokens.accessToken,
      result.tokens.refreshToken,
    );
    return { user: result.user, member: result.member, organization: result.organization };
  }
}
