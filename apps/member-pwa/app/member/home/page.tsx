import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** Spec alias: the member PWA root renders login and the signed-in home. */
export default function MemberHomeAlias() {
  redirect('/');
}
