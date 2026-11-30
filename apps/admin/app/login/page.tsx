import { redirect } from 'next/navigation';
import { StaffLoginForm } from './login-form';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { getStaffSession, safeNext } from '../../lib/staff-session';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getStaffSession()) redirect(next);

  return <StaffLoginForm next={next} passwordLoginEnabled={passwordLoginEnabled()} />;
}
