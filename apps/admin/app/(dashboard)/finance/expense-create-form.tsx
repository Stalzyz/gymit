'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { ExpenseCategory, PaymentMethodValue } from '@gym-saas/types';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';
const METHODS: PaymentMethodValue[] = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];

export default function ExpenseCreateForm({ categories }: { categories: ExpenseCategory[] }) {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>('UPI');
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? '');
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      await api.finance.createExpense({
        amount: amount.trim(),
        date,
        paymentMethod,
        ...(categoryId ? { categoryId } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setAmount('');
      setDescription('');
      setMessage('Expense recorded.');
      router.refresh();
    } catch (cause) {
      setIsError(true);
      setMessage(cause instanceof Error ? cause.message : 'Unable to record expense.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Record expense</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-sm text-slate-300">
          Amount
          <input
            className={input}
            required
            inputMode="decimal"
            placeholder="2500.00"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="text-sm text-slate-300">
          Date
          <input
            className={input}
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label className="text-sm text-slate-300">
          Method
          <select
            className={input}
            value={paymentMethod}
            onChange={(event) => setPaymentMethod(event.target.value as PaymentMethodValue)}
          >
            {METHODS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-300">
          Category
          <select
            className={input}
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">Uncategorized</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-300">
          Description
          <input
            className={input}
            placeholder="Electricity / maintenance"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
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
        {busy ? 'Saving…' : 'Record expense'}
      </button>
    </form>
  );
}
