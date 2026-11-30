'use client';

/**
 * Portal chooser for the sign-in page. This selects where to sign in, not what
 * role the account has: the API always resolves roles and permissions from the
 * authenticated identity and its active organization membership.
 */
export type PortalKey = 'SUPER_ADMIN' | 'ADMIN' | 'STAFF' | 'TRAINER' | 'CLIENT';

export const PORTAL_OPTIONS: ReadonlyArray<{ value: PortalKey; label: string }> = [
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'ADMIN', label: 'Admin' },
  { value: 'STAFF', label: 'Staff' },
  { value: 'TRAINER', label: 'Trainer' },
  { value: 'CLIENT', label: 'Client' },
];

export function PortalSelect({
  current,
  memberBaseUrl,
  disabled = false,
}: {
  current: PortalKey;
  memberBaseUrl: string;
  disabled?: boolean;
}) {
  const destination = (value: PortalKey): string => {
    if (value === 'SUPER_ADMIN') return '/super-admin/login';
    if (value === 'CLIENT') return memberBaseUrl.replace(/\/$/, '');
    // Admins, staff and trainers share one staff workforce sign-in; the exact
    // role and outlet access are resolved by the server after authentication.
    return '/login';
  };

  return (
    <div className="mt-6">
      <label className="block text-sm font-medium text-slate-300" htmlFor="portal-select">
        Sign in as
        <select
          id="portal-select"
          className="mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60"
          defaultValue={current}
          disabled={disabled}
          onChange={(event) => {
            const selected = PORTAL_OPTIONS.find((option) => option.value === event.target.value);
            if (!selected) return;
            const href = destination(selected.value);
            if (typeof window !== 'undefined' && window.location.pathname + window.location.search !== href) {
              window.location.assign(href);
            }
          }}
        >
          {PORTAL_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-xs leading-5 text-slate-500">
        Admins, staff and trainers sign in together. Your gym and permissions are selected by the
        server after sign-in.
      </p>
    </div>
  );
}
