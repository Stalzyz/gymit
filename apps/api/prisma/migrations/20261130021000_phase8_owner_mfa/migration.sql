-- Phase 8: optional MFA for gym owners/staff. Platform Super Admin MFA is
-- enforced separately and remains mandatory.

ALTER TABLE "users"
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecretEncrypted" TEXT;

CREATE TABLE "user_recovery_codes" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_recovery_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_recovery_codes_codeHash_key" ON "user_recovery_codes"("codeHash");
CREATE INDEX "user_recovery_codes_userId_idx" ON "user_recovery_codes"("userId");

ALTER TABLE "user_recovery_codes" ADD CONSTRAINT "user_recovery_codes_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Global identity rows are written by the tenant application role, never by
-- gym_platform, and are never exposed through a tenant-owned RLS policy.
GRANT SELECT, INSERT, UPDATE, DELETE ON "user_recovery_codes" TO "gym_app";
REVOKE INSERT, UPDATE, DELETE ON "user_recovery_codes" FROM "gym_platform";
