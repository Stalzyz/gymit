import { AuthFlowPaused } from '../../components/auth-shell';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { RegisterForm } from './register-form';

export const dynamic = 'force-dynamic';

export default function RegisterPage() {
  if (passwordLoginEnabled()) return <RegisterForm />;

  return (
    <AuthFlowPaused
      eyebrow="Gym SaaS · Get started"
      title="Create your gym account"
      description="Owner registration and workspace provisioning are part of the same secure flow as password sign-in."
      heading="Gym owner registration is paused"
      message="No password or organization details are accepted until production readiness is signed off. Existing owners can still use an active session."
      alternateHref="/login"
      alternateLabel="Staff sign-in"
      note="Multi-step outlet and subscription selection will be enabled with the production onboarding release."
    />
  );
}
