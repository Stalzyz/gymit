import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** Spec alias: member sign-in is served by the PWA root. */
export default function MemberLoginAlias() {
  redirect('/');
}
