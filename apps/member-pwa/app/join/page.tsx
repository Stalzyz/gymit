'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

/**
 * Referral codes are tracking identifiers, not invitation tokens. This page
 * acknowledges the referral honestly and points to the real invitation flow;
 * it never fabricates a signup or bypasses the staff-issued invite.
 */
export default function JoinPage() {
  const [code, setCode] = useState('');

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('code');
    setCode(value?.trim() ?? '');
  }, []);

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Join a gym</h1>
      <p className="mt-4 text-sm text-slate-300">
        Your gym must issue a member portal invitation before you can set a password. A referral
        code helps the gym match you to the member who invited you.
      </p>

      {code ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-slate-900/60 p-4">
          <p className="text-xs uppercase tracking-wider text-slate-500">Referral code</p>
          <p className="mt-2 break-all font-mono text-sm text-emerald-300">{code}</p>
          <p className="mt-3 text-xs text-slate-500">
            Share this code with the gym so they can link your invitation. It is not a login token.
          </p>
        </div>
      ) : (
        <p className="mt-6 text-sm text-rose-300">No referral code was provided in this link.</p>
      )}

      <div className="mt-8 flex flex-wrap gap-3 text-sm">
        <Link href="/invite" className="button-primary inline-block">
          I have an invitation link
        </Link>
        <Link
          href="/"
          className="rounded-full border border-white/10 px-4 py-2 text-slate-300 hover:border-accent hover:text-accent"
        >
          Sign in instead
        </Link>
      </div>
      <p className="mt-6 text-xs text-slate-500">
        Ask your gym to send a portal invitation to your email. Sign-in codes are sent by email.
      </p>
    </main>
  );
}
