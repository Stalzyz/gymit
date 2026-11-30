import {
  ApiError,
  type BillingMoney,
  type OrganizationBillingSummary,
} from '@gym-saas/api-client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { messageOf } from '../../lib/api';
import { platformApi } from '../../lib/platform-api';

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
  title,
  subtitle,
  error,
  empty,
  emptyLabel = 'No records returned by the API.',
  children,
}: {
  title: string;
  subtitle?: string;
  error: string | null;
  empty?: boolean;
  emptyLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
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

const organizationSubscription = (organization: OrganizationBillingSummary): string => {
  const subscription = organization.subscription;
  if (!subscription) return 'None';
  return `${subscription.status} · ${subscription.plan.name} · ends ${formatDate(subscription.currentPeriodEnd)}`;
};

export default async function SuperAdminPage() {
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

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS · Platform</p>
          <h1 className="mt-2 text-3xl font-semibold">Super Admin</h1>
          <p className="mt-2 text-sm text-slate-400">
            SaaS administration and billing, read from the platform API with the forwarded session.
          </p>
        </div>
        <nav className="flex flex-wrap gap-3 text-sm">
          <Link href="/" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
            Operations dashboard
          </Link>
          <Link href="/super-admin/login" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
            Sign in
          </Link>
          <Link href="/super-admin/mfa" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
            MFA setup
          </Link>
        </nav>
      </header>

      <div className="mt-8 space-y-8">
        <SectionShell
          title="Organizations"
          subtitle="Tenants visible to the platform session, with live subscription status."
          error={organizations.error}
          empty={organizations.data?.length === 0}
        >
          <div className="mt-5 overflow-x-auto">
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Name</th>
                  <th className={thClass}>Slug</th>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Members / Outlets / Staff</th>
                  <th className={thClass}>Subscription</th>
                  <th className={thClass}>Retention expires</th>
                  <th className={thClass}>Created</th>
                </tr>
              </thead>
              <tbody>
                {(organizations.data ?? []).map((organization) => (
                  <tr key={organization.id}>
                    <td className={tdClass}>{organization.name}</td>
                    <td className={tdClass}>{organization.slug}</td>
                    <td className={tdClass}>{organization.status}</td>
                    <td className={tdClass}>
                      {organization.counts.members} / {organization.counts.outlets} /{' '}
                      {organization.counts.organizationUsers}
                    </td>
                    <td className={tdClass}>{organizationSubscription(organization)}</td>
                    <td className={tdClass}>{formatDate(organization.retentionExpiresAt)}</td>
                    <td className={tdClass}>{formatDate(organization.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionShell>

        <SectionShell title="Billing plans" error={plans.error} empty={plans.data?.length === 0}>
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

        <SectionShell title="Coupons" error={coupons.error} empty={coupons.data?.length === 0}>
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

        <SectionShell title="Subscriptions" error={subscriptions.error} empty={subscriptions.data?.length === 0}>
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

        <SectionShell title="Invoices" error={invoices.error} empty={invoices.data?.length === 0}>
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

        <SectionShell title="Revenue" error={revenue.error}>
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

        <SectionShell title="Audit logs" error={auditLogs.error} empty={auditLogs.data?.length === 0}>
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
    </main>
  );
}
