-- DropForeignKey
ALTER TABLE "platform_ledger_entries" DROP CONSTRAINT "platform_ledger_entries_subscriptionInvoiceId_organizationId_fk";

-- DropForeignKey
ALTER TABLE "subscription_invoices" DROP CONSTRAINT "subscription_invoices_subscriptionId_organizationId_fkey";

-- DropIndex
DROP INDEX "subscription_invoices_id_organizationId_key";

-- DropIndex
DROP INDEX "subscriptions_id_organizationId_key";

-- AlterTable
ALTER TABLE "payment_gateway_accounts" ADD COLUMN     "keyIdEncrypted" TEXT,
ADD COLUMN     "secretEncrypted" TEXT,
ADD COLUMN     "webhookSecretEncrypted" TEXT;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_appliesToPlanId_fkey" FOREIGN KEY ("appliesToPlanId") REFERENCES "subscription_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_ledger_entries" ADD CONSTRAINT "platform_ledger_entries_subscriptionInvoiceId_fkey" FOREIGN KEY ("subscriptionInvoiceId") REFERENCES "subscription_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "member_device_token_hash_key" RENAME TO "member_devices_tokenHash_key";

-- RenameIndex
ALTER INDEX "platform_ledger_entries_occurred_type_idx" RENAME TO "platform_ledger_entries_occurredAt_entryType_idx";

-- RenameIndex
ALTER INDEX "platform_ledger_entries_org_occurred_idx" RENAME TO "platform_ledger_entries_organizationId_occurredAt_idx";

-- RenameIndex
ALTER INDEX "platform_webhook_events_provider_event_key" RENAME TO "platform_webhook_events_provider_eventId_key";

-- RenameIndex
ALTER INDEX "subscription_invoices_org_issued_idx" RENAME TO "subscription_invoices_organizationId_issuedAt_idx";

-- RenameIndex
ALTER INDEX "subscription_invoices_org_number_key" RENAME TO "subscription_invoices_organizationId_invoiceNumber_key";

-- RenameIndex
ALTER INDEX "usage_records_org_metric_day_key" RENAME TO "usage_records_organizationId_metric_recordedAt_key";

-- RenameIndex
ALTER INDEX "usage_records_org_recorded_idx" RENAME TO "usage_records_organizationId_recordedAt_idx";
