import { passwordLoginEnabled } from '../../../lib/auth-availability';
import SuperAdminLoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function SuperAdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ signedOut?: string | string[] }>;
}) {
  const params = await searchParams;
  return (
    <SuperAdminLoginForm
      passwordLoginEnabled={passwordLoginEnabled()}
      signedOut={params.signedOut === '1'}
    />
  );
}
