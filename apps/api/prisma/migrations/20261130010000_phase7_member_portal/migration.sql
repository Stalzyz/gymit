-- Phase 7: member self-service. Tenant-owned tables use the same FORCE RLS,
-- composite-FK and role-grant backstops as Phases 2-6. Member credentials and
-- sessions remain in httpOnly cookies / Redis; only durable self-service state
-- is stored here.

CREATE TYPE "MemberInvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');
CREATE TYPE "MemberDeviceStatus" AS ENUM ('ACTIVE', 'REVOKED');
CREATE TYPE "MemberSupportStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');
CREATE TYPE "MemberReferralStatus" AS ENUM ('PENDING', 'CONVERTED', 'EXPIRED');

-- A portal identity maps to exactly one member record. NULL columns remain
-- non-conflicting in PostgreSQL unique indexes.
CREATE UNIQUE INDEX "members_userId_key" ON "members"("userId");
CREATE UNIQUE INDEX "members_organizationId_userId_key" ON "members"("organizationId", "userId");

CREATE TABLE "member_invitations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "status" "MemberInvitationStatus" NOT NULL DEFAULT 'PENDING',
    "invitedByUserId" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_devices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "platform" VARCHAR(20) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "status" "MemberDeviceStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_devices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_support_requests" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "message" TEXT NOT NULL,
    "status" "MemberSupportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_support_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_referrals" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "invitedEmail" VARCHAR(254),
    "status" "MemberReferralStatus" NOT NULL DEFAULT 'PENDING',
    "convertedMemberId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_referrals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "member_invitations_tokenHash_key" ON "member_invitations"("tokenHash");
CREATE UNIQUE INDEX "member_invitations_id_organizationId_key" ON "member_invitations"("id", "organizationId");
CREATE UNIQUE INDEX "member_invitation_member_token_key" ON "member_invitations"("organizationId", "memberId", "tokenHash");
CREATE INDEX "member_invitation_member_status_idx" ON "member_invitations"("organizationId", "memberId", "status");

CREATE UNIQUE INDEX "member_device_token_hash_key" ON "member_devices"("tokenHash");
CREATE UNIQUE INDEX "member_devices_id_organizationId_key" ON "member_devices"("id", "organizationId");
CREATE INDEX "member_device_member_status_idx" ON "member_devices"("organizationId", "memberId", "status");

CREATE UNIQUE INDEX "member_support_requests_id_organizationId_key" ON "member_support_requests"("id", "organizationId");
CREATE INDEX "member_support_member_created_idx" ON "member_support_requests"("organizationId", "memberId", "createdAt");

CREATE UNIQUE INDEX "member_referral_org_code_key" ON "member_referrals"("organizationId", "code");
CREATE UNIQUE INDEX "member_referrals_id_organizationId_key" ON "member_referrals"("id", "organizationId");
CREATE INDEX "member_referral_member_created_idx" ON "member_referrals"("organizationId", "memberId", "createdAt");

ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_invitations" ADD CONSTRAINT "member_invitations_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_devices" ADD CONSTRAINT "member_devices_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_devices" ADD CONSTRAINT "member_devices_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_support_requests" ADD CONSTRAINT "member_support_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_support_requests" ADD CONSTRAINT "member_support_requests_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_referrals" ADD CONSTRAINT "member_referrals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_referrals" ADD CONSTRAINT "member_referrals_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_referrals" ADD CONSTRAINT "member_referrals_convertedMemberId_organizationId_fkey" FOREIGN KEY ("convertedMemberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail-closed RLS on every tenant-owned Phase 7 table.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'member_invitations', 'member_devices', 'member_support_requests',
    'member_referrals'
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
  "member_invitations", "member_devices", "member_support_requests", "member_referrals"
  TO "gym_app";
GRANT SELECT ON
  "member_invitations", "member_devices", "member_support_requests", "member_referrals"
  TO "gym_platform";
