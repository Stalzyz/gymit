import { AuthFlowPaused } from '../../components/auth-shell';

export const dynamic = 'force-dynamic';

export default function VerifyOtpPage() {
  return (
    <AuthFlowPaused
      eyebrow="Gym SaaS · Verification"
      title="Verify your identity"
      description="One-time codes are reserved for a future passwordless release."
      heading="Phone and OTP sign-in is reserved"
      message="This deployment does not send or accept one-time codes. No phone number or code was requested."
      alternateHref="/login"
      alternateLabel="Staff sign-in"
      note="Password sign-in remains paused until production readiness is signed off."
    />
  );
}
