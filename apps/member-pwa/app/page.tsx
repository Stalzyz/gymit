import { passwordLoginEnabled } from '@/lib/auth-availability';
import { MemberApp } from './member-app';

// The gate is a deployment-time flag; read it per request, not at build time.
export const dynamic = 'force-dynamic';

export default function MemberHome() {
  return <MemberApp passwordLoginEnabled={passwordLoginEnabled()} />;
}
