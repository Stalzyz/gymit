import { RegisterForm } from './register-form';

export const dynamic = 'force-dynamic';

// Owner onboarding starts with a real, empty form; no demo identity is submitted.
export default function RegisterPage() {
  // Directly render the registration form; we no longer gate it behind a feature flag.
  return <RegisterForm />;
}
