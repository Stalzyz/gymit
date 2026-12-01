import Link from 'next/link';
import type { Invoice, Payment } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import PaymentCreateForm from './payment-create-form';
import FloatingActionButton from '../../../components/fab';

export const dynamic = 'force-dynamic';

export default async function PaymentsPage() {
  const api = await serverApi();
  let payments: Payment[] = [];
  let invoices: Invoice[] = [];
  let error: string | null = null;
  let totalPayments = 0;
  let totalInvoices = 0;

  try {
    const [paymentPage, invoicePage] = await Promise.all([
      api.payments.list({ limit: 50 }),
      api.invoices.list({ limit: 50 }),
    ]);
    payments = paymentPage.data;
    totalPayments = paymentPage.meta?.total ?? paymentPage.data.length;
    invoices = invoicePage.data;
    totalInvoices = invoicePage.meta?.total ?? invoicePage.data.length;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <div className="space-y-6">
      {/* Payments Section */}
      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <PaymentCreateForm />
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-medium">Payments</h2>
          <p className="text-sm text-slate-400">{totalPayments} total</p>
        </div>
        {error ? <ErrorState message={error} /> : null}
        <FloatingActionButton href="/payments/create" label="Add Payment" />
        <div className="overflow-x-auto md:overflow-visible">
          <table className="mt-5 w-full text-left text-sm block md:table">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">Reference</th>
                <th>Method</th>
                <th>Amount</th>
                <th>Allocated</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id} className="border-t border-white/5">
                  <td className="py-2 font-mono text-xs text-accent">
                    {payment.reference ?? payment.id.slice(0, 8)}
                  </td>
                  <td>{payment.method}</td>
                  <td>{payment.amount}</td>
                  <td>{payment.amountAllocated}</td>
                  <td>{payment.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!error && payments.length === 0 && (
          <div className="mt-4">
            <EmptyState message="No payments recorded yet in this organization." />
          </div>
        )}
      </section>

      {/* Invoices Section */}
      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-medium">Invoices</h2>
          <p className="text-sm text-slate-400">{totalInvoices} total</p>
        </div>
        <div className="overflow-x-auto md:overflow-visible">
          <table className="mt-5 w-full text-left text-sm block md:table">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">Number</th>
                <th>Customer</th>
                <th>Total</th>
                <th>Due</th>
                <th>Status</th>
                <th className="text-right">Invoice</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id} className="border-t border-white/5">
                  <td className="py-2 font-mono text-xs text-accent">
                    {invoice.invoiceNumber ?? invoice.id.slice(0, 8)}
                  </td>
                  <td>{invoice.customerName}</td>
                  <td>{invoice.currency} {invoice.total}</td>
                  <td>{invoice.currency} {invoice.amountDue}</td>
                  <td>{invoice.status}</td>
                  <td className="text-right">
                    <Link
                      href={`/payments/invoices/${invoice.id}`}
                      className="text-xs font-medium text-accent hover:underline"
                    >
                      View / Print
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!error && invoices.length === 0 && (
          <div className="mt-4">
            <EmptyState message="No invoices yet in this organization." />
          </div>
        )}
      </section>
    </div>
  );
}
