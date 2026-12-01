import Link from 'next/link';
import type { Invoice, Member } from '@gym-saas/types';
import { ErrorState } from '../../../../../components/state-views';
import { messageOf, serverApi } from '../../../../../lib/api';
import { getStaffSession } from '../../../../../lib/staff-session';
import PrintInvoiceButton from './print-button';

export const dynamic = 'force-dynamic';

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [api, session] = await Promise.all([serverApi(), getStaffSession()]);
  const organizationId = session?.organizations[0]?.organizationId;

  let invoice: Invoice | null = null;
  let member: Member | null = null;
  let error: string | null = null;

  let orgName = session?.organizations[0]?.organizationName ?? 'Gym';
  let logoUrl = '';
  let orgStateCode = '';
  let theme = { primaryColor: '#0f172a', accentColor: '#34d399', textColor: '#0f172a' };
  let billing: Record<string, string | number> = {};
  let payment: Record<string, string> = {};

  try {
    invoice = await api.invoices.get(id);
    if (invoice.memberId) {
      try {
        member = await api.members.get(invoice.memberId);
      } catch {
        // Member details are optional if member lookup is restricted.
      }
    }
    if (organizationId) {
      const org = await api.organizations.get(organizationId);
      orgName = org.name;
      logoUrl = org.logoUrl ?? '';
      orgStateCode = org.stateCode ?? '';
      const settings = (org.settings?.settingsJson ?? {}) as {
        theme?: Record<string, string>;
        billing?: Record<string, string | number>;
        payment?: Record<string, string>;
      };
      theme = {
        primaryColor: settings.theme?.primaryColor || '#0f172a',
        accentColor: settings.theme?.accentColor || '#34d399',
        textColor: settings.theme?.textColor || '#0f172a',
      };
      billing = settings.billing ?? {};
      payment = settings.payment ?? {};
    }
  } catch (cause) {
    error = messageOf(cause);
  }

  if (error || !invoice) {
    return (
      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <Link href="/payments" className="text-sm text-accent hover:underline">
          &larr; Back to payments
        </Link>
        <div className="mt-4">
          <ErrorState message={error ?? 'Invoice not found.'} />
        </div>
      </section>
    );
  }

  const legalName = String(billing.legalName || orgName);
  const gstin = String(billing.gstin || '');
  const pan = String(billing.pan || '');
  const billingAddress = String(billing.billingAddress || '');
  const sacCode = String(billing.sacCode || '999723');
  const invoiceTerms = String(billing.invoiceTerms || '');

  const taxBreakup = invoice.taxBreakup;
  const hasBank = Boolean(payment.bankName || payment.accountNumber || payment.ifscCode);
  const hasUpi = Boolean(payment.upiId || payment.paymentQrUrl);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/payments" className="text-sm text-accent hover:underline">
          &larr; Back to payments &amp; invoices
        </Link>
        <PrintInvoiceButton />
      </div>

      <article
        className="mx-auto max-w-3xl overflow-hidden rounded-2xl bg-white text-slate-900 shadow-xl print:max-w-none print:rounded-none print:shadow-none"
        style={{ borderTop: `8px solid ${theme.accentColor}` }}
      >
        {/* Branded Header */}
        <header
          className="flex flex-wrap items-start justify-between gap-6 px-8 py-6 text-white"
          style={{ backgroundColor: theme.primaryColor }}
        >
          <div className="flex items-center gap-4">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={legalName}
                className="h-14 w-14 rounded-xl bg-white p-1.5 object-contain"
              />
            ) : null}
            <div>
              <h2 className="text-xl font-bold tracking-tight">{legalName}</h2>
              {billingAddress ? (
                <p className="mt-1 max-w-sm text-xs text-white/80 whitespace-pre-line">
                  {billingAddress}
                </p>
              ) : null}
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/80">
                {gstin ? <span>GSTIN: <strong className="text-white">{gstin}</strong></span> : null}
                {pan ? <span>PAN: {pan}</span> : null}
                {orgStateCode ? <span>State: {orgStateCode}</span> : null}
              </div>
            </div>
          </div>

          <div className="text-right">
            <span
              className="inline-block rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wider"
              style={{ backgroundColor: theme.accentColor, color: theme.primaryColor }}
            >
              Tax Invoice
            </span>
            <p className="mt-2 font-mono text-sm font-semibold">
              {invoice.invoiceNumber ?? invoice.id.slice(0, 8)}
            </p>
            <p className="mt-0.5 text-xs text-white/75">Status: {invoice.status}</p>
            {invoice.issuedAt ? (
              <p className="mt-0.5 text-xs text-white/75">
                Issued: {new Date(invoice.issuedAt).toLocaleDateString()}
              </p>
            ) : null}
          </div>
        </header>

        {/* Customer & Invoice Metadata */}
        <div className="grid gap-6 border-b border-slate-200 px-8 py-5 sm:grid-cols-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Billed To
            </p>
            <p className="mt-1 text-base font-semibold text-slate-900">
              {member?.name ?? invoice.customerName}
            </p>
            {member?.memberCode ? (
              <p className="text-xs font-mono text-slate-600">Member Code: {member.memberCode}</p>
            ) : null}
            {member?.phone ? <p className="text-xs text-slate-600">Phone: {member.phone}</p> : null}
            {member?.email ? <p className="text-xs text-slate-600">Email: {member.email}</p> : null}
            {invoice.customerStateCode ? (
              <p className="text-xs text-slate-600">Place of supply: {invoice.customerStateCode}</p>
            ) : null}
          </div>

          <div className="sm:text-right text-xs text-slate-600 space-y-1">
            <p>
              <span className="text-slate-400">Fiscal Year:</span>{' '}
              <strong className="text-slate-800">{invoice.fiscalYear}</strong>
            </p>
            <p>
              <span className="text-slate-400">SAC Code:</span>{' '}
              <strong className="text-slate-800">{sacCode}</strong>
            </p>
            {invoice.dueAt ? (
              <p>
                <span className="text-slate-400">Due Date:</span>{' '}
                <strong className="text-slate-800">
                  {new Date(invoice.dueAt).toLocaleDateString()}
                </strong>
              </p>
            ) : null}
          </div>
        </div>

        {/* Line Items */}
        <div className="px-8 py-5">
          <table className="w-full text-left text-sm">
            <thead>
              <tr
                className="border-b-2 text-xs uppercase tracking-wider text-slate-600"
                style={{ borderColor: theme.accentColor }}
              >
                <th className="py-2">Description</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Tax</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(invoice.items ?? []).length > 0 ? (
                invoice.items!.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 font-medium text-slate-800">{item.description}</td>
                    <td className="py-3 text-right text-slate-600">{item.quantity}</td>
                    <td className="py-3 text-right text-slate-600">
                      {invoice.currency} {item.unitPrice}
                    </td>
                    <td className="py-3 text-right text-slate-600">
                      {invoice.currency} {item.taxAmount}
                    </td>
                    <td className="py-3 text-right font-semibold text-slate-900">
                      {invoice.currency} {item.amount}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="py-3 font-medium text-slate-800">Gym Membership / Services</td>
                  <td className="py-3 text-right text-slate-600">1</td>
                  <td className="py-3 text-right text-slate-600">
                    {invoice.currency} {invoice.subtotal}
                  </td>
                  <td className="py-3 text-right text-slate-600">
                    {invoice.currency} {invoice.tax}
                  </td>
                  <td className="py-3 text-right font-semibold text-slate-900">
                    {invoice.currency} {invoice.total}
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {/* Totals & GST Breakup */}
          <div className="mt-6 flex justify-end">
            <dl className="w-full max-w-xs space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{invoice.currency} {invoice.subtotal}</dd>
              </div>
              {taxBreakup?.lines?.length ? (
                taxBreakup.lines.map((line, index) => (
                  <div key={`${line.label}-${index}`} className="flex justify-between text-slate-600">
                    <dt>{line.label} ({line.rate}%)</dt>
                    <dd>{invoice.currency} {line.amount}</dd>
                  </div>
                ))
              ) : (
                <div className="flex justify-between text-slate-600">
                  <dt>Tax (GST)</dt>
                  <dd>{invoice.currency} {invoice.tax}</dd>
                </div>
              )}
              <div
                className="flex justify-between border-t pt-2 text-base font-bold"
                style={{ borderColor: theme.accentColor, color: theme.primaryColor }}
              >
                <dt>Total</dt>
                <dd>{invoice.currency} {invoice.total}</dd>
              </div>
              <div className="flex justify-between text-xs font-medium text-slate-600">
                <dt>Balance Due</dt>
                <dd>{invoice.currency} {invoice.amountDue}</dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Bank & UPI QR Footer */}
        {(hasBank || hasUpi || invoiceTerms) ? (
          <footer className="grid gap-6 border-t border-slate-200 bg-slate-50 px-8 py-5 sm:grid-cols-[1fr_auto]">
            <div className="space-y-3 text-xs text-slate-600">
              {hasBank ? (
                <div>
                  <p className="font-semibold uppercase tracking-wider text-slate-700">
                    Bank Transfer Details
                  </p>
                  <p className="mt-1">
                    {payment.bankName ? `${payment.bankName} · ` : ''}
                    {payment.accountHolder ? `A/C: ${payment.accountHolder} · ` : ''}
                    {payment.accountNumber ? `No: ${payment.accountNumber} · ` : ''}
                    {payment.ifscCode ? `IFSC: ${payment.ifscCode}` : ''}
                  </p>
                </div>
              ) : null}
              {payment.upiId ? (
                <p>
                  <span className="font-semibold text-slate-700">UPI ID:</span> {payment.upiId}
                </p>
              ) : null}
              {invoiceTerms ? (
                <div>
                  <p className="font-semibold uppercase tracking-wider text-slate-700">Terms</p>
                  <p className="mt-0.5 whitespace-pre-line">{invoiceTerms}</p>
                </div>
              ) : null}
            </div>

            {payment.paymentQrUrl ? (
              <div className="flex flex-col items-center">
                <img
                  src={payment.paymentQrUrl}
                  alt="UPI Payment QR"
                  className="h-24 w-24 rounded-lg border border-slate-200 bg-white p-1 object-contain"
                />
                <span className="mt-1 text-[10px] font-medium text-slate-500">Scan to Pay</span>
              </div>
            ) : null}
          </footer>
        ) : null}
      </article>
    </div>
  );
}
