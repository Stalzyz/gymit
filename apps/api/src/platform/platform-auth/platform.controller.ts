import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AllowAnonymous,
  AllowPlatformWithoutMfa,
  RequireInteractiveAuth,
  RequirePasswordLogin,
  RequirePlatformPermissions,
} from '../access-control/access-control.decorators';
import { CookieService, PLATFORM_COOKIE } from '../auth/cookie.service';
import {
  AuthOtpRequestDto,
  AuthOtpResendDto,
  AuthOtpVerifyDto,
  PasswordResetWithOtpDto,
} from '../auth/otp.dto';
import { OrganizationQueryDto } from '../saas-billing/saas-billing.dto';
import { SaasBillingService } from '../saas-billing/saas-billing.service';
import { PlatformAuthService } from './platform-auth.service';
import { PlatformAdminService } from './platform-admin.service';
import {
  AuditQueryDto,
  CreatePlatformOrganizationDto,
  EnableMfaDto,
  PlatformLoginDto,
  PlatformReasonDto,
  UpdatePlatformOrganizationDto,
  UpdatePlatformOwnerDto,
} from './platform.dto';

@Controller('super-admin')
export class PlatformController {
  constructor(
    private readonly platformAuth: PlatformAuthService,
    private readonly admin: PlatformAdminService,
    private readonly billing: SaasBillingService,
    private readonly cookies: CookieService,
  ) {}

  @Post('login')
  @HttpCode(200)
  @AllowAnonymous()
  @RequirePasswordLogin()
  async login(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() dto: PlatformLoginDto,
  ): Promise<unknown> {
    const result = await this.platformAuth.login(dto.email, dto.password, {
      ...(dto.code !== undefined ? { code: dto.code } : {}),
      ...(dto.recoveryCode !== undefined ? { recoveryCode: dto.recoveryCode } : {}),
      requestId: request.requestId,
    });
    this.cookies.setPlatformCookie(response, result.token);
    return {
      identity: {
        platformUserId: result.identity.platformUserId,
        email: result.identity.email,
        role: result.identity.role,
      },
      mfaRequired: false,
    };
  }

  @Post('otp/request')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  otpRequest(@Req() request: Request, @Body() dto: AuthOtpRequestDto): Promise<unknown> {
    return this.platformAuth.requestOtp(dto, request.ip, request.requestId);
  }

  @Post('otp/resend')
  @HttpCode(200)
  @AllowAnonymous()
  @RequireInteractiveAuth()
  otpResend(@Req() request: Request, @Body() dto: AuthOtpResendDto): Promise<unknown> {
    return this.platformAuth.resendOtp(dto, request.ip, request.requestId);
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
    const result = await this.platformAuth.verifyOtp(dto, request.ip, request.requestId);
    if (result.purpose === 'LOGIN' && !result.mfaRequired) {
      this.cookies.setPlatformCookie(response, result.token);
      return { verified: true, mfaRequired: false, identity: result.identity };
    }
    if (result.purpose === 'LOGIN') {
      return { verified: true, mfaRequired: true, challengeId: result.challengeId };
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
  resetPassword(
    @Req() request: Request,
    @Body() dto: PasswordResetWithOtpDto,
  ): Promise<{ accepted: true }> {
    return this.platformAuth.resetPassword(dto, request.requestId);
  }

  @Post('logout')
  @HttpCode(200)
  @RequirePlatformPermissions('platform.audit.read')
  @AllowPlatformWithoutMfa()
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ loggedOut: true }> {
    const token = request.cookies?.[PLATFORM_COOKIE];
    if (!token) throw new UnauthorizedException('Platform authentication required');
    await this.platformAuth.logout(token, request.requestId);
    this.cookies.clearPlatformCookie(response);
    return { loggedOut: true };
  }

  @Post('mfa/setup')
  @RequirePlatformPermissions('platform.audit.read')
  @AllowPlatformWithoutMfa()
  setupMfa(@Req() request: Request): Promise<unknown> {
    return this.platformAuth.setupMfa(requirePlatformUser(request).platformUserId);
  }

  @Post('mfa/enable')
  @RequirePlatformPermissions('platform.audit.read')
  @AllowPlatformWithoutMfa()
  enableMfa(@Req() request: Request, @Body() dto: EnableMfaDto): Promise<unknown> {
    return this.platformAuth.enableMfa(requirePlatformUser(request).platformUserId, dto.code);
  }

  @Get('organizations')
  @RequirePlatformPermissions('platform.organizations.read')
  organizations(
    @Req() request: Request,
    @Query() query: OrganizationQueryDto,
  ): Promise<unknown[]> {
    return this.billing.listOrganizations(query, requirePlatformUser(request), request.requestId);
  }

  @Post('organizations')
  @RequirePlatformPermissions('platform.organizations.write')
  createOrganization(
    @Req() request: Request,
    @Body() dto: CreatePlatformOrganizationDto,
  ): Promise<unknown> {
    return this.admin.createOrganization(dto, requirePlatformUser(request), request.requestId);
  }

  @Get('audit-logs')
  @RequirePlatformPermissions('platform.audit.read')
  auditLogs(@Query() query: AuditQueryDto): Promise<unknown[]> {
    return this.admin.listAuditLogs(query.organizationId);
  }

  @Patch('organizations/:id/owner')
  @RequirePlatformPermissions('platform.organizations.write')
  updateOrganizationOwner(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdatePlatformOwnerDto,
  ): Promise<unknown> {
    return this.admin.updateOrganizationOwner(id, dto, requirePlatformUser(request), request.requestId);
  }

  @Patch('organizations/:id/suspend')
  @RequirePlatformPermissions('platform.organizations.write')
  suspend(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: PlatformReasonDto,
  ): Promise<unknown> {
    return this.admin.suspendOrganization(
      id,
      dto.reason,
      requirePlatformUser(request),
      request.requestId,
    );
  }

  @Patch('organizations/:id/settings')
  @RequirePlatformPermissions('platform.organizations.write')
  updateOrganization(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdatePlatformOrganizationDto,
  ): Promise<unknown> {
    return this.admin.updateOrganization(id, dto, requirePlatformUser(request), request.requestId);
  }
}

const requirePlatformUser = (request: Request) => {
  if (!request.platformAuth) {
    throw new Error('PlatformGuard did not populate request.platformAuth');
  }
  return request.platformAuth;
};
