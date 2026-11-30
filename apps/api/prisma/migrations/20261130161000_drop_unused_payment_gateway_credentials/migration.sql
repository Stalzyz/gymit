-- R6: the per-tenant payment credential columns were reserved but never read,
-- written or exposed by any runtime or API path (0 rows, 0 populated values).
-- Keep the table itself: its FORCE RLS policy, composite uniqueness, FKs and
-- grant list are relied upon by schema-isolation and payments integration tests.
-- Razorpay credentials come only from platform environment configuration.
ALTER TABLE "payment_gateway_accounts"
  DROP COLUMN IF EXISTS "keyIdEncrypted",
  DROP COLUMN IF EXISTS "secretEncrypted",
  DROP COLUMN IF EXISTS "webhookSecretEncrypted";

COMMENT ON TABLE "payment_gateway_accounts" IS
  'Reserved for a future paid per-org gateway feature; unused; Razorpay credentials come only from platform env.';
