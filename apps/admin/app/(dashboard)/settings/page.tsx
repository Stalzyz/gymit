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
  const emailAccounts = await api.integrations.email.list();

  const settingsJson = (details.settings?.settingsJson ?? {}) as {
    theme?: Record<string, string>;
    billing?: Record<string, string | number>;
    payment?: Record<string, string>;
    invoicePrefix?: string;
  };

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Workspace</p>
      <h2 className="mt-2 text-2xl font-semibold">Organization settings</h2>
      <p className="mt-2 text-sm text-slate-400">
        Update your gym identity, local logo, GST billing details, bank &amp; UPI QR, and theme colors.
      </p>
      <OrganizationSettingsForm
        organization={{
          id: details.id,
          name: details.name,
          logoUrl: details.logoUrl ?? '',
          stateCode: details.stateCode ?? '',
          timezone: details.timezone ?? '',
          theme: settingsJson.theme ?? {},
          billing: {
            legalName: String(settingsJson.billing?.legalName ?? ''),
            gstin: String(settingsJson.billing?.gstin ?? ''),
            pan: String(settingsJson.billing?.pan ?? ''),
            billingAddress: String(settingsJson.billing?.billingAddress ?? ''),
            sacCode: String(settingsJson.billing?.sacCode ?? '999723'),
            defaultTaxRate: Number(settingsJson.billing?.defaultTaxRate ?? 18),
            invoicePrefix: String(settingsJson.invoicePrefix ?? settingsJson.billing?.invoicePrefix ?? 'INV-'),
            invoiceTerms: String(settingsJson.billing?.invoiceTerms ?? ''),
          },
          payment: {
            bankName: String(settingsJson.payment?.bankName ?? ''),
            accountHolder: String(settingsJson.payment?.accountHolder ?? ''),
            accountNumber: String(settingsJson.payment?.accountNumber ?? ''),
            ifscCode: String(settingsJson.payment?.ifscCode ?? ''),
            upiId: String(settingsJson.payment?.upiId ?? ''),
            paymentQrUrl: String(settingsJson.payment?.paymentQrUrl ?? ''),
          },
          emailAccounts,
        }}
      />
    </section>
  );
}
