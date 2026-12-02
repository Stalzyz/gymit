'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/platform' });
const input =
  'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

function Feedback({ message }: { message: string }) {
  return message ? <p role="status" className="mt-3 text-sm text-emerald-300">{message}</p> : null;
}

export function OrganizationCreateForm() {
  const [form, setForm] = useState({ name: '', ownerName: '', ownerEmail: '', ownerPassword: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [createdOwner, setCreatedOwner] = useState<{ organizationId: string; ownerName: string; ownerEmail: string } | null>(null);
  const [ownerEdit, setOwnerEdit] = useState({ ownerName: '', ownerEmail: '' });
  const [ownerMessage, setOwnerMessage] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const created = await api.platform.createOrganization(form);
      const createdOrganization = { organizationId: created.id, ownerName: form.ownerName.trim(), ownerEmail: form.ownerEmail.trim() };
      setForm({ name: '', ownerName: '', ownerEmail: '', ownerPassword: '' });
      setCreatedOwner(createdOrganization);
      setOwnerEdit({ ownerName: createdOrganization.ownerName, ownerEmail: createdOrganization.ownerEmail });
      setOwnerMessage('');
      setMessage('Organization and Gym Owner account created successfully.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create organization.');
    } finally { setBusy(false); }
  }

  async function saveOwner(event: FormEvent) {
    event.preventDefault();
    if (!createdOwner) return;
    setOwnerBusy(true); setOwnerMessage('');
    try {
      const updated = await api.platform.updateOrganizationOwner(createdOwner.organizationId, ownerEdit);
      setCreatedOwner({ organizationId: updated.organizationId, ownerName: updated.ownerName, ownerEmail: updated.ownerEmail });
      setOwnerEdit({ ownerName: updated.ownerName, ownerEmail: updated.ownerEmail });
      setOwnerMessage('Gym Owner profile saved.');
    } catch (cause) {
      setOwnerMessage(cause instanceof Error ? cause.message : 'Unable to update Gym Owner profile.');
    } finally { setOwnerBusy(false); }
  }
  return (
    <>
    <form onSubmit={submit} className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
      <h3 className="font-medium">Add organization</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-300">Organization name
          <input className={input} required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="text-sm text-slate-300">Owner name
          <input className={input} required minLength={2} value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
        </label>
        <label className="text-sm text-slate-300">Owner email
          <input className={input} required type="email" autoComplete="username" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
        </label>
        <label className="text-sm text-slate-300">Owner password
          <input className={input} required minLength={12} type="password" value={form.ownerPassword} onChange={(e) => setForm({ ...form, ownerPassword: e.target.value })} autoComplete="new-password" />
        </label>
      </div>
      <button disabled={busy} className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60">
        {busy ? 'Creating…' : 'Create organization'}
      </button>
      <Feedback message={message} />
    </form>
    {createdOwner ? (
      <form onSubmit={saveOwner} className="mt-4 rounded-xl border border-white/10 bg-surface/40 p-4">
        <h4 className="font-medium">Edit Gym Owner profile</h4>
        <p className="mt-1 text-xs text-slate-400">
          Update the owner’s name and email. Password changes continue through the secure recovery flow.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">Owner name
            <input className={input} required minLength={2} value={ownerEdit.ownerName} onChange={(e) => setOwnerEdit({ ...ownerEdit, ownerName: e.target.value })} />
          </label>
          <label className="text-sm text-slate-300">Owner email
            <input className={input} required type="email" value={ownerEdit.ownerEmail} onChange={(e) => setOwnerEdit({ ...ownerEdit, ownerEmail: e.target.value })} />
          </label>
        </div>
        <button disabled={ownerBusy} className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60">
          {ownerBusy ? 'Saving…' : 'Save owner profile'}
        </button>
        <Feedback message={ownerMessage} />
      </form>
    ) : null}
    </>
  );
}

export function PlanCreateForm() {
  const [form, setForm] = useState({ name: '', priceMonthly: '', description: '', trialDays: '14' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await api.platform.billing.createPlan({
        name: form.name,
        description: form.description || undefined,
        priceMonthly: Number(form.priceMonthly),
        trialDays: Number(form.trialDays),
        featuresJson: [],
        limitsJson: {},
        isActive: true,
      });
      setForm({ name: '', priceMonthly: '', description: '', trialDays: '14' });
      setMessage('Billing plan created. Refresh the page to view it.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create billing plan.');
    } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
      <h3 className="font-medium">Add billing plan</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm text-slate-300">Name<input className={input} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Monthly price<input className={input} required min="0" step="0.01" type="number" value={form.priceMonthly} onChange={(e) => setForm({ ...form, priceMonthly: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Trial days<input className={input} min="0" max="365" type="number" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} /></label>
      </div>
      <label className="mt-3 block text-sm text-slate-300">Description<textarea className={input} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      <button disabled={busy} className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60">{busy ? 'Creating…' : 'Create plan'}</button>
      <Feedback message={message} />
    </form>
  );
}

export function CouponCreateForm() {
  const [form, setForm] = useState({ code: '', description: '', percentOff: '', maxRedemptions: '', expiresAt: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await api.platform.billing.createCoupon({
        code: form.code.toUpperCase(),
        description: form.description || undefined,
        percentOff: form.percentOff ? Number(form.percentOff) : undefined,
        maxRedemptions: form.maxRedemptions ? Number(form.maxRedemptions) : undefined,
        expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59.000Z`).toISOString() : undefined,
      });
      setForm({ code: '', description: '', percentOff: '', maxRedemptions: '', expiresAt: '' });
      setMessage('Coupon created. Refresh the page to view it.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create coupon.');
    } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
      <h3 className="font-medium">Add coupon</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-300">Code<input className={input} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
        <label className="text-sm text-slate-300">Percent off<input className={input} min="1" max="100" type="number" value={form.percentOff} onChange={(e) => setForm({ ...form, percentOff: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Max redemptions<input className={input} min="1" type="number" value={form.maxRedemptions} onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Expires<input className={input} type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></label>
      </div>
      <label className="mt-3 block text-sm text-slate-300">Description<input className={input} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      <button disabled={busy} className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60">{busy ? 'Creating…' : 'Create coupon'}</button>
      <Feedback message={message} />
    </form>
  );
}

export function SubscriptionCreateForm({
  organizations,
  plans,
}: {
  organizations: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string }>;
}) {
  const [form, setForm] = useState({ organizationId: organizations[0]?.id ?? '', planId: plans[0]?.id ?? '', trialDays: '14' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await api.platform.billing.createSubscription({
        organizationId: form.organizationId,
        planId: form.planId,
        trialDays: Number(form.trialDays),
      });
      setMessage('Subscription created. Refresh the page to view it.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create subscription.');
    } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
      <h3 className="font-medium">Assign a plan</h3>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm text-slate-300">Organization
          <select className={input} required value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
            <option value="">Select organization</option>
            {organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-300">Plan
          <select className={input} required value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })}>
            <option value="">Select plan</option>
            {plans.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-300">Trial days<input className={input} min="0" max="365" type="number" value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} /></label>
      </div>
      <button disabled={busy || !organizations.length || !plans.length} className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60">{busy ? 'Assigning…' : 'Assign plan'}</button>
      {!organizations.length || !plans.length ? <p className="mt-3 text-sm text-amber-200">Create an organization and billing plan first.</p> : null}
      <Feedback message={message} />
    </form>
  );
}
