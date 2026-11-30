import { redirect } from 'next/navigation';
import { getStaffSession } from '../lib/staff-session';

export const dynamic = 'force-dynamic';

/** The root is an entry point, not a dashboard. Send users to the real workflow. */
export default async function Home() {
  const session = await getStaffSession();
  redirect(session ? '/members' : '/login');
}
