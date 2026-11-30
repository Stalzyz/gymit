import { AuthFlowPaused } from '../../components/auth-shell';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { ResetPasswordForm } from './reset-password-form';

export const dynamic = 'force-dynamic';

const first = (value?: string | string[]): string => (Array.isArray(value) ? (value[0] ?? '') : (value ?? ''));

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[]; challengeId?: string | string[] }>;
}) {
  const params = await searchParams;
  if (passwordLoginEnabled()) {
    return <ResetPasswordForm token={first(params.token)} challengeId={first(params.challengeId)} />;
  }

  return (
    <AuthFlowPaused
      eyebrow="Gym SaaS · Account recovery"
      title="Choose a new password"
      description="Password recovery is part of the same secure flow as password sign-in."
      heading="Password reset is paused"
      message="No new password is accepted while sign-in is paused. No code was requested."
      alternateHref="/forgot-password"
      alternateLabel="Recovery help"
    />
  );
}
