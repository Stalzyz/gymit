'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type SessionActionProps = {
  label: string;
  busyLabel: string;
  endpoint: string;
  redirectTo: string;
  title?: string;
  description?: string;
  confirmLabel?: string;
  variant?: 'primary' | 'subtle';
};

/**
 * Shared sign-out control. Revocation always happens on the API through the
 * same-origin BFF; the browser only clears its route state after success.
 */
function SessionAction({
  label,
  busyLabel,
  endpoint,
  redirectTo,
  title = 'Sign out of GYM IT?',
  description = "You'll need to sign in again to access your dashboard.",
  confirmLabel = 'Yes, sign me out',
  variant = 'subtle',
}: SessionActionProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const signOut = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`Sign-out failed (${response.status})`);
      router.replace(redirectTo);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign out');
      setBusy(false);
      setConfirming(false);
    }
  };

  const buttonClass =
    variant === 'primary'
      ? 'rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface hover:opacity-90 disabled:opacity-60'
      : 'rounded-full border border-white/10 px-4 py-2 text-sm text-slate-300 hover:border-accent hover:text-accent disabled:opacity-60';

  return (
    <div className="text-right">
      {confirming ? (
        <div
          role="alertdialog"
          aria-label={title}
          className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-left"
        >
          <p className="text-sm font-medium text-amber-100">{title}</p>
          <p className="mt-1 text-xs leading-5 text-amber-100/70">{description}</p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="rounded-full border border-white/20 px-3 py-1.5 text-xs text-slate-300 hover:border-accent hover:text-accent"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-surface hover:opacity-90 disabled:opacity-60"
              disabled={busy}
              onClick={() => void signOut()}
            >
              {busy ? busyLabel : confirmLabel}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          {label}
        </button>
      )}
      <p aria-live="polite" className="mt-1 text-xs text-rose-400">
        {error}
      </p>
    </div>
  );
}

export function SignOutButton() {
  return (
    <SessionAction
      label="Sign out"
      busyLabel="Signing out…"
      endpoint="/api/auth/logout"
      redirectTo="/login?signedOut=1"
    />
  );
}

export function SignOutEverywhereButton() {
  return (
    <SessionAction
      label="Sign out everywhere"
      busyLabel="Signing out…"
      endpoint="/api/auth/logout-all"
      redirectTo="/login?signedOut=all"
      title="Sign out everywhere?"
      description="This revokes every active session for your account on all devices."
      confirmLabel="Yes, sign out everywhere"
    />
  );
}

export function PlatformSignOutButton() {
  return (
    <SessionAction
      label="Sign out"
      busyLabel="Signing out…"
      endpoint="/api/platform/super-admin/logout"
      redirectTo="/super-admin/login?signedOut=1"
      title="Sign out of platform admin?"
      description="You'll need to sign in again before using platform controls."
    />
  );
}
