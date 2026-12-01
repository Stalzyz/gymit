/**
 * Minimal dependency-free PDF writer for GST invoices. Only standard Helvetica
 * text is emitted, so no external renderer or upload is required for v1.
 */

const escapeText = (value: string): string =>
  value
    // Replace anything outside printable ASCII so the PDF stays a single-byte stream.
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

export interface PdfInvoice {
  invoiceNumber: string | null;
  status: string;
  customerName: string;
  subtotal: string;
  tax: string;
  total: string;
  currency: string;
  issuedAt: string | null;
  items: Array<{
    description: string;
    quantity: string;
    unitPrice: string;
    taxRate: string;
    amount: string;
  }>;
  organizationName: string | null;
  organizationLogo: string | null;
  organizationAddress: string | null;
  organizationEmail: string | null;
  organizationWebsite: string | null;
  organizationWhatsApp: string | null;
}

const wrap = (text: string, width: number): string[] => {
  const words = escapeText(text).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > width && current) {
      lines.push(current);
      current = word;
    } else {
      current = `${current} ${word}`.trim();
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
};

export function renderInvoicePdf(invoice: PdfInvoice): Buffer {
  const lines: string[] = [];
  const push = (text: string): void => {
    lines.push(text);
  };

  push(`Invoice: ${invoice.invoiceNumber ?? 'DRAFT'}`);
  push(`Organization: ${invoice.organizationName ?? '—'}`);
  push(`Logo: ${invoice.organizationLogo ?? '—'}`);
  push(`Address: ${invoice.organizationAddress ?? '—'}`);
  push(`Email: ${invoice.organizationEmail ?? '—'}`);
  push(`Website: ${invoice.organizationWebsite ?? '—'}`);
  push(`WhatsApp: ${invoice.organizationWhatsApp ?? '—'}`);
  push(`Status: ${invoice.status}`);
  push(`Customer: ${invoice.customerName}`);
  push(`Issued: ${invoice.issuedAt ?? 'not issued'}`);
  push('');
  push('Description                         Qty   Unit     GST%     Amount');
  push('------------------------------------------------------------------');
  for (const item of invoice.items) {
    const description = wrap(item.description, 34);
    push(
      `${description[0]!.padEnd(34)} ${item.quantity.padStart(5)} ${item.unitPrice.padStart(8)} ` +
        `${item.taxRate.padStart(7)} ${item.amount.padStart(9)}`,
    );
    for (const continuation of description.slice(1)) push(continuation.padEnd(34));
  }
  push('------------------------------------------------------------------');
  push(`Subtotal: ${invoice.currency} ${invoice.subtotal}`);
  push(`GST: ${invoice.currency} ${invoice.tax}`);
  push(`Total: ${invoice.currency} ${invoice.total}`);

  const textCommands = lines
    .map((line, index) => `(${escapeText(line)}) Tj${index < lines.length - 1 ? ' T*' : ''}`)
    .join('\n');
  const stream = `BT\n/F1 10 Tf\n14 TL\n50 800 Td\n${textCommands}\nET\n`;

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Type /Page /Kids [3 0 R] /Count 1 >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
