-- Phase 3: CRM, payments, GST invoices, expenses and double-entry finance.
-- Tenant-owned tables carry organizationId, use fail-closed FORCE RLS and composite
-- organization FKs. No business data is seeded here; per-org chart accounts are
-- ensured lazily by the finance service when the first posting occurs.

-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'FOLLOW_UP', 'TRIAL', 'CONVERTED', 'LOST');

-- CreateEnum
CREATE TYPE "LeadActivityType" AS ENUM ('CALL', 'WHATSAPP', 'EMAIL', 'VISIT', 'NOTE', 'STATUS_CHANGE', 'ASSIGNMENT');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TrialBookingStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'PARTIAL', 'VOID');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'GATEWAY', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CAPTURED', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "JournalEntryStatus" AS ENUM ('DRAFT', 'POSTED');


-- CreateTable
CREATE TABLE "lead_sources" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID,
    "sourceId" UUID,
    "name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254),
    "interestedIn" VARCHAR(160),
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "score" INTEGER NOT NULL DEFAULT 0,
    "convertedMemberId" UUID,
    "convertedAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enquiryId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activities" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enquiryId" UUID NOT NULL,
    "activityType" "LeadActivityType" NOT NULL,
    "description" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_ups" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enquiryId" UUID NOT NULL,
    "assignedTo" UUID,
    "dueAt" TIMESTAMPTZ(6) NOT NULL,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "completedAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "assignedTo" UUID,
    "dueAt" TIMESTAMPTZ(6),
    "status" "TaskStatus" NOT NULL DEFAULT 'PENDING',
    "relatedType" VARCHAR(40),
    "relatedId" UUID,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trial_bookings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "enquiryId" UUID,
    "memberId" UUID,
    "outletId" UUID NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6) NOT NULL,
    "status" "TrialBookingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "trainerId" UUID,
    "notes" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "trial_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_sequences" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "fiscalYear" VARCHAR(9) NOT NULL,
    "prefix" VARCHAR(20) NOT NULL,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "invoice_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "invoiceNumber" VARCHAR(60) NOT NULL,
    "fiscalYear" VARCHAR(9) NOT NULL,
    "outletId" UUID,
    "memberId" UUID,
    "customerName" VARCHAR(160) NOT NULL,
    "customerStateCode" VARCHAR(10),
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "subtotal" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "taxBreakupJson" JSONB,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "notes" TEXT,
    "issuedAt" TIMESTAMPTZ(6),
    "dueAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "itemType" VARCHAR(40) NOT NULL,
    "itemId" UUID,
    "description" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "hsnSacCode" VARCHAR(20),
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "reference" VARCHAR(160),
    "memberId" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "status" "PaymentStatus" NOT NULL DEFAULT 'CAPTURED',
    "paidAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "gateway" VARCHAR(40),
    "gatewayOrderId" VARCHAR(160),
    "gatewayPaymentId" VARCHAR(160),
    "isReconciled" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "allocatedAmount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_gateway_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "gateway" VARCHAR(40) NOT NULL DEFAULT 'razorpay',
    "eventId" VARCHAR(160) NOT NULL,
    "eventType" VARCHAR(120) NOT NULL,
    "orderId" VARCHAR(160),
    "receipt" VARCHAR(255),
    "paymentId" UUID,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMPTZ(6),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_gateway_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_gateway_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL DEFAULT 'razorpay',
    "keyIdEncrypted" TEXT,
    "secretEncrypted" TEXT,
    "webhookSecretEncrypted" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_gateway_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT,
    "status" "RefundStatus" NOT NULL DEFAULT 'COMPLETED',
    "gatewayRefundId" VARCHAR(160),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(6),

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "number" VARCHAR(60) NOT NULL,
    "invoiceId" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "ledgerAccountId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID,
    "categoryId" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "date" DATE NOT NULL,
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'CASH',
    "description" TEXT,
    "fileKey" VARCHAR(512),
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountCode" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "accountType" "LedgerAccountType" NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "reference" VARCHAR(160),
    "entryDate" DATE NOT NULL,
    "status" "JournalEntryStatus" NOT NULL DEFAULT 'DRAFT',
    "description" TEXT,
    "postedAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "journalEntryId" UUID NOT NULL,
    "ledgerAccountId" UUID NOT NULL,
    "debit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "description" VARCHAR(255),

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lead_sources_organizationId_name_key" ON "lead_sources"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "lead_sources_id_organizationId_key" ON "lead_sources"("id", "organizationId");

