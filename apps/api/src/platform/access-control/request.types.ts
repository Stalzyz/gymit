import type { PermissionKey, TenantContext } from '@gym-saas/types';

export interface SessionIdentity {
  sessionId: string;
  familyId: string;
  userId: string;
  organizationId?: string;
  outletId?: string;
  version: number;
}

export interface AuthenticatedUser extends SessionIdentity {
  email: string;
  name: string;
}

export interface PlatformIdentity {
  platformUserId: string;
  email: string;
  role: 'SUPER_ADMIN' | 'SUPPORT';
  mfaEnabled: boolean;
  permissions: ReadonlySet<PermissionKey>;
}

/** Resolved from a member session and a live member row; never from the request body. */
export interface MemberAuthIdentity {
  sessionId: string;
  familyId: string;
  userId: string;
  memberId: string;
  organizationId: string;
  organizationSlug: string;
  outletId?: string;
}

// Express keeps its per-request augmentation surface on the Express namespace.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthenticatedUser;
      tenant?: TenantContext;
      platformAuth?: PlatformIdentity;
      memberAuth?: MemberAuthIdentity;
    }
  }
}

export {};
