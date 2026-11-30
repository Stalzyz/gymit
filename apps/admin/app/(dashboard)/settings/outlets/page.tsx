import type { Outlet } from '@gym-saas/types';
import { serverApi, messageOf } from '../../../../lib/api';
import OutletManager from './outlet-manager';

export const dynamic = 'force-dynamic';

export default async function OutletsSettingsPage() {
  const api = await serverApi();
  let outlets: Outlet[] = [];
  let error: string | null = null;
  try {
    outlets = await api.outlets.list();
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Workspace</p>
      <h2 className="mt-2 text-2xl font-semibold">Outlets</h2>
      <p className="mt-2 text-sm text-slate-400">Manage locations, contact details and outlet status.</p>
      <OutletManager initialOutlets={outlets} initialError={error} />
    </section>
  );
}
