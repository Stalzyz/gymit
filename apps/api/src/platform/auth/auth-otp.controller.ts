import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  RequireInteractiveAuth,
} from '../access-control/access-control.decorators';
import { AuthService } from './auth.service';
import { CookieService } from './cookie.service';
import {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  GoogleCallbackDto,
  GoogleStartDto,
} from './otp.dto';

/** Staff/platform OTP entrance and the server-side Google authorization-code flow. */
@Controller('auth')
export class AuthOtpController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: CookieService,
  ) {}

  @Post('otp/request')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  request(@Req() request: Request, @Body() dto: AuthOtpRequestDto): Promise<unknown> {
    return this.auth.requestOtp(dto, request.ip, request.requestId);
  }

  @Post('otp/resend')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  resend(@Req() request: Request, @Body() dto: AuthOtpResendDto): Promise<unknown> {
    return this.auth.resendOtp(dto, request.ip, request.requestId);
  }

  @Post('otp/verify')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  async verify(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: AuthOtpVerifyDto,
  ): Promise<unknown> {
    const result = await this.auth.verifyOtp(dto, request.ip, request.requestId);
    if (result.purpose === 'LOGIN') {
      this.cookies.setSessionCookies(
        response,
        result.tokens.accessToken,
        result.tokens.refreshToken,
      );
      return { verified: true, user: result.user, organizations: result.organizations };
    }
    if (result.purpose === 'PASSWORD_RESET') {
      return { accepted: true, resetToken: result.resetToken };
    }
    return { verified: true, purpose: result.purpose };
  }

  @Post('google/start')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  googleStart(@Req() request: Request, @Body() dto: GoogleStartDto): Promise<unknown> {
    return this.auth.startGoogle(dto, request.requestId);
  }

  @Get('google/callback')
  @AllowAnonymous()
  @RequireInteractiveAuth()
  googleCallbackGet(
    @Query() dto: GoogleCallbackDto,
    @Res() response: Response,
  ): Promise<void> {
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

  private async redirectAfterGoogle(
    dto: GoogleCallbackDto,
    response: Response,
    requestId?: string,
  ): Promise<void> {
    const result = await this.auth.handleGoogleCallback(dto.code, dto.state, requestId);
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
