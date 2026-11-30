import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** Spec alias: members live on the dedicated PWA origin, not in the admin app. */
export default function MemberPortalAlias() {
  redirect(process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100');
}
