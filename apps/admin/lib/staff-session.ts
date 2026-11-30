import type { AuthSession } from '@gym-saas/types';
import { serverApi } from './api';

/**
 * Staff identity is always resolved by the API from the httpOnly session
 * cookie. The UI never reads a client-supplied organization or outlet.
 */
export async function getStaffSession(): Promise<AuthSession | null> {
  try {
    const api = await serverApi();
    return await api.auth.me();
  } catch {
    return null;
  }
}

/** Keep post-login redirects on this origin; never accept absolute URLs. */
export function safeNext(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return '/members';
  }
  return raw;
}
