import { ApiError, type BillingMoney } from '@gym-saas/api-client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PlatformSignOutButton } from '../../components/session-actions';
import { messageOf } from '../../lib/api';
import { platformApi } from '../../lib/platform-api';
import OrganizationTable from './organization-table';
import OrganizationSettingsForm from './organization-settings-form';
import { CouponCreateForm, OrganizationCreateForm, PlanCreateForm, SubscriptionCreateForm } from './platform-create-forms';

export const dynamic = 'force-dynamic';

type Loaded<T> = { data: T | null; error: string | null };

async function load<T>(read: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await read(), error: null };
  } catch (cause) {
    return {
      data: null,
      error: cause instanceof ApiError ? `${cause.code}: ${cause.message}` : messageOf(cause),
    };
  }
}

const formatMoney = (value: BillingMoney): string => {
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric)
    ? `₹${numeric.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
    : String(value);
};

const formatDate = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
};

const joinOrDash = (values: string[]): string => (values.length > 0 ? values.join(', ') : '—');

const tableClass = 'mt-5 w-full border-collapse text-left text-sm';
const thClass = 'border-b border-white/10 pb-2 pr-4 font-medium text-slate-400';
const tdClass = 'border-b border-white/5 py-2 pr-4 align-top';

function SectionShell({
  id,
  visible = true,
  title,
  subtitle,
  error,
  empty,
  emptyLabel = 'No records returned by the API.',
  children,
}: {
  id?: string;
  visible?: boolean;
  title: string;
  subtitle?: string;
  error: string | null;
  empty?: boolean;
  emptyLabel?: string;
  children: ReactNode;
}) {
  if (!visible) return null;
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border border-white/10 bg-panel p-6">
      <h2 className="text-xl font-medium">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-slate-400">{subtitle}</p> : null}
      {error ? (
        <p className="mt-4 text-sm text-rose-400" role="alert">
          {error}
        </p>
      ) : empty ? (
        <p className="mt-4 text-sm text-slate-400">{emptyLabel}</p>
      ) : (
        children
      )}
    </section>
  );
}

const platformSections = [
  { section: 'organizations', label: 'Organizations' },
  { section: 'billing-plans', label: 'Billing plans' },
  { section: 'coupons', label: 'Coupons' },
  { section: 'subscriptions', label: 'Subscriptions' },
  { section: 'invoices', label: 'Invoices' },
  { section: 'revenue', label: 'Revenue' },
  { section: 'audit-logs', label: 'Audit logs' },
  { section: 'home', label: 'Home' },
];

function PlatformSidebar({ selected }: { selected: string }) {
  return (
    <aside
      aria-label="Platform navigation"
      className="rounded-2xl border border-white/10 bg-panel p-4 min-[480px]:sticky min-[480px]:top-4 min-[480px]:h-[calc(100vh-2rem)] min-[480px]:overflow-y-auto sm:p-5"
    >
      <div className="mb-8">
        <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
        <p className="mt-1 text-xs text-slate-500">Platform console</p>
      </div>
      <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
        Manage
      </p>
      <nav className="mt-3 space-y-1">
        <Link
          href="/super-admin?section=overview"
          className={`flex min-h-11 items-center rounded-xl px-3 text-sm transition hover:bg-white/5 hover:text-accent ${selected === 'overview' ? 'bg-accent/10 text-accent' : 'text-slate-300'}`}
        >
          Overview
        </Link>
        {platformSections.map((item) => (
          <Link
            key={item.section}
            href={`/super-admin?section=${item.section}`}
            className={`flex min-h-11 items-center rounded-xl px-3 text-sm transition hover:bg-white/5 hover:text-accent ${selected === item.section ? 'bg-accent/10 text-accent' : 'text-slate-300'}`}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="mt-8 border-t border-white/10 pt-5">
        <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          Account
        </p>
        <div className="mt-3 space-y-2">
          <Link href="/" className="block rounded-xl px-3 py-2 text-sm text-slate-300 hover:text-accent">
            Staff operations
          </Link>
        </div>
      </div>
    </aside>
  );
}

export default async function SuperAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string | string[] }>;
}) {
  const params = await searchParams;
  const requestedSection = Array.isArray(params.section) ? params.section[0] : params.section;
  const validSections = new Set(['overview', 'home', ...platformSections.map((item) => item.section)]);
  const selected = requestedSection && validSections.has(requestedSection) ? requestedSection : 'overview';
  const api = await platformApi();
  const [organizations, plans, coupons, subscriptions, invoices, revenue, auditLogs] =
    await Promise.all([
      load(() => api.platform.organizations()),
      load(() => api.platform.billing.plans()),
      load(() => api.platform.billing.coupons()),
      load(() => api.platform.billing.subscriptions()),
      load(() => api.platform.billing.invoices()),
      load(() => api.platform.billing.revenue()),
      load(() => api.platform.auditLogs()),
    ]);

  const unavailable = [
    { label: 'Organizations', result: organizations },
    { label: 'Plans', result: plans },
    { label: 'Coupons', result: coupons },
    { label: 'Subscriptions', result: subscriptions },
    { label: 'Invoices', result: invoices },
    { label: 'Revenue', result: revenue },
    { label: 'Audit logs', result: auditLogs },
  ]
    .filter((entry) => entry.result.error !== null)
    .map((entry) => entry.label);

  const needsPlatformSignIn = [
    organizations,
    plans,
    coupons,
    subscriptions,
    invoices,
    revenue,
    auditLogs,
  ].every((result) => result.error?.startsWith('UNAUTHENTICATED:') === true);

  const header = (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS · Platform</p>
        <h1 className="mt-2 text-3xl font-semibold">Super Admin</h1>
        <p className="mt-2 text-sm text-slate-400">
          SaaS administration and billing, read from the platform API with the forwarded session.
        </p>
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href="/super-admin/login" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
          Sign in
        </Link>
        {!needsPlatformSignIn ? <PlatformSignOutButton /> : null}
      </div>
    </header>
  );

  if (needsPlatformSignIn) {
    return (
      <main className="mx-auto grid max-w-[1600px] gap-4 px-3 py-4 min-[480px]:grid-cols-[168px_minmax(0,1fr)] sm:gap-6 sm:px-6 sm:py-6 md:grid-cols-[220px_minmax(0,1fr)]">
        <PlatformSidebar selected={selected} />
        <div>
        {header}
        <section
          role="status"
          className="mt-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-6"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
            Platform sign-in required
          </p>
          <h2 className="mt-2 text-xl font-medium">Your session is not active</h2>
          <p className="mt-2 text-sm leading-6 text-amber-100/80">
            The API did not find an active platform session, so no billing or audit data is shown.
            Sign in from the dedicated platform page; staff accounts use the regular staff sign-in.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/super-admin/login" className="rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-surface hover:opacity-90">
              Platform sign-in
            </Link>
          </div>
        </section>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-[1600px] gap-4 px-3 py-4 min-[480px]:grid-cols-[168px_minmax(0,1fr)] sm:gap-6 sm:px-6 sm:py-6 md:grid-cols-[220px_minmax(0,1fr)]">
      <PlatformSidebar selected={selected} />
      <div>
        {header}

      {unavailable.length > 0 ? (
        <p role="alert" className="mt-6 rounded-xl border border-rose-400/40 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
          Some sections could not be loaded: {unavailable.join(', ')}. Other sections below are still
          current.
        </p>
      ) : null}

      {selected === 'home' ? (
        <section aria-label="Platform home" className="mt-6 space-y-4">
          <div className="rounded-2xl border border-accent/30 bg-accent/5 p-6">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
              Platform home
            </p>
            <h2 className="mt-2 text-2xl font-semibold">Manage every gym from one place</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
              Review tenants, subscription billing, coupons and audit activity. Every panel reads
              from the platform API using the signed-in platform session; no client-side demo
              data is shown.
            </p>
            <div className="mt-5 flex flex-wrap gap-3 text-sm">
              <Link href="/super-admin?section=organizations" className="rounded-full bg-accent px-4 py-2 font-medium text-surface hover:opacity-90">
                Open organizations
              </Link>
              <Link href="/super-admin?section=revenue" className="rounded-full border border-white/15 px-4 py-2 text-slate-200 hover:border-accent hover:text-accent">
                View revenue
              </Link>
              <Link href="/super-admin?section=audit-logs" className="rounded-full border border-white/15 px-4 py-2 text-slate-200 hover:border-accent hover:text-accent">
                Audit logs
              </Link>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Organizations', value: String(organizations.data?.length ?? '—') },
              { label: 'Billing plans', value: String(plans.data?.length ?? '—') },
              { label: 'Active subscriptions', value: String(subscriptions.data?.filter((item) => item.status === 'ACTIVE').length ?? '—') },
              { label: 'Monthly revenue', value: revenue.data ? formatMoney(revenue.data.mrr) : '—' },
            ].map((card) => (
              <article key={card.label} className="rounded-2xl border border-white/10 bg-panel p-4">
                <p className="text-xs uppercase tracking-wider text-slate-500">{card.label}</p>
                <p className="mt-2 text-2xl font-semibold text-accent">{card.value}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {selected === 'overview' ? <section aria-label="Platform at a glance" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Organizations', value: String(organizations.data?.length ?? '—') },
          {
            label: 'Active subscriptions',
            value: String(
              subscriptions.data?.filter((subscription) => subscription.status === 'ACTIVE').length ??
                '—',
            ),
          },
          { label: 'Monthly revenue', value: revenue.data ? formatMoney(revenue.data.mrr) : '—' },
          { label: 'Audit events', value: String(auditLogs.data?.length ?? '—') },
        ].map((card) => (
          <article key={card.label} className="rounded-2xl border border-white/10 bg-panel p-4">
            <p className="text-xs uppercase tracking-wider text-slate-500">{card.label}</p>
            <p className="mt-2 text-2xl font-semibold text-accent">{card.value}</p>
          </article>
        ))}
      </section> : null}

      <div className="mt-6 space-y-6">
        <SectionShell
          id="organizations"
          visible={selected === 'organizations'}
          title="Organizations"
          subtitle="Search tenants, check subscription status and spot accounts that need attention."
          error={organizations.error}
        >
          <OrganizationTable organizations={organizations.data ?? []} />
          <OrganizationCreateForm />
          {organizations.data?.[0] ? (
            <OrganizationSettingsForm
              organization={{ id: organizations.data[0].id, name: organizations.data[0].name }}
            />
          ) : null}
        </SectionShell>

        <SectionShell id="billing-plans" visible={selected === 'billing-plans'} title="Billing plans" error={plans.error}>
          <PlanCreateForm />
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Name</th>
                  <th className={thClass}>Interval</th>
                  <th className={thClass}>Monthly</th>
                  <th className={thClass}>Quarterly</th>
                  <th className={thClass}>Yearly</th>
                  <th className={thClass}>Trial / Grace</th>
                  <th className={thClass}>Features</th>
                  <th className={thClass}>Limits</th>
                  <th className={thClass}>Status</th>
                </tr>
              </thead>
              <tbody>
                {(plans.data ?? []).map((plan) => (
                  <tr key={plan.id}>
                    <td className={tdClass}>
                      {plan.name}
                      {plan.description ? (
                        <span className="block text-xs text-slate-400">{plan.description}</span>
                      ) : null}
                    </td>
                    <td className={tdClass}>{plan.billingInterval}</td>
                    <td className={tdClass}>{formatMoney(plan.priceMonthly)}</td>
                    <td className={tdClass}>{plan.priceQuarterly == null ? '—' : formatMoney(plan.priceQuarterly)}</td>
                    <td className={tdClass}>{plan.priceYearly == null ? '—' : formatMoney(plan.priceYearly)}</td>
                    <td className={tdClass}>
                      {plan.trialDays} / {plan.graceDays} days
                    </td>
                    <td className={tdClass}>{joinOrDash(plan.featuresJson)}</td>
                    <td className={tdClass}>
                      {joinOrDash(Object.entries(plan.limitsJson).map(([key, value]) => `${key}: ${value}`))}
                    </td>
                    <td className={tdClass}>{plan.isActive ? 'Active' : 'Inactive'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>

        <SectionShell id="coupons" visible={selected === 'coupons'} title="Coupons" error={coupons.error}>
          <CouponCreateForm />
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Code</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Discount</th>
                  <th className={thClass}>Applies to plan</th>
                  <th className={thClass}>Redemptions</th>
                  <th className={thClass}>Expires</th>
                  <th className={thClass}>Created</th>
                </tr>
              </thead>
              <tbody>
                {(coupons.data ?? []).map((coupon) => (
                  <tr key={coupon.id}>
                    <td className={tdClass}>
                      {coupon.code}
                      {coupon.description ? (
                        <span className="block text-xs text-slate-400">{coupon.description}</span>
                      ) : null}
                    </td>
                    <td className={tdClass}>{coupon.status}</td>
                    <td className={tdClass}>
                      {coupon.percentOff != null
                        ? `${coupon.percentOff}%`
                        : coupon.amountOff != null
                          ? formatMoney(coupon.amountOff)
                          : '—'}
                    </td>
                    <td className={tdClass}>{coupon.appliesToPlanId ?? '—'}</td>
                    <td className={tdClass}>
                      {coupon.redemptions}
                      {coupon.maxRedemptions != null ? ` / ${coupon.maxRedemptions}` : ''}
                    </td>
                    <td className={tdClass}>{formatDate(coupon.expiresAt)}</td>
                    <td className={tdClass}>{formatDate(coupon.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>

        <SectionShell id="subscriptions" visible={selected === 'subscriptions'} title="Subscriptions" error={subscriptions.error}>
          <SubscriptionCreateForm
            organizations={(organizations.data ?? []).map((item) => ({ id: item.id, name: item.name }))}
            plans={(plans.data ?? []).map((item) => ({ id: item.id, name: item.name }))}
          />
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Organization</th>
                  <th className={thClass}>Plan</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Current period</th>
                  <th className={thClass}>Trial ends</th>
                  <th className={thClass}>Grace ends</th>
                  <th className={thClass}>Cancel at period end</th>
                  <th className={thClass}>Last failure</th>
                </tr>
              </thead>
              <tbody>
                {(subscriptions.data ?? []).map((subscription) => (
                  <tr key={subscription.id}>
                    <td className={tdClass}>{subscription.organizationId}</td>
                    <td className={tdClass}>
                      {plans.data?.find((plan) => plan.id === subscription.planId)?.name ??
                        subscription.planId}
                    </td>
                    <td className={tdClass}>{subscription.status}</td>
                    <td className={tdClass}>
                      {formatDate(subscription.currentPeriodStart)} → {formatDate(subscription.currentPeriodEnd)}
                    </td>
                    <td className={tdClass}>{formatDate(subscription.trialEndsAt)}</td>
                    <td className={tdClass}>{formatDate(subscription.graceEndsAt)}</td>
                    <td className={tdClass}>{subscription.cancelAtPeriodEnd ? 'Yes' : 'No'}</td>
                    <td className={tdClass}>{formatDate(subscription.lastFailureAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>

        <SectionShell id="invoices" visible={selected === 'invoices'} title="Invoices" error={invoices.error} empty={invoices.data?.length === 0}>
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Number</th>
                  <th className={thClass}>Organization</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Amount</th>
                  <th className={thClass}>Tax</th>
                  <th className={thClass}>Total</th>
                  <th className={thClass}>Issued</th>
                  <th className={thClass}>Paid</th>
                  <th className={thClass}>Failure reason</th>
                </tr>
              </thead>
              <tbody>
                {(invoices.data ?? []).map((invoice) => (
                  <tr key={invoice.id}>
                    <td className={tdClass}>{invoice.invoiceNumber}</td>
                    <td className={tdClass}>{invoice.organizationId}</td>
                    <td className={tdClass}>{invoice.status}</td>
                    <td className={tdClass}>{formatMoney(invoice.amount)}</td>
                    <td className={tdClass}>{formatMoney(invoice.taxAmount)}</td>
                    <td className={tdClass}>
                      {formatMoney(invoice.totalAmount)} {invoice.currency}
                    </td>
                    <td className={tdClass}>{formatDate(invoice.issuedAt)}</td>
                    <td className={tdClass}>{formatDate(invoice.paidAt)}</td>
                    <td className={tdClass}>{invoice.failureReason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>

        <SectionShell id="revenue" visible={selected === 'revenue'} title="Revenue" error={revenue.error}>
          {revenue.data ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: 'MRR', value: formatMoney(revenue.data.mrr) },
                { label: 'ARR', value: formatMoney(revenue.data.arr) },
                { label: 'Active subscriptions', value: String(revenue.data.activeSubscriptions) },
                { label: 'Cancelled in window', value: String(revenue.data.cancelledInWindow) },
                { label: 'Churn rate', value: `${revenue.data.churnRate}%` },
                { label: 'Collected in window', value: formatMoney(revenue.data.collectedInWindow) },
                { label: 'Window start', value: formatDate(revenue.data.windowStart) },
              ].map((card) => (
                <article key={card.label} className="rounded-xl border border-white/10 p-4">
                  <p className="text-sm text-slate-400">{card.label}</p>
                  <p className="mt-2 text-xl font-semibold text-accent">{card.value}</p>
                </article>
              ))}
            </div>
          ) : null}
        </SectionShell>

        <SectionShell id="audit-logs" visible={selected === 'audit-logs'} title="Audit logs" error={auditLogs.error} empty={auditLogs.data?.length === 0}>
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Created</th>
                  <th className={thClass}>Actor</th>
                  <th className={thClass}>Action</th>
                  <th className={thClass}>Target</th>
                  <th className={thClass}>Organization</th>
                  <th className={thClass}>Request ID</th>
                  <th className={thClass}>Reason</th>
                </tr>
              </thead>
              <tbody>
                {(auditLogs.data ?? []).map((log) => (
                  <tr key={log.id}>
                    <td className={tdClass}>{formatDate(log.createdAt)}</td>
                    <td className={tdClass}>
                      {log.actorType} · {log.actorId}
                    </td>
                    <td className={tdClass}>{log.action}</td>
                    <td className={tdClass}>
                      {log.targetType ? `${log.targetType} · ${log.targetId ?? '—'}` : '—'}
                    </td>
                    <td className={tdClass}>{log.organizationId ?? '—'}</td>
                    <td className={tdClass}>{log.requestId ?? '—'}</td>
                    <td className={tdClass}>{log.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>
      </div>
      </div>
    </main>
  );
}
