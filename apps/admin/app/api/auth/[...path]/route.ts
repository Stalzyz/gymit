import { NextRequest, NextResponse } from 'next/server';

/**
 * Same-origin BFF for staff authentication. The browser only talks to this
 * route; httpOnly session cookies are forwarded server-to-server and are
 * never exposed to JavaScript.
 */
const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3001';

/**
 * Only staff session endpoints may be reached through this proxy. Tenant and
 * outlet selection still happens on the server through the API's own guards.
 */
const ALLOWED_PATHS = new Set([
  'login',
  'register',
  'refresh',
  'logout',
  'logout-all',
  'me',
  'switch-organization',
  'forgot-password',
  'reset-password',
  'mfa',
]);

/** Exact relative paths used by the typed OTP/Google client methods. */
const ALLOWED_EXACT_PATHS = new Set([
  'auth/otp/request',
  'auth/otp/resend',
  'auth/otp/verify',
  'auth/google/start',
]);

function resolveTarget(request: NextRequest): string | null {
  const path = request.nextUrl.pathname
    .replace(/^\/api\/auth\//, '')
    .replace(/^api\/v1\//, '')
    .split('/')
    .filter(Boolean)
    .join('/');
  const base = API_BASE_URL.replace(/\/$/, '');
  if (ALLOWED_EXACT_PATHS.has(path)) {
    return `${base}/api/v1/${path}${request.nextUrl.search}`;
  }
  const root = path.split('/')[0] ?? '';
  if (!ALLOWED_PATHS.has(root)) return null;
  // MFA setup/enable/disable are session-scoped and safe to proxy.
  if (root === 'mfa' && !/^mfa\/(setup|enable|disable)$/.test(path)) return null;
  return `${base}/api/v1/auth/${path}${request.nextUrl.search}`;
}

async function proxy(request: NextRequest): Promise<NextResponse> {
  const target = resolveTarget(request);
  if (!target) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Unknown staff auth path' } },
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
  // Login/refresh set both access and refresh cookies; forward every header.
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
