'use client';

import { createApiClient } from '@gym-saas/api-client';

/**
 * The typed API client talks only to the same-origin BFF. Member cookies are
 * httpOnly; no token is ever read, stored or cached in the browser.
 */
export const api = createApiClient({
  baseUrl: '/api/member',
  credentials: 'same-origin',
});

export const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : 'Something went wrong';
