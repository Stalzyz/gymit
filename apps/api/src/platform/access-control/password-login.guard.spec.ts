import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/config.service';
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
});
