import { createApiClient } from '@gym-saas/api-client';
import { headers } from 'next/headers';

/**
 * Server components call the API with the browser's session cookie. Tenant and
 * outlet selection stay on the server-side session; the UI never trusts a
 * client-supplied organizationId.
 */
export async function serverApi() {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get('cookie');
  return createApiClient({
    baseUrl: process.env.API_BASE_URL ?? 'http://localhost:3001',
    ...(cookie ? { headers: { Cookie: cookie } } : {}),
  });
}

export const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : 'Unknown API error';
