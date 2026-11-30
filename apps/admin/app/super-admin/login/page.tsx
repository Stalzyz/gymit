import { passwordLoginEnabled } from '../../../lib/auth-availability';
import SuperAdminLoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default function SuperAdminLoginPage() {
  return <SuperAdminLoginForm passwordLoginEnabled={passwordLoginEnabled()} />;
}
