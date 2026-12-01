'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { EmailAccount } from '@gym-saas/types';
import { useState, type ChangeEvent, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

const defaultTheme = {
  primaryColor: '#0f172a',
  secondaryColor: '#111827',
  accentColor: '#34d399',
  backgroundColor: '#080b18',
  surfaceColor: '#151b2d',
  textColor: '#f8fafc',
};

type BillingSettings = {
  legalName: string;
  gstin: string;
  pan: string;
  billingAddress: string;
  sacCode: string;
  defaultTaxRate: number;
  invoicePrefix: string;
  invoiceTerms: string;
};

type PaymentSettings = {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  paymentQrUrl: string;
};

export default function OrganizationSettingsForm({
  organization,
}: {
  organization: {
    id: string;
    name: string;
    logoUrl: string;
    stateCode: string;
    timezone: string;
    theme: Record<string, string>;
    billing: BillingSettings;
  payment: PaymentSettings;
  emailAccounts: EmailAccount[];
  };
}) {
  const [form, setForm] = useState({
    id: organization.id,
    name: organization.name,
    logoUrl: organization.logoUrl,
    stateCode: organization.stateCode,
    timezone: organization.timezone,
  });
  const [theme, setTheme] = useState({ ...defaultTheme, ...organization.theme });
  const [billing, setBilling] = useState<BillingSettings>(organization.billing);
  const [payment, setPayment] = useState<PaymentSettings>(organization.payment);
  const [emailAccounts, setEmailAccounts] = useState(organization.emailAccounts);
  const [smtp, setSmtp] = useState({
    senderEmail: organization.emailAccounts[0]?.senderEmail ?? '',
    host: '',
    port: '587',
    username: '',
    password: '',
    secure: 'false',
  });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  function handleImageUpload(
    event: ChangeEvent<HTMLInputElement>,
    onLoad: (dataUrl: string) => void,
    label: string,
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 350 * 1024) {
      setMessage(`${label} must be under 350 KB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoad(reader.result);
        setMessage('');
      }
    };
    reader.readAsDataURL(file);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.organizations.update(form.id, {
        name: form.name,
        ...(form.logoUrl ? { logoUrl: form.logoUrl } : {}),
        ...(form.stateCode ? { stateCode: form.stateCode } : {}),
        ...(form.timezone ? { timezone: form.timezone } : {}),
        ...theme,
        legalName: billing.legalName,
        gstin: billing.gstin.toUpperCase(),
        pan: billing.pan.toUpperCase(),
        billingAddress: billing.billingAddress,
        sacCode: billing.sacCode,
        defaultTaxRate: Number.isFinite(billing.defaultTaxRate) ? billing.defaultTaxRate : 18,
        invoicePrefix: billing.invoicePrefix,
        invoiceTerms: billing.invoiceTerms,
        bankName: payment.bankName,
        accountHolder: payment.accountHolder,
        accountNumber: payment.accountNumber,
        ifscCode: payment.ifscCode.toUpperCase(),
        upiId: payment.upiId,
        ...(payment.paymentQrUrl ? { paymentQrUrl: payment.paymentQrUrl } : {}),
      });
      setMessage('Organization branding, GST, and payment settings saved.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to save organization settings.');
    } finally {
      setBusy(false);
    }
  }

  async function connectSmtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const account = await api.integrations.email.connect({
        senderEmail: smtp.senderEmail,
        provider: 'SMTP',
        secret: {
          host: smtp.host,
          port: smtp.port,
          user: smtp.username,
          password: smtp.password,
          secure: smtp.secure,
        },
      });
      setEmailAccounts((current) => [...current.filter((item) => item.id !== account.id), account]);
      setSmtp((current) => ({ ...current, password: '' }));
      setMessage('SMTP account connected. Use Test connection before sending member emails.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to connect SMTP.');
    } finally {
      setBusy(false);
    }
  }

  async function testSmtp(id: string) {
    setBusy(true);
    try {
      await api.integrations.email.test(id);
      setMessage('SMTP connection test passed.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'SMTP test failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-7 max-w-3xl space-y-6">
      {/* Gym Identity & Local Logo Upload */}
      <div className="space-y-4">
        <h3 className="text-lg font-medium">Gym Identity &amp; Logo</h3>
        <label className="block text-sm text-slate-300">
          Organization name
          <input
            className={input}
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <div className="space-y-2">
            <label className="block text-sm text-slate-300">
              Upload logo from device (PNG, JPG, WebP, SVG &le; 350 KB)
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="mt-1.5 block w-full text-xs text-slate-300 file:mr-3 file:rounded-full file:border-0 file:bg-accent file:px-4 file:py-2 file:text-xs file:font-semibold file:text-surface hover:file:opacity-90"
                onChange={(e) =>
                  handleImageUpload(e, (url) => setForm((prev) => ({ ...prev, logoUrl: url })), 'Logo')
                }
              />
            </label>
            <label className="block text-xs text-slate-400">
              Or paste Logo URL
              <input
                className={input}
                placeholder="https://cdn.example.com/logo.png"
                value={form.logoUrl.startsWith('data:') ? '' : form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
              />
            </label>
          </div>
          {form.logoUrl ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-surface p-3">
              <img src={form.logoUrl} alt="Gym logo preview" className="h-16 w-16 rounded-lg object-contain" />
              <button
                type="button"
                className="text-xs text-rose-300 hover:underline"
                onClick={() => setForm({ ...form, logoUrl: '' })}
              >
                Remove
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">
            State code (for GST)
            <input
              className={input}
              placeholder="IN29"
              value={form.stateCode}
              onChange={(e) => setForm({ ...form, stateCode: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            Timezone
            <input
              className={input}
              placeholder="Asia/Kolkata"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            />
          </label>
        </div>
      </div>

      {/* GST & Invoice Information */}
      <div className="space-y-4 border-t border-white/10 pt-5">
        <h3 className="text-lg font-medium">GST &amp; Invoice Details</h3>
        <p className="text-sm text-slate-400">
          Automatically fetched onto member tax invoices.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">
            Legal business name
            <input
              className={input}
              placeholder="Gymit Fitness Pvt Ltd"
              value={billing.legalName}
              onChange={(e) => setBilling({ ...billing, legalName: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            GSTIN
            <input
              className={input}
              placeholder="29ABCDE1234F1Z5"
              maxLength={15}
              value={billing.gstin}
              onChange={(e) => setBilling({ ...billing, gstin: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            PAN
            <input
              className={input}
              placeholder="ABCDE1234F"
              maxLength={10}
              value={billing.pan}
              onChange={(e) => setBilling({ ...billing, pan: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            SAC code
            <input
              className={input}
              placeholder="999723"
              value={billing.sacCode}
              onChange={(e) => setBilling({ ...billing, sacCode: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            Default GST rate (%)
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              className={input}
              value={billing.defaultTaxRate}
              onChange={(e) =>
                setBilling({ ...billing, defaultTaxRate: Number.parseFloat(e.target.value) || 0 })
              }
            />
          </label>
          <label className="block text-sm text-slate-300">
            Invoice prefix
            <input
              className={input}
              placeholder="GYM/26-27/"
              value={billing.invoicePrefix}
              onChange={(e) => setBilling({ ...billing, invoicePrefix: e.target.value })}
            />
          </label>
        </div>
        <label className="block text-sm text-slate-300">
          Registered billing address
          <textarea
            rows={2}
            className={input}
            placeholder="123 MG Road, Bengaluru, Karnataka 560001"
            value={billing.billingAddress}
            onChange={(e) => setBilling({ ...billing, billingAddress: e.target.value })}
          />
        </label>
        <label className="block text-sm text-slate-300">
          Invoice terms &amp; footer note
          <textarea
            rows={2}
            className={input}
            placeholder="Membership fees are non-refundable. Thank you for training with us."
            value={billing.invoiceTerms}
            onChange={(e) => setBilling({ ...billing, invoiceTerms: e.target.value })}
          />
        </label>
      </div>

      {/* Bank & UPI QR Payment Details */}
      <div className="space-y-4 border-t border-white/10 pt-5">
        <h3 className="text-lg font-medium">Bank &amp; UPI QR Payment Details</h3>
        <p className="text-sm text-slate-400">
          Shown on invoices so members can pay via bank transfer or scan your UPI QR.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">
            Bank name
            <input
              className={input}
              placeholder="HDFC Bank"
              value={payment.bankName}
              onChange={(e) => setPayment({ ...payment, bankName: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            Account holder name
            <input
              className={input}
              placeholder="Gymit Fitness Pvt Ltd"
              value={payment.accountHolder}
              onChange={(e) => setPayment({ ...payment, accountHolder: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            Account number
            <input
              className={input}
              placeholder="50200012345678"
              value={payment.accountNumber}
              onChange={(e) => setPayment({ ...payment, accountNumber: e.target.value })}
            />
          </label>
          <label className="block text-sm text-slate-300">
            IFSC code
            <input
              className={input}
              placeholder="HDFC0001234"
              value={payment.ifscCode}
              onChange={(e) => setPayment({ ...payment, ifscCode: e.target.value.toUpperCase() })}
            />
          </label>
          <label className="block text-sm text-slate-300 sm:col-span-2">
            UPI ID
            <input
              className={input}
              placeholder="gymit@hdfcbank"
              value={payment.upiId}
              onChange={(e) => setPayment({ ...payment, upiId: e.target.value })}
            />
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="block text-sm text-slate-300">
            Upload Payment / UPI QR from device (&le; 350 KB)
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="mt-1.5 block w-full text-xs text-slate-300 file:mr-3 file:rounded-full file:border-0 file:bg-accent file:px-4 file:py-2 file:text-xs file:font-semibold file:text-surface hover:file:opacity-90"
              onChange={(e) =>
                handleImageUpload(
                  e,
                  (url) => setPayment((prev) => ({ ...prev, paymentQrUrl: url })),
                  'Payment QR',
                )
              }
            />
          </label>
          {payment.paymentQrUrl ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-white/10 bg-surface p-3">
              <img src={payment.paymentQrUrl} alt="Payment QR preview" className="h-20 w-20 rounded-lg object-contain bg-white p-1" />
              <button
                type="button"
                className="text-xs text-rose-300 hover:underline"
                onClick={() => setPayment({ ...payment, paymentQrUrl: '' })}
              >
                Remove
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="space-y-4 border-t border-white/10 pt-5">
        <h3 className="text-lg font-medium">SMTP Email Delivery</h3>
        <p className="text-sm text-slate-400">
          SMTP credentials are encrypted by the API and are never returned to this page.
        </p>
        {emailAccounts.map((account) => (
          <div key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-surface p-3 text-sm">
            <span>{account.senderEmail} · {account.provider} · {account.status}</span>
            <div className="flex gap-2">
              <button type="button" className="button-ghost text-xs" disabled={busy} onClick={() => void testSmtp(account.id)}>
                Test connection
              </button>
              <button
                type="button"
                className="text-xs text-rose-300"
                disabled={busy}
                onClick={() => void api.integrations.email.disconnect(account.id).then((next) => {
                  setEmailAccounts((current) => current.map((item) => item.id === next.id ? next : item));
                  setMessage('SMTP account disconnected.');
                }).catch((cause) => setMessage(cause instanceof Error ? cause.message : 'Unable to disconnect SMTP.'))}
              >
                Disconnect
              </button>
            </div>
          </div>
        ))}
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={connectSmtp}>
          {([
            ['senderEmail', 'Sender email', 'email'],
            ['host', 'SMTP host', 'text'],
            ['port', 'Port', 'number'],
            ['username', 'Username', 'text'],
            ['password', 'Password', 'password'],
          ] as const).map(([key, label, type]) => (
            <label key={key} className="block text-sm text-slate-300">
              {label}
              <input
                required
                type={type}
                className={input}
                value={smtp[key]}
                onChange={(event) => setSmtp({ ...smtp, [key]: event.target.value })}
              />
            </label>
          ))}
          <label className="block text-sm text-slate-300">
            TLS mode
            <select className={input} value={smtp.secure} onChange={(event) => setSmtp({ ...smtp, secure: event.target.value })}>
              <option value="false">STARTTLS / upgrade</option>
              <option value="true">Implicit TLS</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="button-ghost" disabled={busy}>Connect SMTP</button>
          </div>
        </form>
      </div>

      {/* Color Theme & Invoice Brand Preview */}
      <div className="border-t border-white/10 pt-5">
        <h3 className="text-lg font-medium">Color theme</h3>
        <p className="mt-1 text-sm text-slate-400">
          These colors define the workspace identity and are applied to your branded GST invoices.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(theme).map(([key, value]) => (
            <label key={key} className="text-sm capitalize text-slate-300">
              {key.replace('Color', ' color')}
              <span className="mt-1 flex gap-2">
                <input
                  type="color"
                  className="h-10 w-12 rounded border border-white/10 bg-surface"
                  value={value}
                  onChange={(e) => setTheme({ ...theme, [key]: e.target.value })}
                />
                <input
                  className={input}
                  pattern="^#[0-9A-Fa-f]{6}$"
                  required
                  value={value}
                  onChange={(e) => setTheme({ ...theme, [key]: e.target.value })}
                />
              </span>
            </label>
          ))}
        </div>
        <div
          className="mt-4 rounded-xl p-4"
          style={{
            backgroundColor: theme.backgroundColor,
            color: theme.textColor,
            border: `2px solid ${theme.accentColor}`,
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {form.logoUrl ? (
                <img src={form.logoUrl} alt="" className="h-10 w-10 rounded object-contain bg-white/10 p-1" />
              ) : null}
              <div>
                <p style={{ color: theme.accentColor }} className="font-semibold">
                  {billing.legalName || form.name || 'Your Gym'}
                </p>
                <p className="text-xs opacity-75">
                  {billing.gstin ? `GSTIN: ${billing.gstin}` : 'Live workspace & invoice header preview'}
                </p>
              </div>
            </div>
            <span
              className="rounded-full px-3 py-1 text-xs font-semibold"
              style={{ backgroundColor: theme.accentColor, color: theme.backgroundColor }}
            >
              TAX INVOICE
            </span>
          </div>
        </div>
      </div>

      {message ? <p role="status" className="text-sm text-emerald-300">{message}</p> : null}
      <button
        className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
        disabled={busy}
      >
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </form>
  );
}
