import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  RequireInteractiveAuth,
  RequirePasswordLogin,
} from '../../platform/access-control/access-control.decorators';
import { MemberGuard } from '../../platform/access-control/member.guard';
import {
  MEMBER_ACCESS_COOKIE,
  MEMBER_REFRESH_COOKIE,
} from '../../platform/auth/cookie.service';
import { CookieService } from '../../platform/auth/cookie.service';
import {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  GoogleCallbackDto,
  GoogleStartDto,
  PasswordResetWithOtpDto,
} from '../../platform/auth/otp.dto';
import { MemberAuthService } from './member-auth.service';
import { MemberLoginDto } from './member-portal.dto';

@Controller('member/auth')
export class MemberAuthController {
  constructor(
    private readonly auth: MemberAuthService,
    private readonly cookies: CookieService,
  ) {}

  @Post('login')
  @AllowAnonymous()
  @HttpCode(200)
  @RequirePasswordLogin()
  async login(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: MemberLoginDto,
  ): Promise<unknown> {
    const result = await this.auth.login(dto, request.ip ?? 'unknown');
    this.cookies.setMemberSessionCookies(
      response,
      result.tokens.accessToken,
      result.tokens.refreshToken,
    );
    return { user: result.user, member: result.member, organization: result.organization };
  }

  @Post('otp/request')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  otpRequest(@Req() request: Request, @Body() dto: AuthOtpRequestDto): Promise<unknown> {
    return this.auth.requestOtp(dto, request.ip, request.requestId);
  }

  @Post('otp/resend')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  otpResend(@Req() request: Request, @Body() dto: AuthOtpResendDto): Promise<unknown> {
    return this.auth.resendOtp(dto, request.ip, request.requestId);
  }

  @Post('otp/verify')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  async otpVerify(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: AuthOtpVerifyDto,
  ): Promise<unknown> {
    const result = await this.auth.verifyOtp(dto, request.ip, request.requestId);
    if (result.purpose === 'LOGIN') {
      this.cookies.setMemberSessionCookies(
        response,
        result.tokens.accessToken,
        result.tokens.refreshToken,
      );
      return { verified: true, user: result.user, member: result.member, organization: result.organization };
    }
    if (result.purpose === 'PASSWORD_RESET') {
      return { accepted: true, resetToken: result.resetToken };
    }
    return { verified: true, purpose: result.purpose };
  }

  @Post('reset-password')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  resetPassword(@Req() request: Request, @Body() dto: PasswordResetWithOtpDto): Promise<{ accepted: true }> {
    return this.auth.resetPassword(dto, request.requestId);
  }

  @Post('google/start')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  googleStart(@Req() request: Request, @Body() dto: GoogleStartDto): Promise<unknown> {
    return this.auth.googleStart(dto, request.requestId);
  }

  @Get('google/callback')
  @AllowAnonymous()
  @RequireInteractiveAuth()
  googleCallbackGet(@Query() dto: GoogleCallbackDto, @Res() response: Response): Promise<void> {
    return this.redirectAfterGoogle(dto, response);
  }

  @Post('google/callback')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  googleCallbackPost(
    @Req() request: Request,
    @Body() dto: GoogleCallbackDto,
    @Res() response: Response,
  ): Promise<void> {
    return this.redirectAfterGoogle(dto, response, request.requestId);
  }

  @Post('refresh')
  @AllowAnonymous()
  @HttpCode(200)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ refreshed: true }> {
    const token = request.cookies?.[MEMBER_REFRESH_COOKIE];
    if (!token) throw new UnauthorizedException('Member refresh token is missing');
    const tokens = await this.auth.refresh(token);
    this.cookies.setMemberSessionCookies(response, tokens.accessToken, tokens.refreshToken);
    return { refreshed: true };
  }

  @Post('logout')
  @AllowAnonymous()
  @HttpCode(200)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ loggedOut: true }> {
    await this.auth.logout(
      request.cookies?.[MEMBER_ACCESS_COOKIE],
      request.cookies?.[MEMBER_REFRESH_COOKIE],
    );
    this.cookies.clearMemberSessionCookies(response);
    return { loggedOut: true };
  }

  @Get('me')
  @AllowAnonymous()
  @UseGuards(MemberGuard)
  me(@Req() request: Request): Promise<unknown> {
    const identity = request.memberAuth;
    if (!identity) throw new UnauthorizedException('Member session is missing');
    return this.auth.me(identity.userId, identity.memberId, identity.organizationId);
  }

  private async redirectAfterGoogle(
    dto: GoogleCallbackDto,
    response: Response,
    requestId?: string,
  ): Promise<void> {
    const result = await this.auth.googleCallback(dto.code, dto.state, requestId);
    if (result.audience === 'MEMBER' && result.memberTokens) {
      this.cookies.setMemberSessionCookies(
        response,
        result.memberTokens.accessToken,
        result.memberTokens.refreshToken,
      );
    } else if (result.tokens) {
      this.cookies.setSessionCookies(
        response,
        result.tokens.accessToken,
        result.tokens.refreshToken,
      );
    }
    response.redirect(result.redirectTo);
  }
}
