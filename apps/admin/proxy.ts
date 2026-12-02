import { NextRequest, NextResponse } from 'next/server';

/**
 * UX-only redirect for signed-out staff. This is not an authorization layer:
 * every server component and API proxy still validates the session with the
 * backend, and tenant/outlet selection stays server-side.
 */
const PUBLIC_PREFIXES = [
  '/home',
  '/landing',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-otp',
  '/preview',
  '/api/',
  '/super-admin',
  '/member',
  '/icon',
  '/manifest',
  '/favicon',
];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const returnTo = `${pathname}${search}`;

  const headers = new Headers(request.headers);
  headers.set('x-ui-path', returnTo);
  const response = NextResponse.next({ request: { headers } });

  if (pathname === '/' || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return response;
  }
  if (!request.cookies.has('gym_access')) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', returnTo);
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
