import { describe, expect, it } from 'vitest';
import { renderInvoicePdf, type PdfInvoice } from './invoice-pdf';

const invoice: PdfInvoice = {
  invoiceNumber: 'INV/2026-27/GYM/000001',
  status: 'ISSUED',
  customerName: 'Test Customer',
  subtotal: '100.00',
  tax: '18.00',
  total: '118.00',
  currency: 'INR',
  issuedAt: '2026-12-02T00:00:00.000Z',
  items: [
    {
      description: 'Monthly membership',
      quantity: '1',
      unitPrice: '100.00',
      taxRate: '18',
      amount: '118.00',
    },
  ],
  organizationName: 'Test Gym',
  organizationLogo: null,
  organizationAddress: '1 Test Street',
  organizationEmail: 'owner@example.invalid',
  organizationWebsite: null,
  organizationWhatsApp: null,
};

describe('renderInvoicePdf', () => {
  it('embeds the text content stream with an accurate length', () => {
    const pdf = renderInvoicePdf(invoice).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('Invoice: INV/2026-27/GYM/000001');
    expect(pdf).toContain('Test Gym');
    expect(pdf).toContain('/Contents 4 0 R');
    expect(pdf).toContain('/Type /Font');

    const match = pdf.match(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)endstream/);
    expect(match).not.toBeNull();
    const declaredLength = Number(match![1]);
    const stream = match![2]!;
    expect(Buffer.byteLength(stream, 'latin1')).toBe(declaredLength);
    expect(stream).toContain('(Invoice: INV/2026-27/GYM/000001) Tj');
  });
});