-- CreateIndex
CREATE INDEX "enquiries_organizationId_status_createdAt_idx" ON "enquiries"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "enquiries_organizationId_phone_idx" ON "enquiries"("organizationId", "phone");

-- CreateIndex
CREATE UNIQUE INDEX "enquiries_id_organizationId_key" ON "enquiries"("id", "organizationId");

-- CreateIndex
CREATE INDEX "lead_assignments_organizationId_enquiryId_active_idx" ON "lead_assignments"("organizationId", "enquiryId", "active");

-- CreateIndex
CREATE INDEX "lead_assignments_organizationId_userId_active_idx" ON "lead_assignments"("organizationId", "userId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "lead_assignments_id_organizationId_key" ON "lead_assignments"("id", "organizationId");

-- CreateIndex
CREATE INDEX "lead_activities_organizationId_enquiryId_occurredAt_idx" ON "lead_activities"("organizationId", "enquiryId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "lead_activities_id_organizationId_key" ON "lead_activities"("id", "organizationId");

-- CreateIndex
CREATE INDEX "follow_ups_organizationId_status_dueAt_idx" ON "follow_ups"("organizationId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "follow_ups_organizationId_enquiryId_idx" ON "follow_ups"("organizationId", "enquiryId");

-- CreateIndex
CREATE UNIQUE INDEX "follow_ups_id_organizationId_key" ON "follow_ups"("id", "organizationId");

-- CreateIndex
CREATE INDEX "tasks_organizationId_status_dueAt_idx" ON "tasks"("organizationId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "tasks_organizationId_assignedTo_idx" ON "tasks"("organizationId", "assignedTo");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_id_organizationId_key" ON "tasks"("id", "organizationId");

-- CreateIndex
CREATE INDEX "trial_bookings_organizationId_scheduledAt_idx" ON "trial_bookings"("organizationId", "scheduledAt");

-- CreateIndex
CREATE INDEX "trial_bookings_organizationId_status_idx" ON "trial_bookings"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "trial_bookings_id_organizationId_key" ON "trial_bookings"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_sequences_organizationId_fiscalYear_prefix_key" ON "invoice_sequences"("organizationId", "fiscalYear", "prefix");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_sequences_id_organizationId_key" ON "invoice_sequences"("id", "organizationId");

-- CreateIndex
CREATE INDEX "invoices_organizationId_status_issuedAt_idx" ON "invoices"("organizationId", "status", "issuedAt");

-- CreateIndex
CREATE INDEX "invoices_organizationId_memberId_idx" ON "invoices"("organizationId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_organizationId_invoiceNumber_key" ON "invoices"("organizationId", "invoiceNumber");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_id_organizationId_key" ON "invoices"("id", "organizationId");

-- CreateIndex
CREATE INDEX "invoice_items_organizationId_invoiceId_idx" ON "invoice_items"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_items_id_organizationId_key" ON "invoice_items"("id", "organizationId");

-- CreateIndex
CREATE INDEX "payments_organizationId_status_paidAt_idx" ON "payments"("organizationId", "status", "paidAt");

-- CreateIndex
CREATE INDEX "payments_organizationId_memberId_idx" ON "payments"("organizationId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organizationId_reference_key" ON "payments"("organizationId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organizationId_gateway_gatewayOrderId_key" ON "payments"("organizationId", "gateway", "gatewayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_organizationId_gateway_gatewayPaymentId_key" ON "payments"("organizationId", "gateway", "gatewayPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "payments_id_organizationId_key" ON "payments"("id", "organizationId");

-- CreateIndex
CREATE INDEX "payment_allocations_organizationId_invoiceId_idx" ON "payment_allocations"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_organizationId_paymentId_invoiceId_key" ON "payment_allocations"("organizationId", "paymentId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_id_organizationId_key" ON "payment_allocations"("id", "organizationId");

-- CreateIndex
CREATE INDEX "payment_gateway_events_organizationId_eventType_createdAt_idx" ON "payment_gateway_events"("organizationId", "eventType", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_events_organizationId_gateway_eventId_key" ON "payment_gateway_events"("organizationId", "gateway", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_events_id_organizationId_key" ON "payment_gateway_events"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_accounts_organizationId_provider_key" ON "payment_gateway_accounts"("organizationId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_accounts_id_organizationId_key" ON "payment_gateway_accounts"("id", "organizationId");

-- CreateIndex
CREATE INDEX "refunds_organizationId_paymentId_idx" ON "refunds"("organizationId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_organizationId_gatewayRefundId_key" ON "refunds"("organizationId", "gatewayRefundId");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_id_organizationId_key" ON "refunds"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_organizationId_number_key" ON "credit_notes"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_id_organizationId_key" ON "credit_notes"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_organizationId_name_key" ON "expense_categories"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_id_organizationId_key" ON "expense_categories"("id", "organizationId");

-- CreateIndex
CREATE INDEX "expenses_organizationId_date_idx" ON "expenses"("organizationId", "date");

-- CreateIndex
CREATE INDEX "expenses_organizationId_categoryId_idx" ON "expenses"("organizationId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_id_organizationId_key" ON "expenses"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_organizationId_accountCode_key" ON "ledger_accounts"("organizationId", "accountCode");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_accounts_id_organizationId_key" ON "ledger_accounts"("id", "organizationId");

-- CreateIndex
CREATE INDEX "journal_entries_organizationId_entryDate_idx" ON "journal_entries"("organizationId", "entryDate");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_organizationId_reference_key" ON "journal_entries"("organizationId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "journal_entries_id_organizationId_key" ON "journal_entries"("id", "organizationId");

-- CreateIndex
CREATE INDEX "journal_lines_organizationId_ledgerAccountId_journalEntryId_idx" ON "journal_lines"("organizationId", "ledgerAccountId", "journalEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "journal_lines_id_organizationId_key" ON "journal_lines"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "lead_sources" ADD CONSTRAINT "lead_sources_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_sourceId_organizationId_fkey" FOREIGN KEY ("sourceId", "organizationId") REFERENCES "lead_sources"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_convertedMemberId_organizationId_fkey" FOREIGN KEY ("convertedMemberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiries" ADD CONSTRAINT "enquiries_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_enquiryId_organizationId_fkey" FOREIGN KEY ("enquiryId", "organizationId") REFERENCES "enquiries"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_enquiryId_organizationId_fkey" FOREIGN KEY ("enquiryId", "organizationId") REFERENCES "enquiries"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_enquiryId_organizationId_fkey" FOREIGN KEY ("enquiryId", "organizationId") REFERENCES "enquiries"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_assignedTo_fkey" FOREIGN KEY ("assignedTo") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_ups" ADD CONSTRAINT "follow_ups_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignedTo_fkey" FOREIGN KEY ("assignedTo") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_enquiryId_organizationId_fkey" FOREIGN KEY ("enquiryId", "organizationId") REFERENCES "enquiries"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trial_bookings" ADD CONSTRAINT "trial_bookings_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_sequences" ADD CONSTRAINT "invoice_sequences_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoiceId_organizationId_fkey" FOREIGN KEY ("invoiceId", "organizationId") REFERENCES "invoices"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payments"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoiceId_organizationId_fkey" FOREIGN KEY ("invoiceId", "organizationId") REFERENCES "invoices"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_events" ADD CONSTRAINT "payment_gateway_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_events" ADD CONSTRAINT "payment_gateway_events_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payments"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payments"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoiceId_organizationId_fkey" FOREIGN KEY ("invoiceId", "organizationId") REFERENCES "invoices"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_ledgerAccountId_organizationId_fkey" FOREIGN KEY ("ledgerAccountId", "organizationId") REFERENCES "ledger_accounts"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_categoryId_organizationId_fkey" FOREIGN KEY ("categoryId", "organizationId") REFERENCES "expense_categories"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journalEntryId_organizationId_fkey" FOREIGN KEY ("journalEntryId", "organizationId") REFERENCES "journal_entries"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_ledgerAccountId_organizationId_fkey" FOREIGN KEY ("ledgerAccountId", "organizationId") REFERENCES "ledger_accounts"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Phase 3 business constraints ------------------------------------------------

ALTER TABLE "invoices" ADD CONSTRAINT "invoice_total_positive"
  CHECK ("total" > 0 AND "subtotal" >= 0 AND "tax" >= 0);
ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_item_amounts_valid"
  CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "taxRate" >= 0 AND "taxAmount" >= 0 AND "amount" >= 0);
ALTER TABLE "payments" ADD CONSTRAINT "payment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocation_amount_positive"
  CHECK ("allocatedAmount" > 0);
ALTER TABLE "refunds" ADD CONSTRAINT "refund_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_note_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "expenses" ADD CONSTRAINT "expense_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_line_one_sided"
  CHECK (("debit" > 0 AND "credit" = 0) OR ("credit" > 0 AND "debit" = 0));

-- Only one active assignment per enquiry; historical assignments remain append-only.
CREATE UNIQUE INDEX "lead_assignments_one_active_per_enquiry"
  ON "lead_assignments"("organizationId", "enquiryId") WHERE "active" = true;

-- Immutable posted journals and issued invoices -------------------------------

CREATE OR REPLACE FUNCTION "enforce_posted_journal_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'posted journal entries are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'POSTED' THEN
    RAISE EXCEPTION 'posted journal entries are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entries_posted_immutable"
  BEFORE UPDATE OR DELETE ON "journal_entries"
  FOR EACH ROW EXECUTE FUNCTION "enforce_posted_journal_immutable"();

CREATE OR REPLACE FUNCTION "enforce_journal_lines_immutable"() RETURNS trigger AS $$
DECLARE journal_status "JournalEntryStatus";
BEGIN
  SELECT "status" INTO journal_status FROM "journal_entries"
    WHERE "id" = COALESCE(NEW."journalEntryId", OLD."journalEntryId")
      AND "organizationId" = COALESCE(NEW."organizationId", OLD."organizationId");
  IF journal_status = 'POSTED' THEN
    RAISE EXCEPTION 'lines of a posted journal entry are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_lines_posted_immutable"
  BEFORE INSERT OR UPDATE OR DELETE ON "journal_lines"
  FOR EACH ROW EXECUTE FUNCTION "enforce_journal_lines_immutable"();

CREATE OR REPLACE FUNCTION "enforce_journal_balance"() RETURNS trigger AS $$
DECLARE total_debit NUMERIC(14,2); total_credit NUMERIC(14,2);
BEGIN
  IF NEW."status" = 'POSTED' AND OLD."status" <> 'POSTED' THEN
    SELECT COALESCE(SUM("debit"), 0), COALESCE(SUM("credit"), 0)
      INTO total_debit, total_credit
      FROM "journal_lines"
      WHERE "journalEntryId" = NEW."id" AND "organizationId" = NEW."organizationId";
    IF total_debit = 0 OR total_debit <> total_credit THEN
      RAISE EXCEPTION 'journal entry must balance before posting' USING ERRCODE = 'check_violation';
    END IF;
    NEW."postedAt" = COALESCE(NEW."postedAt", CURRENT_TIMESTAMP);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "journal_entries_balanced_on_post"
  BEFORE UPDATE OF "status" ON "journal_entries"
  FOR EACH ROW EXECUTE FUNCTION "enforce_journal_balance"();

CREATE OR REPLACE FUNCTION "enforce_invoice_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'issued invoices are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" <> 'DRAFT'
     AND (to_jsonb(NEW) - 'status' - 'updatedAt') <> (to_jsonb(OLD) - 'status' - 'updatedAt') THEN
    RAISE EXCEPTION 'issued invoices are immutable except for status transitions' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "invoices_issued_immutable"
  BEFORE UPDATE OR DELETE ON "invoices"
  FOR EACH ROW EXECUTE FUNCTION "enforce_invoice_immutable"();

CREATE OR REPLACE FUNCTION "enforce_invoice_items_immutable"() RETURNS trigger AS $$
DECLARE invoice_status "InvoiceStatus";
BEGIN
  SELECT "status" INTO invoice_status FROM "invoices"
    WHERE "id" = COALESCE(NEW."invoiceId", OLD."invoiceId")
      AND "organizationId" = COALESCE(NEW."organizationId", OLD."organizationId");
  IF invoice_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'invoice items are frozen after issue' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "invoice_items_frozen_after_issue"
  BEFORE INSERT OR UPDATE OR DELETE ON "invoice_items"
  FOR EACH ROW EXECUTE FUNCTION "enforce_invoice_items_immutable"();

-- Payment totals ---------------------------------------------------------------

CREATE OR REPLACE FUNCTION "enforce_payment_allocation_limit"() RETURNS trigger AS $$
DECLARE payment_amount NUMERIC(14,2); allocated NUMERIC(14,2);
BEGIN
  SELECT "amount" INTO payment_amount FROM "payments"
    WHERE "id" = NEW."paymentId" AND "organizationId" = NEW."organizationId"
    FOR UPDATE;
  SELECT COALESCE(SUM("allocatedAmount"), 0) INTO allocated
    FROM "payment_allocations"
    WHERE "paymentId" = NEW."paymentId" AND "organizationId" = NEW."organizationId"
      AND "id" <> NEW."id";
  IF allocated + NEW."allocatedAmount" > payment_amount THEN
    RAISE EXCEPTION 'payment allocations exceed payment amount' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "payment_allocations_within_payment"
  BEFORE INSERT OR UPDATE ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION "enforce_payment_allocation_limit"();

CREATE OR REPLACE FUNCTION "enforce_refund_limit"() RETURNS trigger AS $$
DECLARE payment_amount NUMERIC(14,2); refunded NUMERIC(14,2);
BEGIN
  SELECT "amount" INTO payment_amount FROM "payments"
    WHERE "id" = NEW."paymentId" AND "organizationId" = NEW."organizationId"
    FOR UPDATE;
  SELECT COALESCE(SUM("amount"), 0) INTO refunded
    FROM "refunds"
    WHERE "paymentId" = NEW."paymentId" AND "organizationId" = NEW."organizationId"
      AND "id" <> NEW."id" AND "status" <> 'FAILED';
  IF refunded + NEW."amount" > payment_amount THEN
    RAISE EXCEPTION 'refunds exceed payment amount' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "refunds_within_payment"
  BEFORE INSERT OR UPDATE ON "refunds"
  FOR EACH ROW EXECUTE FUNCTION "enforce_refund_limit"();

-- Fail-closed RLS on every tenant-owned Phase 3 table --------------------------
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'lead_sources', 'enquiries', 'lead_assignments', 'lead_activities',
    'follow_ups', 'tasks', 'trial_bookings', 'invoice_sequences', 'invoices',
    'invoice_items', 'payments', 'payment_allocations', 'payment_gateway_events',
    'payment_gateway_accounts', 'refunds', 'credit_notes', 'expense_categories',
    'expenses', 'ledger_accounts', 'journal_entries', 'journal_lines'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid)',
      tenant_table || '_tenant_isolation', tenant_table
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  "lead_sources", "enquiries", "lead_assignments", "lead_activities",
  "follow_ups", "tasks", "trial_bookings", "invoice_sequences", "invoices",
  "invoice_items", "payments", "payment_allocations", "payment_gateway_events",
  "payment_gateway_accounts", "refunds", "credit_notes", "expense_categories",
  "expenses", "ledger_accounts", "journal_entries", "journal_lines"
  TO "gym_app";
GRANT SELECT ON
  "lead_sources", "enquiries", "lead_assignments", "lead_activities",
  "follow_ups", "tasks", "trial_bookings", "invoice_sequences", "invoices",
  "invoice_items", "payments", "payment_allocations", "payment_gateway_events",
  "payment_gateway_accounts", "refunds", "credit_notes", "expense_categories",
  "expenses", "ledger_accounts", "journal_entries", "journal_lines"
  TO "gym_platform";
