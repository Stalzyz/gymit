import { SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@gym-saas/types';

export const PUBLIC_KEY = 'gym:public';
export const ALLOW_ANONYMOUS_KEY = 'gym:allow-anonymous';
export const AUTH_ONLY_KEY = 'gym:auth-only';
export const PLATFORM_PERMISSIONS_KEY = 'gym:platform-permissions';
export const TENANT_PERMISSIONS_KEY = 'gym:tenant-permissions';
export const ENTITLEMENT_KEY = 'gym:entitlement';
export const LIMIT_KEY = 'gym:limit';
export const ALLOW_INACTIVE_KEY = 'gym:allow-inactive';
export const PLATFORM_MFA_EXEMPT_KEY = 'gym:platform-mfa-exempt';
export const PASSWORD_LOGIN_KEY = 'gym:password-login';

/** No auth/session/CSRF. Health checks only. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Auth is optional (login, invite acceptance); a supplied cookie is still verified. */
export const AllowAnonymous = () => SetMetadata(ALLOW_ANONYMOUS_KEY, true);

/** Requires a verified session but deliberately has no tenant selected. */
export const AuthOnly = () => SetMetadata(AUTH_ONLY_KEY, true);

/** Every tenant route must declare its permissions; missing metadata fails closed. */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(TENANT_PERMISSIONS_KEY, permissions);

/** Platform routes use a separate cookie and always write an audit row. */
export const RequirePlatformPermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(PLATFORM_PERMISSIONS_KEY, permissions);

/** Route is only available when the active plan includes this feature. */
export const RequireEntitlement = (entitlement: string) =>
  SetMetadata(ENTITLEMENT_KEY, entitlement);

/** Route creates a metered resource and is blocked when the plan cap is reached. */
export const RequireLimit = (metric: string) => SetMetadata(LIMIT_KEY, metric);

/** Billing/remediation route stays writable while a subscription is past due. */
export const AllowWhenSubscriptionInactive = () => SetMetadata(ALLOW_INACTIVE_KEY, true);

/** MFA enrollment endpoints must be reachable before MFA is enabled. */
export const AllowPlatformWithoutMfa = () => SetMetadata(PLATFORM_MFA_EXEMPT_KEY, true);

/**
 * Marks an interactive authentication route: password, OTP or OAuth. The global
 * guard blocks every such route until the production-ready flag is enabled.
 * Refresh/logout/me stay unmarked so existing sessions can still be cleaned up.
 */
export const RequirePasswordLogin = () => SetMetadata(PASSWORD_LOGIN_KEY, true);

/** OTP and Google sign-in use the same fail-closed gate as password sign-in. */
export const RequireInteractiveAuth = RequirePasswordLogin;
