import { passwordLoginEnabled } from '../../lib/auth-availability';
import { RegisterForm } from './register-form';

export const dynamic = 'force-dynamic';

// Owner onboarding starts with a real, empty form; no demo identity is submitted.
export default function RegisterPage() {
  return <RegisterForm passwordLoginEnabled={passwordLoginEnabled()} />;
}
