import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/config.service';
import { AuthOtpController } from '../auth/auth-otp.controller';
import { PASSWORD_LOGIN_KEY } from './access-control.decorators';
import {
  PASSWORD_LOGIN_DISABLED_CODE,
  PasswordLoginGuard,
} from './password-login.guard';

const handler = () => undefined;
const controller = class TestController {};
const context = {
  getHandler: () => handler,
  getClass: () => controller,
} as unknown as ExecutionContext;

function guard(requiresPassword: boolean, enabled: boolean): PasswordLoginGuard {
  const reflector = {
    getAllAndOverride: vi.fn().mockReturnValue(requiresPassword),
  } as unknown as Reflector;
  const config = { passwordLoginEnabled: enabled } as AppConfigService;
  return new PasswordLoginGuard(reflector, config);
}

describe('PasswordLoginGuard', () => {
  it('allows routes that do not accept a password', () => {
    expect(guard(false, false).canActivate(context)).toBe(true);
  });

  it('allows password routes when production sign-off has enabled them', () => {
    expect(guard(true, true).canActivate(context)).toBe(true);
  });

  it('blocks password routes with a machine-readable code when paused', () => {
    expect(() => guard(true, false).canActivate(context)).toThrow(ForbiddenException);
    try {
      guard(true, false).canActivate(context);
    } catch (error) {
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: PASSWORD_LOGIN_DISABLED_CODE,
      });
    }
  });

  it('fail-closes real OTP and Google routes when the flag is paused', () => {
    const reflector = new Reflector();
    const config = { passwordLoginEnabled: false } as AppConfigService;
    const otpGuard = new PasswordLoginGuard(reflector, config);

    for (const handler of [
      AuthOtpController.prototype.request,
      AuthOtpController.prototype.verify,
      AuthOtpController.prototype.googleStart,
      AuthOtpController.prototype.googleCallbackGet,
    ]) {
      const routeContext = {
        getHandler: () => handler,
        getClass: () => AuthOtpController,
      } as unknown as ExecutionContext;

      expect(reflector.getAllAndOverride<boolean>(PASSWORD_LOGIN_KEY, [
        handler,
        AuthOtpController,
      ])).toBe(true);
      expect(() => otpGuard.canActivate(routeContext)).toThrow(ForbiddenException);
      try {
        otpGuard.canActivate(routeContext);
      } catch (error) {
        expect((error as ForbiddenException).getResponse()).toMatchObject({
          code: PASSWORD_LOGIN_DISABLED_CODE,
        });
      }
    }
  });
});
