import { NextRequest, NextResponse } from 'next/server';

const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ALLOWED_ROOTS = new Set(['members', 'membership-plans', 'invitations', 'roles']);

function targetFor(request: NextRequest): string | null {
  const path = request.nextUrl.pathname
    .replace(/^\/api\/tenant\//, '')
    .split('/')
    .filter(Boolean)
    .join('/');
  const root = path.split('/')[0] ?? '';
  if (!ALLOWED_ROOTS.has(root)) return null;
  return `${API_BASE_URL.replace(/\/$/, '')}/api/v1/${path}${request.nextUrl.search}`;
}

async function proxy(request: NextRequest): Promise<NextResponse> {
  const target = targetFor(request);
  if (!target) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Unknown tenant path' } }, { status: 404 });

  const headers = new Headers();
  for (const name of ['cookie', 'content-type', 'origin', 'x-csrf-token']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const method = request.method.toUpperCase();
  const upstream = await fetch(target, {
    method,
    headers,
    ...(method === 'GET' || method === 'HEAD' ? {} : { body: await request.text() }),
    cache: 'no-store',
  });
  const responseHeaders = new Headers({ 'Cache-Control': 'no-store' });
  for (const value of upstream.headers.getSetCookie()) responseHeaders.append('set-cookie', value);
  const contentType = upstream.headers.get('content-type');
  if (contentType) responseHeaders.set('content-type', contentType);
  return new NextResponse(await upstream.text(), { status: upstream.status, headers: responseHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
