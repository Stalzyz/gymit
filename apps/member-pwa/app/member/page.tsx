import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

/** Spec alias: the member PWA root is the canonical login/home experience. */
export default function MemberAlias() {
  redirect('/');
}
