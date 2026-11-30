-- Phase 8: SaaS admin, subscription billing and retention.
-- Tenant-owned billing read models use FORCE RLS. Platform-owned tables have no
-- tenant grant at all, so accounting state cannot be forged from a gym session.

CREATE TYPE "SubscriptionInvoiceStatus" AS ENUM ('OPEN', 'PAID', 'FAILED', 'VOID', 'REFUNDED');
CREATE TYPE "CouponStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'DISABLED');
CREATE TYPE "PlatformLedgerEntryType" AS ENUM ('CHARGE', 'REFUND', 'ADJUSTMENT');

ALTER TABLE "organizations"
  ADD COLUMN "deletedAt" TIMESTAMPTZ(6),
  ADD COLUMN "retentionExpiresAt" TIMESTAMPTZ(6);

ALTER TABLE "subscription_plans"
  ADD COLUMN "description" VARCHAR(300),
  ADD COLUMN "trialDays" INTEGER NOT NULL DEFAULT 14,
  ADD COLUMN "graceDays" INTEGER NOT NULL DEFAULT 7;

ALTER TABLE "subscriptions"
  ADD COLUMN "couponId" UUID,
  ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lastFailureAt" TIMESTAMPTZ(6);

CREATE TABLE "coupons" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "description" VARCHAR(200),
    "percentOff" INTEGER,
    "amountOff" DECIMAL(14,2),
    "appliesToPlanId" UUID,
    "maxRedemptions" INTEGER,
    "redemptions" INTEGER NOT NULL DEFAULT 0,
    "status" "CouponStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "subscription_invoices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "invoiceNumber" VARCHAR(40) NOT NULL,
    "status" "SubscriptionInvoiceStatus" NOT NULL DEFAULT 'OPEN',
    "amount" DECIMAL(14,2) NOT NULL,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "periodStart" TIMESTAMPTZ(6) NOT NULL,
    "periodEnd" TIMESTAMPTZ(6) NOT NULL,
    "issuedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMPTZ(6),
    "razorpayOrderId" VARCHAR(120),
    "razorpayPaymentId" VARCHAR(120),
    "failureReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "subscription_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "usage_records" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "metric" VARCHAR(60) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "platform_ledger_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "subscriptionInvoiceId" UUID,
    "entryType" "PlatformLedgerEntryType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "reference" VARCHAR(120) NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "platform_webhook_events" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "eventId" VARCHAR(160) NOT NULL,
    "payloadHash" VARCHAR(64) NOT NULL,
    "processedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");
CREATE INDEX "coupons_status_code_idx" ON "coupons"("status", "code");
CREATE UNIQUE INDEX "subscriptions_id_organizationId_key" ON "subscriptions"("id", "organizationId");
CREATE INDEX "subscriptions_status_currentPeriodEnd_idx" ON "subscriptions"("status", "currentPeriodEnd");

CREATE UNIQUE INDEX "subscription_invoices_org_number_key" ON "subscription_invoices"("organizationId", "invoiceNumber");
CREATE UNIQUE INDEX "subscription_invoices_razorpayOrderId_key" ON "subscription_invoices"("razorpayOrderId");
CREATE UNIQUE INDEX "subscription_invoices_id_organizationId_key" ON "subscription_invoices"("id", "organizationId");
CREATE INDEX "subscription_invoices_org_issued_idx" ON "subscription_invoices"("organizationId", "issuedAt");
CREATE INDEX "subscription_invoices_status_periodEnd_idx" ON "subscription_invoices"("status", "periodEnd");

CREATE UNIQUE INDEX "usage_records_org_metric_day_key" ON "usage_records"("organizationId", "metric", "recordedAt");
CREATE INDEX "usage_records_org_recorded_idx" ON "usage_records"("organizationId", "recordedAt");

CREATE INDEX "platform_ledger_entries_occurred_type_idx" ON "platform_ledger_entries"("occurredAt", "entryType");
CREATE INDEX "platform_ledger_entries_org_occurred_idx" ON "platform_ledger_entries"("organizationId", "occurredAt");
CREATE UNIQUE INDEX "platform_webhook_events_provider_event_key" ON "platform_webhook_events"("provider", "eventId");

ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscriptionId_organizationId_fkey" FOREIGN KEY ("subscriptionId", "organizationId") REFERENCES "subscriptions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "platform_ledger_entries" ADD CONSTRAINT "platform_ledger_entries_subscriptionInvoiceId_organizationId_fkey" FOREIGN KEY ("subscriptionInvoiceId", "organizationId") REFERENCES "subscription_invoices"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- Fail-closed RLS on the two tenant-visible billing read models.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY['subscription_invoices', 'usage_records']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid)',
      tenant_table || '_tenant_isolation', tenant_table
    );
  END LOOP;
END $$;

-- Tenants may read their own invoices and usage but never write platform accounting.
GRANT SELECT ON "subscription_invoices", "usage_records" TO "gym_app";
REVOKE INSERT, UPDATE, DELETE ON "subscription_invoices", "usage_records",
  "coupons", "platform_ledger_entries", "platform_webhook_events" FROM "gym_app";

-- Platform role is BYPASSRLS and reachable only through audited platform guards.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "organizations", "subscriptions", "subscription_plans", "audit_logs",
  "platform_users", "platform_recovery_codes", "coupons", "subscription_invoices",
  "usage_records", "platform_ledger_entries", "platform_webhook_events"
  TO "gym_platform";
