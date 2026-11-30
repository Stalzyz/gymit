import { redirect } from 'next/navigation';
import { serverApi } from '../../../lib/api';
import { getStaffSession } from '../../../lib/staff-session';
import OrganizationSettingsForm from './settings-form';

export const dynamic = 'force-dynamic';

export default async function OrganizationSettingsPage() {
  const session = await getStaffSession();
  const organization = session?.organizations[0];
  if (!organization) redirect('/login');
  const api = await serverApi();
  const details = await api.organizations.get(organization.organizationId);

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Workspace</p>
      <h2 className="mt-2 text-2xl font-semibold">Organization settings</h2>
      <p className="mt-2 text-sm text-slate-400">Update the gym identity shown to staff and members.</p>
      <OrganizationSettingsForm
        organization={{
          id: details.id,
          name: details.name,
          logoUrl: details.logoUrl ?? '',
          stateCode: details.stateCode ?? '',
          timezone: details.timezone ?? '',
          theme: (details.settings?.settingsJson as { theme?: Record<string, string> } | undefined)?.theme ?? {},
        }}
      />
    </section>
  );
}
