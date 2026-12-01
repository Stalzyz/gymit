'use client';

export default function PrintInvoiceButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-surface transition hover:opacity-90 print:hidden"
    >
      Print / Save PDF
    </button>
  );
}
