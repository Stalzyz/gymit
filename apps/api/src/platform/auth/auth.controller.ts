import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  AuthOnly,
  RequirePasswordLogin,
} from '../access-control/access-control.decorators';
import { requireSession } from '../tenant/tenant-context.service';
import { ACCESS_COOKIE, CookieService, REFRESH_COOKIE } from './cookie.service';
import { AuthService } from './auth.service';
import {
  DisableUserMfaDto,
  EnableUserMfaDto,
  ForgotPasswordDto,
  LoginDto,
  SwitchOrganizationDto,
} from './auth.dto';
import { PasswordResetWithOtpDto, RegisterWithVerificationDto } from './otp.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: CookieService,
  ) {}

  @Post('register')
  @AllowAnonymous()
  @RequirePasswordLogin()
  async register(
    @Req() request: Request,
    @Body() dto: RegisterWithVerificationDto,
  ): Promise<unknown> {
    const result = await this.auth.register(dto, request.requestId);
    // No session cookie is issued: email verification is the first factor.
    return {
      user: result.user,
      organizations: result.organizations,
      verification: result.verification,
      whatsappVerification: result.whatsappVerification,
    };
  }

  @Post('login')
  @HttpCode(200)
  @AllowAnonymous()
  @RequirePasswordLogin()
  async login(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: LoginDto,
  ): Promise<unknown> {
    const result = await this.auth.login(dto, request.ip ?? 'unknown', request.requestId);
    this.cookies.setSessionCookies(response, result.tokens.accessToken, result.tokens.refreshToken);
    return { user: result.user, organizations: result.organizations };
  }

  @Post('refresh')
  @HttpCode(200)
  @AllowAnonymous()
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const refreshToken = request.cookies?.[REFRESH_COOKIE];
    if (!refreshToken) throw new UnauthorizedException('Refresh token is missing');
    // Tenant selection is only accepted by /auth/switch-organization, which
    // validates membership and outlet grants before updating the session.
    const tokens = await this.auth.refresh(refreshToken);
    this.cookies.setSessionCookies(response, tokens.accessToken, tokens.refreshToken);
    return { refreshed: true };
  }

  @Post('logout')
  @HttpCode(200)
  @AllowAnonymous()
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ loggedOut: true }> {
    await this.auth.logout(
      request.cookies?.[ACCESS_COOKIE] ?? '',
      request.cookies?.[REFRESH_COOKIE],
    );
    this.cookies.clearSessionCookies(response);
    return { loggedOut: true };
  }

  @Post('logout-all')
  @HttpCode(200)
  @AuthOnly()
  async logoutAll(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ loggedOutAll: true }> {
    await this.auth.logoutAll(requireSession(request.auth).userId, request.requestId);
    this.cookies.clearSessionCookies(response);
    return { loggedOutAll: true };
  }

  @Get('me')
  @AuthOnly()
  me(@Req() request: Request) {
    return this.auth.me(requireSession(request.auth).userId);
  }

  @Post('switch-organization')
  @HttpCode(200)
  @AuthOnly()
  switchOrganization(@Req() request: Request, @Body() dto: SwitchOrganizationDto) {
    const session = requireSession(request.auth);
    const accessToken = request.cookies?.[ACCESS_COOKIE];
    if (!accessToken) throw new UnauthorizedException('Session cookie is missing');
    return this.auth.switchOrganization(session.userId, accessToken, dto);
  }

  @Post('mfa/setup')
  @HttpCode(200)
  @AuthOnly()
  setupMfa(@Req() request: Request): Promise<unknown> {
    return this.auth.setupMfa(requireSession(request.auth).userId);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  @AuthOnly()
  enableMfa(@Req() request: Request, @Body() dto: EnableUserMfaDto): Promise<unknown> {
    return this.auth.enableMfa(requireSession(request.auth).userId, dto, request.requestId);
  }

  @Post('mfa/disable')
  @HttpCode(200)
  @AuthOnly()
  disableMfa(@Req() request: Request, @Body() dto: DisableUserMfaDto): Promise<unknown> {
    return this.auth.disableMfa(requireSession(request.auth).userId, dto, request.requestId);
  }

  @Post('forgot-password')
  @HttpCode(200)
  @AllowAnonymous()
  @RequirePasswordLogin()
  forgotPassword(@Body() dto: ForgotPasswordDto): Promise<{ accepted: true }> {
    return this.auth.forgotPassword(dto);
  }

  @Post('reset-password')
  @HttpCode(200)
  @AllowAnonymous()
  @RequirePasswordLogin()
  resetPassword(@Req() request: Request, @Body() dto: PasswordResetWithOtpDto): Promise<{ accepted: true }> {
    return this.auth.resetPassword(dto, request.requestId);
  }
}
