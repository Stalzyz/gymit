import { passwordLoginEnabled } from '@/lib/auth-availability';
import { MemberApp } from './member-app';

// The gate is a deployment-time flag; read it per request, not at build time.
export const dynamic = 'force-dynamic';

export default async function MemberHome({
  searchParams,
}: {
  searchParams: Promise<{ signedOut?: string | string[] }>;
}) {
  const params = await searchParams;
  return (
    <MemberApp
      passwordLoginEnabled={passwordLoginEnabled()}
      signedOut={params.signedOut === '1'}
      adminBaseUrl={process.env.WEB_BASE_URL ?? 'http://localhost:3000'}
    />
  );
}
