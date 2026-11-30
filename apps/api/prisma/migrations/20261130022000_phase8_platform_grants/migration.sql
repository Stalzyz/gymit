--Phase 8 hardening: platform accounting and provider-event state must be
-- completely invisible to the tenant application role. Earlier migrations
-- granted broad SELECT/DML to gym_app on all public tables, so explicitly
-- revoke every privilege on platform-owned tables.

REVOKE ALL ON "coupons", "platform_ledger_entries", "platform_webhook_events" FROM "gym_app";
REVOKE ALL ON "platform_users", "platform_recovery_codes" FROM "gym_app";

-- The platform role needs DML on the new billing tables; SELECT on tenant-owned
-- tables is retained for support dashboards but never bypasses the audit trail.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "subscription_invoices", "usage_records", "platform_ledger_entries",
  "platform_webhook_events", "coupons"
  TO "gym_platform";
