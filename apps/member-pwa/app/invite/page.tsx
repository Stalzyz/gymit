import { passwordLoginEnabled } from '@/lib/auth-availability';
import InviteForm from './invite-form';

// The gate is a deployment-time flag; read it per request, not at build time.
export const dynamic = 'force-dynamic';

export default function InvitePage() {
  return <InviteForm passwordLoginEnabled={passwordLoginEnabled()} />;
}
