'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { PaymentMethodValue } from '@gym-saas/types';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

const METHODS: PaymentMethodValue[] = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];

export default function PaymentCreateForm() {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethodValue>('UPI');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      await api.payments.create(
        {
          amount: amount.trim(),
          method,
          ...(reference.trim() ? { reference: reference.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          autoAllocate: true,
        },
        crypto.randomUUID(),
      );
      setAmount('');
      setReference('');
      setNotes('');
      setMessage('Payment recorded.');
      router.refresh();
    } catch (cause) {
      setIsError(true);
      setMessage(cause instanceof Error ? cause.message : 'Unable to record payment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Record payment</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-300">
          Amount
          <input
            className={input}
            required
            inputMode="decimal"
            placeholder="1500.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="text-sm text-slate-300">
          Method
          <select
            className={input}
            value={method}
            onChange={(event) => setMethod(event.target.value as PaymentMethodValue)}
          >
            {METHODS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-300">
          Reference (optional)
          <input
            className={input}
            placeholder="UTR / receipt ref"
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        <label className="text-sm text-slate-300">
          Notes (optional)
          <input
            className={input}
            placeholder="Monthly renewal"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </label>
      </div>
      {message ? (
        <p className={`mt-3 text-sm ${isError ? 'text-rose-300' : 'text-emerald-300'}`}>{message}</p>
      ) : null}
      <button
        className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
        disabled={busy}
      >
        {busy ? 'Recording…' : 'Record payment'}
      </button>
    </form>
  );
}
