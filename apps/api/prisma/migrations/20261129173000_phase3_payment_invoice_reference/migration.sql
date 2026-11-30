-- Link a gateway payment to its originating invoice. Checkout receipts embed this
-- id for webhook correlation; the FK keeps the reference tenant-safe.
ALTER TABLE "payments" ADD COLUMN "invoiceId" UUID;

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_invoiceId_organizationId_fkey"
  FOREIGN KEY ("invoiceId", "organizationId")
  REFERENCES "invoices" ("id", "organizationId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payments_organizationId_invoiceId_idx"
  ON "payments" ("organizationId", "invoiceId");
