import type { Expense, ExpenseCategory, FinanceOverview } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import ExpenseCreateForm from './expense-create-form';

export const dynamic = 'force-dynamic';

export default async function FinancePage() {
  const api = await serverApi();
  let overview: FinanceOverview | null = null;
  let expenses: Expense[] = [];
  let categories: ExpenseCategory[] = [];
  let error: string | null = null;

  try {
    const [overviewData, expenseRows, categoryRows] = await Promise.all([
      api.finance.overview(),
      api.finance.expenses(),
      api.finance.categories(),
    ]);
    overview = overviewData;
    expenses = expenseRows;
    categories = categoryRows;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <div className="space-y-6">
      {overview ? (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['Collected', overview.collected],
            ['Invoiced', overview.invoiced],
            ['Amount due', overview.amountDue],
            ['Expenses', overview.expenses],
            ['Refunded', overview.refunded],
            ['Net revenue', overview.revenue],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-white/10 bg-panel p-4">
              <p className="text-xs uppercase tracking-wider text-slate-400">{label}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-100">
                {overview?.currency} {value}
              </p>
            </div>
          ))}
        </section>
      ) : null}

      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <ExpenseCreateForm categories={categories} />
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-medium">Expenses</h2>
          <p className="text-sm text-slate-400">{expenses.length} total</p>
        </div>
        {error ? <ErrorState message={error} /> : null}
        <div className="overflow-x-auto md:overflow-visible"><table className="mt-5 w-full text-left text-sm block md:table">
          <thead className="text-slate-400">
            <tr>
              <th className="py-2">Date</th>
              <th>Description</th>
              <th>Method</th>
              <th>Amount</th>
              <th>Recurring</th>
            </tr>
          </thead>
          <tbody>
            {expenses.map((expense) => (
              <tr key={expense.id} className="border-t border-white/5">
                <td className="py-2 font-mono text-xs text-accent">{expense.date}</td>
                <td>{expense.description ?? '—'}</td>
                <td>{expense.paymentMethod}</td>
                <td>{expense.amount}</td>
                <td>{expense.isRecurring ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!error && expenses.length === 0 ? (
          <div className="mt-4">
            <EmptyState message="No expenses recorded yet in this organization." />
          </div>
        ) : null}
      </section>
    </div>
  );
}
