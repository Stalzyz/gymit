-- Phase 1: auth/bootstrap, organization roles, invitations and platform MFA recovery codes.
-- Hand-written additions mirror Prisma's DDL; the hand-written composite FKs from
-- Phase 0 are intentionally left in place (Prisma cannot represent all of them).

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- CreateTable
CREATE TABLE "platform_recovery_codes" (
    "id" UUID NOT NULL,
    "platformUserId" UUID NOT NULL,
    "codeHash" VARCHAR(64) NOT NULL,
    "usedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "organization_user_roles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "organizationUserId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "roleId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedByUserId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "platform_recovery_codes_codeHash_key" ON "platform_recovery_codes"("codeHash");
CREATE INDEX "platform_recovery_codes_platformUserId_idx" ON "platform_recovery_codes"("platformUserId");

CREATE INDEX "organization_user_roles_organizationId_roleId_idx" ON "organization_user_roles"("organizationId", "roleId");
CREATE UNIQUE INDEX "organization_user_roles_organizationUserId_roleId_key" ON "organization_user_roles"("organizationUserId", "roleId");
CREATE UNIQUE INDEX "organization_user_roles_id_organizationId_key" ON "organization_user_roles"("id", "organizationId");

CREATE UNIQUE INDEX "invitations_tokenHash_key" ON "invitations"("tokenHash");
CREATE INDEX "invitations_organizationId_email_idx" ON "invitations"("organizationId", "email");
CREATE INDEX "invitations_organizationId_status_idx" ON "invitations"("organizationId", "status");
CREATE UNIQUE INDEX "invitations_id_organizationId_key" ON "invitations"("id", "organizationId");

-- One live invitation per email per organization. Revoke/resend is an explicit update.
CREATE UNIQUE INDEX "invitations_one_pending_per_email_org"
  ON "invitations" ("organizationId", lower("email"))
  WHERE "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "platform_recovery_codes" ADD CONSTRAINT "platform_recovery_codes_platformUserId_fkey"
  FOREIGN KEY ("platformUserId") REFERENCES "platform_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "organization_user_roles" ADD CONSTRAINT "organization_user_roles_organizationUserId_organizationId_fkey"
  FOREIGN KEY ("organizationUserId", "organizationId") REFERENCES "organization_users"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "organization_user_roles" ADD CONSTRAINT "organization_user_roles_roleId_organizationId_fkey"
  FOREIGN KEY ("roleId", "organizationId") REFERENCES "roles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_roleId_organizationId_fkey"
  FOREIGN KEY ("roleId", "organizationId") REFERENCES "roles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invitedByUserId_fkey"
  FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- New tenant-owned tables get the same fail-closed RLS policy as Phase 0.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY['organization_user_roles', 'invitations']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid)',
      tenant_table || '_tenant_isolation', tenant_table
    );
  END LOOP;
END $$;

-- Platform audit rows (organizationId IS NULL) must never be visible to a tenant
-- session. Only a platform-admin context may read or write them.
DROP POLICY "audit_logs_tenant_isolation" ON "audit_logs";
CREATE POLICY "audit_logs_tenant_isolation" ON "audit_logs"
  USING (
    (
      "organizationId" IS NULL
      AND NULLIF(current_setting('app.is_platform_admin', true), '') = 'true'
    )
    OR "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  )
  WITH CHECK (
    (
      "organizationId" IS NULL
      AND NULLIF(current_setting('app.is_platform_admin', true), '') = 'true'
    )
    OR "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  );

-- Explicit grants keep the migration self-contained on a fresh database.
GRANT SELECT, INSERT, UPDATE, DELETE ON "platform_recovery_codes", "organization_user_roles", "invitations" TO "gym_app";
GRANT SELECT ON "platform_recovery_codes", "organization_user_roles", "invitations" TO "gym_platform";
