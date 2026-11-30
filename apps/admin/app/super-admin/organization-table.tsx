'use client';

import type { OrganizationBillingSummary } from '@gym-saas/api-client';
import { useMemo, useState } from 'react';

const tableClass = 'mt-5 w-full border-collapse text-left text-sm';
const thClass = 'border-b border-white/10 pb-2 pr-4 font-medium text-slate-400';
const tdClass = 'border-b border-white/5 py-2 pr-4 align-top';

const formatDate = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
};

const subscriptionLabel = (organization: OrganizationBillingSummary): string => {
  const subscription = organization.subscription;
  if (!subscription) return 'None';
  return `${subscription.status} · ${subscription.plan.name} · ends ${formatDate(subscription.currentPeriodEnd)}`;
};

export default function OrganizationTable({
  organizations,
}: {
  organizations: OrganizationBillingSummary[];
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('ALL');

  const statuses = useMemo(
    () => Array.from(new Set(organizations.map((organization) => organization.status))).sort(),
    [organizations],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return organizations.filter((organization) => {
      const matchesStatus = status === 'ALL' || organization.status === status;
      const matchesQuery =
        needle.length === 0 ||
        [organization.name, organization.slug, organization.status].some((value) =>
          value.toLowerCase().includes(needle),
        );
      return matchesStatus && matchesQuery;
    });
  }, [organizations, query, status]);

  return (
    <div>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="min-w-56 flex-1 text-xs font-medium uppercase tracking-wider text-slate-500">
          Find an organization
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, slug or status"
            aria-label="Find an organization by name, slug or status"
            className="mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
        </label>
        <label className="text-xs font-medium uppercase tracking-wider text-slate-500">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label="Filter organizations by status"
            className="mt-1.5 rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
          >
            <option value="ALL">All ({organizations.length})</option>
            {statuses.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <p role="status" className="pb-2.5 text-xs text-slate-400">
          Showing {visible.length} of {organizations.length}
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="mt-5 rounded-xl border border-white/10 p-4 text-sm text-slate-400">
          No organizations match this search. Clear the search or pick another status.
        </p>
      ) : (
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
              {visible.map((organization) => (
                <tr key={organization.id}>
                  <td className={tdClass}>{organization.name}</td>
                  <td className={tdClass}>{organization.slug}</td>
                  <td className={tdClass}>{organization.status}</td>
                  <td className={tdClass}>
                    {organization.counts.members} / {organization.counts.outlets} /{' '}
                    {organization.counts.organizationUsers}
                  </td>
                  <td className={tdClass}>{subscriptionLabel(organization)}</td>
                  <td className={tdClass}>{formatDate(organization.retentionExpiresAt)}</td>
                  <td className={tdClass}>{formatDate(organization.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
