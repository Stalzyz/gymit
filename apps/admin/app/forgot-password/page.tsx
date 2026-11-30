import { AuthFlowPaused } from '../../components/auth-shell';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { ForgotPasswordForm } from './forgot-password-form';

export const dynamic = 'force-dynamic';

export default function ForgotPasswordPage() {
  if (passwordLoginEnabled()) return <ForgotPasswordForm />;

  return (
    <AuthFlowPaused
      eyebrow="Gym SaaS · Account recovery"
      title="Reset your password"
      description="Password recovery is part of the same secure flow as password sign-in."
      heading="Password recovery is paused"
      message="No reset link is sent while sign-in is paused. No password was requested or accepted."
      alternateHref="/login"
      alternateLabel="Staff sign-in"
    />
  );
}
