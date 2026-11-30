-- Phase 10: replace SMS OTP with email OTP (primary), optional WhatsApp OTP
-- and Google sign-in. Additive columns only; the legacy unique phone is kept.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "whatsappNumber" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "whatsappVerifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "googleSubject" VARCHAR(254);

ALTER TABLE "members"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "whatsappNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappVerifiedAt" TIMESTAMPTZ(6);

ALTER TABLE "platform_users"
  ADD COLUMN IF NOT EXISTS "emailVerifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "whatsappNumber" VARCHAR(20),
  ADD COLUMN IF NOT EXISTS "whatsappVerifiedAt" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "googleSubject" VARCHAR(254);

-- Existing accounts predate mandatory email verification and remain trusted.
-- Newly registered accounts are created without a timestamp and must verify.
-- Prisma maps these fields to camelCase columns (see schema.prisma), so the
-- column is "emailVerifiedAt", not email_verified_at.
UPDATE "users" SET "emailVerifiedAt" = NOW() WHERE "emailVerifiedAt" IS NULL;
UPDATE "members" SET "emailVerifiedAt" = NOW() WHERE "emailVerifiedAt" IS NULL;
UPDATE "platform_users" SET "emailVerifiedAt" = NOW() WHERE "emailVerifiedAt" IS NULL;

-- One linked Google identity per identity table. No other uniqueness is added.
CREATE UNIQUE INDEX IF NOT EXISTS "users_googleSubject_key" ON "users"("googleSubject");
CREATE UNIQUE INDEX IF NOT EXISTS "platform_users_googleSubject_key" ON "platform_users"("googleSubject");
