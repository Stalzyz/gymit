import { createApiClient } from '@gym-saas/api-client';
import { headers } from 'next/headers';

/**
 * Server-side platform client. The browser session cookie is forwarded to the
 * API so platform guards and MFA checks run against the real session; the UI
 * never supplies a platform identity of its own.
 */
export async function platformApi() {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get('cookie');
  return createApiClient({
    baseUrl: process.env.API_BASE_URL ?? 'http://localhost:3001',
    ...(cookie ? { headers: { Cookie: cookie } } : {}),
  });
}
