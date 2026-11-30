import { AuthFlowPaused } from '../../components/auth-shell';
import { passwordLoginEnabled } from '../../lib/auth-availability';
import { VerifyOtpForm } from './verify-otp-form';

export const dynamic = 'force-dynamic';

export default async function VerifyOtpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!passwordLoginEnabled()) {
    return (
      <AuthFlowPaused
        eyebrow="Gym SaaS · Verification"
        title="Verify your identity"
        description="Email and linked WhatsApp verification are part of the same secure flow as password sign-in."
        heading="Verification is paused"
        message="No one-time code is sent or accepted while sign-in is paused. No destination was requested."
        alternateHref="/login"
        alternateLabel="Staff sign-in"
        note="Existing sessions keep working for account access and session cleanup."
      />
    );
  }

  const params = await searchParams;
  return (
    <VerifyOtpForm
      channel={params.channel}
      purpose={params.purpose}
      email={params.email}
      whatsappNumber={params.whatsappNumber}
      challengeId={params.challengeId}
      next={params.next}
      audience={params.audience}
    />
  );
}
