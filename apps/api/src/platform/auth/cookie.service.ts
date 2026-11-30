import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { AppConfigService } from '../config/config.service';
import { ACCESS_TTL_SECONDS, REFRESH_TTL_SECONDS } from './session.service';

export const ACCESS_COOKIE = 'gym_access';
export const REFRESH_COOKIE = 'gym_refresh';
export const PLATFORM_COOKIE = 'gym_platform';
export const MEMBER_ACCESS_COOKIE = 'gym_member_access';
export const MEMBER_REFRESH_COOKIE = 'gym_member_refresh';
export const MEMBER_REFRESH_PATH = '/api/v1/member/auth';

@Injectable()
export class CookieService {
  constructor(private readonly config: AppConfigService) {}

  private get base(): { httpOnly: boolean; secure: boolean; sameSite: 'lax'; domain?: string } {
    const domain = this.config.values.APP_COOKIE_DOMAIN;
    return {
      httpOnly: true,
      secure: this.config.isProduction,
      sameSite: 'lax',
      ...(domain && domain !== 'localhost' ? { domain: domain.startsWith('.') ? domain : `.${domain}` } : {}),
    };
  }

  setSessionCookies(response: Response, accessToken: string, refreshToken: string): void {
    response.cookie(ACCESS_COOKIE, accessToken, {
      ...this.base,
      path: '/',
      maxAge: ACCESS_TTL_SECONDS * 1000,
    });
    response.cookie(REFRESH_COOKIE, refreshToken, {
      ...this.base,
      path: '/api/v1/auth',
      maxAge: REFRESH_TTL_SECONDS * 1000,
    });
  }

  setMemberSessionCookies(response: Response, accessToken: string, refreshToken: string): void {
    response.cookie(MEMBER_ACCESS_COOKIE, accessToken, {
      ...this.base,
      path: '/',
      maxAge: ACCESS_TTL_SECONDS * 1000,
    });
    response.cookie(MEMBER_REFRESH_COOKIE, refreshToken, {
      ...this.base,
      path: MEMBER_REFRESH_PATH,
      maxAge: REFRESH_TTL_SECONDS * 1000,
    });
  }

  setPlatformCookie(response: Response, token: string): void {
    response.cookie(PLATFORM_COOKIE, token, {
      ...this.base,
      path: '/',
      maxAge: 12 * 60 * 60 * 1000,
    });
  }

  clearSessionCookies(response: Response): void {
    response.clearCookie(ACCESS_COOKIE, { ...this.base, path: '/' });
    response.clearCookie(REFRESH_COOKIE, { ...this.base, path: '/api/v1/auth' });
  }

  clearMemberSessionCookies(response: Response): void {
    response.clearCookie(MEMBER_ACCESS_COOKIE, { ...this.base, path: '/' });
    response.clearCookie(MEMBER_REFRESH_COOKIE, { ...this.base, path: MEMBER_REFRESH_PATH });
  }

  clearPlatformCookie(response: Response): void {
    response.clearCookie(PLATFORM_COOKIE, { ...this.base, path: '/' });
  }
}
