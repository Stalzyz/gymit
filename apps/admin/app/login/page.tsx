import { redirect } from 'next/navigation';
import { StaffLoginForm } from './login-form';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { getStaffSession, safeNext } from '../../lib/staff-session';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; signedOut?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getStaffSession()) redirect(next);

  const signedOut = params.signedOut === 'all' ? 'all' : params.signedOut === '1' ? '1' : undefined;
  return (
    <StaffLoginForm
      next={next}
      passwordLoginEnabled={passwordLoginEnabled()}
      signedOut={signedOut}
      memberBaseUrl={process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100'}
    />
  );
}
