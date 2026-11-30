import type { Type } from '@nestjs/common';
import {
  GUARDS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { DiscoveryService } from '@nestjs/core/discovery';
import { ModulesContainer } from '@nestjs/core/injector/modules-container';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import {
  ALLOW_ANONYMOUS_KEY,
  AUTH_ONLY_KEY,
  PASSWORD_LOGIN_KEY,
  PLATFORM_PERMISSIONS_KEY,
  PUBLIC_KEY,
  TENANT_PERMISSIONS_KEY,
} from './access-control.decorators';

/**
 * CI gate for SECURITY.md §8 "no undocumented route". It scans the controllers
 * actually registered by AppModule (not a hand-maintained list) and reads route
 * metadata through the same Reflector the guards use at runtime.
 *
 * Deliberate exceptions are explicit guard metadata, not missing metadata:
 * - @Public: /health, signed provider webhooks (Meta, Razorpay and email);
 * - @AllowAnonymous / @AuthOnly: login, MFA, invites, member portal entrance;
 * - @RequirePlatformPermissions: super-admin/platform routes;
 * - @UseGuards: routes with a dedicated guard (for example the member portal).
 * Swagger's /api/docs is mounted directly by Express in main.ts, so it has no
 * Nest controller/route metadata to scan and is documented here as an exception.
 */

type Route = {
  controller: string;
  method: string;
  methodName: string;
  path: string;
  permissions: string[] | undefined;
  allowed: boolean;
  passwordGated: boolean;
};

describe('route permission/decorator metadata coverage', () => {
  let moduleRef: TestingModule;
  let routes: Route[];

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    // Lifecycle hooks are intentionally not started: this gate only inspects
    // registration metadata and must not require live Postgres/Redis.
    const discovery = new DiscoveryService(moduleRef.get(ModulesContainer));
    const reflector = new Reflector();

    routes = discovery.getControllers().flatMap((wrapper) => {
      const controller = wrapper.metatype as Type<object>;
      return Object.getOwnPropertyNames(controller.prototype)
        .filter((name) => name !== 'constructor')
        .flatMap((name): Route[] => {
          const handler = (controller.prototype as Record<string, unknown>)[name];
          if (typeof handler !== 'function' || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) {
            return [];
          }
          const targets = [handler, controller];
          const tenantPermissions = reflector.getAllAndOverride<string[]>(TENANT_PERMISSIONS_KEY, targets) as
            | string[]
            | undefined;
          const platformPermissions = reflector.getAllAndOverride<string[]>(PLATFORM_PERMISSIONS_KEY, targets) as
            | string[]
            | undefined;
          const permissions = tenantPermissions ?? platformPermissions;
          const allowed =
            reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets) === true ||
            reflector.getAllAndOverride<boolean>(ALLOW_ANONYMOUS_KEY, targets) === true ||
            reflector.getAllAndOverride<boolean>(AUTH_ONLY_KEY, targets) === true ||
            tenantPermissions !== undefined ||
            platformPermissions !== undefined ||
            reflector.getAllAndOverride<unknown>(GUARDS_METADATA, targets) !== undefined;
          return [
            {
              controller: controller.name,
              method: String(Reflect.getMetadata(METHOD_METADATA, handler)),
              methodName: name,
              path: `${String(Reflect.getMetadata(PATH_METADATA, controller) ?? '')}/${String(Reflect.getMetadata(PATH_METADATA, handler) ?? '')}`,
              permissions,
              allowed,
              passwordGated:
                reflector.getAllAndOverride<boolean>(PASSWORD_LOGIN_KEY, targets) === true,
            },
          ];
        });
    });
  });

  afterAll(async () => {
    await moduleRef?.close();
  });

  it('discovers every registered controller route', () => {
    expect(routes.length).toBeGreaterThan(100);
    expect(new Set(routes.map((route) => route.path)).size).toBeGreaterThan(50);
    expect(routes.some((route) => route.controller === 'HealthController' && route.path.startsWith('health'))).toBe(true);
    expect(routes.some((route) => route.controller === 'MetaWebhookController')).toBe(true);
    expect(routes.some((route) => route.controller === 'AuthController')).toBe(true);
    expect(routes.some((route) => route.controller === 'PlatformController' || route.controller === 'SaasBillingController')).toBe(true);
  });

  it('gives every non-public route explicit permission or guard metadata', () => {
    const missing = routes
      .filter((route) => !route.allowed)
      .map((route) => `${route.controller}.${route.methodName} (${route.method} ${route.path})`);
    expect(missing).toEqual([]);
  });

  it('never accepts an empty permission list as coverage', () => {
    const empty = routes
      .filter((route) => route.permissions !== undefined && route.permissions.length === 0)
      .map((route) => `${route.controller}.${route.methodName}`);
    expect(empty).toEqual([]);
  });

  it('gates every password-bearing route with explicit metadata', () => {
    const normalize = (path: string): string => path.replace(/^\/+/, '').replace(/\/+$/, '');
    const passwordPaths = [
      'auth/register',
      'auth/login',
      'auth/forgot-password',
      'auth/reset-password',
      'invitations',
      'invitations/accept',
      'super-admin/login',
      'member/auth/login',
      'member-invitations',
      'member-invitations/accept',
    ];
    const missing = passwordPaths.filter(
      (path) => !routes.some((route) => normalize(route.path) === path && route.passwordGated),
    );
    expect(missing).toEqual([]);
  });
});
