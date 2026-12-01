import { NextRequest, NextResponse } from 'next/server';
import { resolveTenantProxyTarget } from '../../../../lib/tenant-proxy';

const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3001';

async function proxy(request: NextRequest): Promise<NextResponse> {
  const target = resolveTenantProxyTarget(
    request.nextUrl.pathname,
    request.nextUrl.search,
    API_BASE_URL,
  );
  if (!target) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Unknown tenant path' } }, { status: 404 });

  const headers = new Headers();
  for (const name of [
    'cookie',
    'content-type',
    'origin',
    'x-csrf-token',
    'idempotency-key',
    'x-organization-id',
    'x-outlet-id',
  ]) {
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
