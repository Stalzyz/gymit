import { NextRequest, NextResponse } from 'next/server';

/**
 * Same-origin BFF for the member PWA. The browser only talks to this route;
 * httpOnly member cookies are forwarded server-to-server, never exposed to
 * JavaScript and never written to any device store.
 */
const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3001';

const ALLOWED_PREFIXES = [
  'member/auth/',
  'member/',
  'member-invitations',
];

/** Member OTP, Google and session endpoints, named exactly as the API exposes them. */
const ALLOWED_EXACT_PATHS = new Set([
  'member/auth/otp/request',
  'member/auth/otp/resend',
  'member/auth/otp/verify',
  'member/auth/google/start',
  'member/auth/refresh',
  'member/auth/logout',
  'member/auth/me',
]);

function resolveTarget(request: NextRequest): string | null {
  const path = request.nextUrl.pathname
    .replace(/^\/api\/member\//, '')
    .replace(/^api\/v1\//, '')
    .split('/')
    .filter(Boolean)
    .join('/');
  if (
    !ALLOWED_EXACT_PATHS.has(path) &&
    !ALLOWED_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))
  ) {
    return null;
  }
  const query = request.nextUrl.search;
  return `${API_BASE_URL.replace(/\/$/, '')}/api/v1/${path}${query}`;
}

async function proxy(request: NextRequest): Promise<NextResponse> {
  const target = resolveTarget(request);
  if (!target) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Unknown member API path' } },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const headers = new Headers();
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const origin = request.headers.get('origin');
  if (origin) headers.set('origin', origin);
  const idempotencyKey = request.headers.get('idempotency-key');
  if (idempotencyKey) headers.set('idempotency-key', idempotencyKey);

  const method = request.method.toUpperCase();
  const hasBody = !['GET', 'HEAD'].includes(method);
  const upstream = await fetch(target, {
    method,
    headers,
    ...(hasBody ? { body: await request.text() } : {}),
    cache: 'no-store',
  });

  const body = await upstream.text();
  const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
  for (const value of upstream.headers.getSetCookie()) {
    responseHeaders.append('set-cookie', value);
  }
  const upstreamContentType = upstream.headers.get('content-type');
  if (upstreamContentType) responseHeaders.set('content-type', upstreamContentType);
  return new NextResponse(body || null, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
