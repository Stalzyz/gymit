-- Phase 2: members, membership lifecycle, attendance and device adapter tables.
-- Tenant-owned tables carry organizationId, use fail-closed FORCE RLS and composite
-- organization FKs. No business data is seeded here; plans/members are created via APIs.

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');
CREATE TYPE "MembershipPlanCategory" AS ENUM ('MEMBERSHIP', 'PT', 'SERVICE');
CREATE TYPE "MembershipPlanStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "MemberMembershipStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'FROZEN', 'EXPIRING', 'EXPIRED', 'CANCELLED');
CREATE TYPE "AttendanceMethod" AS ENUM ('QR', 'BIOMETRIC', 'MANUAL', 'STAFF');
CREATE TYPE "AttendanceDeviceStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- Members -------------------------------------------------------------------

CREATE TABLE "members" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID,
    "userId" UUID,
    "memberCode" VARCHAR(40) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254),
    "gender" VARCHAR(20),
    "dob" DATE,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" DATE NOT NULL DEFAULT CURRENT_DATE,
    "deletedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_profiles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "address" TEXT,
    "emergencyContactName" VARCHAR(160),
    "emergencyContactPhone" VARCHAR(20),
    "medicalNotes" TEXT,
    "goals" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_documents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "fileKey" VARCHAR(512) NOT NULL,
    "documentType" VARCHAR(60) NOT NULL,
    "verifiedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_notes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_notes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_tags" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_tags_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_tag_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "tagId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_tag_assignments_pkey" PRIMARY KEY ("id")
);

-- Membership catalog and lifecycle ------------------------------------------

CREATE TABLE "membership_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" "MembershipPlanCategory" NOT NULL DEFAULT 'MEMBERSHIP',
    "durationMonths" INTEGER NOT NULL,
    "status" "MembershipPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_plans_duration_positive" CHECK ("durationMonths" > 0)
);

CREATE TABLE "membership_plan_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "price" NUMERIC(14, 2) NOT NULL,
    "taxRate" NUMERIC(7, 4) NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_plan_versions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_plan_versions_version_positive" CHECK ("version" > 0)
);

CREATE TABLE "member_memberships" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "planVersionId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "expiryDate" DATE NOT NULL,
    "status" "MemberMembershipStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "paidAmount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
    "autoRenew" BOOLEAN NOT NULL DEFAULT false,
    "frozenDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_memberships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "member_memberships_dates_valid" CHECK ("expiryDate" >= "startDate")
);

CREATE TABLE "membership_freezes" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_freezes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_freezes_dates_valid" CHECK ("endDate" >= "startDate")
);

CREATE TABLE "membership_history" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "eventType" VARCHAR(60) NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "actorId" UUID NOT NULL,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "membership_history_pkey" PRIMARY KEY ("id")
);

-- Attendance and device adapter ---------------------------------------------

CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "checkIn" TIMESTAMPTZ(6) NOT NULL,
    "checkOut" TIMESTAMPTZ(6),
    "method" "AttendanceMethod" NOT NULL DEFAULT 'MANUAL',
    "createdBy" UUID NOT NULL,
    "sourceEventId" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_records_time_valid" CHECK ("checkOut" IS NULL OR "checkOut" >= "checkIn")
);

CREATE TABLE "attendance_devices" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "deviceIdentifier" VARCHAR(120) NOT NULL,
    "provider" VARCHAR(60) NOT NULL DEFAULT 'MOCK',
    "status" "AttendanceDeviceStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_devices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "device_credentials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "encryptedCredentials" TEXT NOT NULL,
    "encryptedDek" TEXT,
    "nonce" VARCHAR(64) NOT NULL,
    "authTag" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_credentials_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "biometric_mappings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "externalUserId" VARCHAR(120) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "biometric_mappings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "device_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "eventId" VARCHAR(160) NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMPTZ(6),
    "error" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendance_settings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "configurationJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_settings_pkey" PRIMARY KEY ("id")
);

-- Indexes -------------------------------------------------------------------

CREATE UNIQUE INDEX "members_organizationId_memberCode_key" ON "members"("organizationId", "memberCode");
CREATE UNIQUE INDEX "members_id_organizationId_key" ON "members"("id", "organizationId");
CREATE INDEX "members_organizationId_status_idx" ON "members"("organizationId", "status");
CREATE INDEX "members_organizationId_outletId_idx" ON "members"("organizationId", "outletId");

CREATE UNIQUE INDEX "member_profiles_organizationId_memberId_key" ON "member_profiles"("organizationId", "memberId");
CREATE UNIQUE INDEX "member_profiles_memberId_organizationId_key" ON "member_profiles"("memberId", "organizationId");
CREATE UNIQUE INDEX "member_profiles_id_organizationId_key" ON "member_profiles"("id", "organizationId");

CREATE UNIQUE INDEX "member_documents_id_organizationId_key" ON "member_documents"("id", "organizationId");
CREATE INDEX "member_documents_organizationId_memberId_idx" ON "member_documents"("organizationId", "memberId");

CREATE UNIQUE INDEX "member_notes_id_organizationId_key" ON "member_notes"("id", "organizationId");
CREATE INDEX "member_notes_organizationId_memberId_createdAt_idx" ON "member_notes"("organizationId", "memberId", "createdAt");

CREATE UNIQUE INDEX "member_tags_organizationId_name_key" ON "member_tags"("organizationId", "name");
CREATE UNIQUE INDEX "member_tags_id_organizationId_key" ON "member_tags"("id", "organizationId");

CREATE UNIQUE INDEX "member_tag_assignments_organizationId_memberId_tagId_key"
  ON "member_tag_assignments"("organizationId", "memberId", "tagId");
CREATE UNIQUE INDEX "member_tag_assignments_id_organizationId_key" ON "member_tag_assignments"("id", "organizationId");

CREATE UNIQUE INDEX "membership_plans_organizationId_name_key" ON "membership_plans"("organizationId", "name");
CREATE UNIQUE INDEX "membership_plans_id_organizationId_key" ON "membership_plans"("id", "organizationId");

CREATE UNIQUE INDEX "membership_plan_versions_organizationId_planId_version_key"
  ON "membership_plan_versions"("organizationId", "planId", "version");
CREATE UNIQUE INDEX "membership_plan_versions_id_organizationId_key" ON "membership_plan_versions"("id", "organizationId");

CREATE UNIQUE INDEX "member_memberships_id_organizationId_key" ON "member_memberships"("id", "organizationId");
CREATE INDEX "member_memberships_organizationId_status_expiryDate_idx"
  ON "member_memberships"("organizationId", "status", "expiryDate");
CREATE INDEX "member_memberships_organizationId_memberId_idx" ON "member_memberships"("organizationId", "memberId");
-- D1: one non-terminal membership per member until concurrent plans are enabled.
CREATE UNIQUE INDEX "member_memberships_one_active_per_member"
  ON "member_memberships"("organizationId", "memberId")
  WHERE "status" IN ('ACTIVE', 'FROZEN', 'EXPIRING');

CREATE UNIQUE INDEX "membership_freezes_id_organizationId_key" ON "membership_freezes"("id", "organizationId");
CREATE INDEX "membership_freezes_organizationId_membershipId_idx" ON "membership_freezes"("organizationId", "membershipId");

CREATE UNIQUE INDEX "membership_history_id_organizationId_key" ON "membership_history"("id", "organizationId");
CREATE INDEX "membership_history_organizationId_membershipId_occurredAt_idx"
  ON "membership_history"("organizationId", "membershipId", "occurredAt");

CREATE UNIQUE INDEX "attendance_records_id_organizationId_key" ON "attendance_records"("id", "organizationId");
CREATE INDEX "attendance_records_organizationId_memberId_checkIn_idx"
  ON "attendance_records"("organizationId", "memberId", "checkIn");
CREATE INDEX "attendance_records_organizationId_outletId_checkIn_idx"
  ON "attendance_records"("organizationId", "outletId", "checkIn");
-- Duplicate open check-ins must be impossible even under concurrent requests.
CREATE UNIQUE INDEX "attendance_one_open_checkin_per_member"
  ON "attendance_records"("organizationId", "memberId")
  WHERE "checkOut" IS NULL;

CREATE UNIQUE INDEX "attendance_devices_organizationId_deviceIdentifier_key"
  ON "attendance_devices"("organizationId", "deviceIdentifier");
CREATE UNIQUE INDEX "attendance_devices_id_organizationId_key" ON "attendance_devices"("id", "organizationId");

CREATE UNIQUE INDEX "device_credentials_id_organizationId_key" ON "device_credentials"("id", "organizationId");

CREATE UNIQUE INDEX "biometric_mappings_organizationId_deviceId_externalUserId_key"
  ON "biometric_mappings"("organizationId", "deviceId", "externalUserId");
CREATE UNIQUE INDEX "biometric_mappings_organizationId_deviceId_memberId_key"
  ON "biometric_mappings"("organizationId", "deviceId", "memberId");
CREATE UNIQUE INDEX "biometric_mappings_id_organizationId_key" ON "biometric_mappings"("id", "organizationId");

CREATE UNIQUE INDEX "device_events_organizationId_deviceId_eventId_key"
  ON "device_events"("organizationId", "deviceId", "eventId");
CREATE UNIQUE INDEX "device_events_id_organizationId_key" ON "device_events"("id", "organizationId");

CREATE UNIQUE INDEX "attendance_settings_organizationId_outletId_key"
  ON "attendance_settings"("organizationId", "outletId");
CREATE UNIQUE INDEX "attendance_settings_id_organizationId_key" ON "attendance_settings"("id", "organizationId");

-- Foreign keys ---------------------------------------------------------------

ALTER TABLE "members" ADD CONSTRAINT "members_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "members" ADD CONSTRAINT "members_outletId_organizationId_fkey"
  FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "members" ADD CONSTRAINT "members_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "member_profiles" ADD CONSTRAINT "member_profiles_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_documents" ADD CONSTRAINT "member_documents_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_notes" ADD CONSTRAINT "member_notes_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_notes" ADD CONSTRAINT "member_notes_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_tags" ADD CONSTRAINT "member_tags_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_tag_assignments" ADD CONSTRAINT "member_tag_assignments_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_tag_assignments" ADD CONSTRAINT "member_tag_assignments_tagId_organizationId_fkey"
  FOREIGN KEY ("tagId", "organizationId") REFERENCES "member_tags"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "membership_plan_versions" ADD CONSTRAINT "membership_plan_versions_planId_organizationId_fkey"
  FOREIGN KEY ("planId", "organizationId") REFERENCES "membership_plans"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_memberships" ADD CONSTRAINT "member_memberships_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_memberships" ADD CONSTRAINT "member_memberships_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_memberships" ADD CONSTRAINT "member_memberships_planId_organizationId_fkey"
  FOREIGN KEY ("planId", "organizationId") REFERENCES "membership_plans"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "member_memberships" ADD CONSTRAINT "member_memberships_planVersionId_organizationId_fkey"
  FOREIGN KEY ("planVersionId", "organizationId") REFERENCES "membership_plan_versions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "membership_freezes" ADD CONSTRAINT "membership_freezes_membershipId_organizationId_fkey"
  FOREIGN KEY ("membershipId", "organizationId") REFERENCES "member_memberships"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_freezes" ADD CONSTRAINT "membership_freezes_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "membership_history" ADD CONSTRAINT "membership_history_membershipId_organizationId_fkey"
  FOREIGN KEY ("membershipId", "organizationId") REFERENCES "member_memberships"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "membership_history" ADD CONSTRAINT "membership_history_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_outletId_organizationId_fkey"
  FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_devices" ADD CONSTRAINT "attendance_devices_outletId_organizationId_fkey"
  FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "device_credentials" ADD CONSTRAINT "device_credentials_deviceId_organizationId_fkey"
  FOREIGN KEY ("deviceId", "organizationId") REFERENCES "attendance_devices"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "biometric_mappings" ADD CONSTRAINT "biometric_mappings_deviceId_organizationId_fkey"
  FOREIGN KEY ("deviceId", "organizationId") REFERENCES "attendance_devices"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "biometric_mappings" ADD CONSTRAINT "biometric_mappings_memberId_organizationId_fkey"
  FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "device_events" ADD CONSTRAINT "device_events_deviceId_organizationId_fkey"
  FOREIGN KEY ("deviceId", "organizationId") REFERENCES "attendance_devices"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_outletId_organizationId_fkey"
  FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail-closed RLS on every tenant-owned Phase 2 table.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'members', 'member_profiles', 'member_documents', 'member_notes', 'member_tags',
    'member_tag_assignments', 'membership_plans', 'membership_plan_versions',
    'member_memberships', 'membership_freezes', 'membership_history',
    'attendance_records', 'attendance_devices', 'device_credentials',
    'biometric_mappings', 'device_events', 'attendance_settings'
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
  "members", "member_profiles", "member_documents", "member_notes", "member_tags",
  "member_tag_assignments", "membership_plans", "membership_plan_versions",
  "member_memberships", "membership_freezes", "membership_history",
  "attendance_records", "attendance_devices", "device_credentials",
  "biometric_mappings", "device_events", "attendance_settings"
  TO "gym_app";
GRANT SELECT ON
  "members", "member_profiles", "member_documents", "member_notes", "member_tags",
  "member_tag_assignments", "membership_plans", "membership_plan_versions",
  "member_memberships", "membership_freezes", "membership_history",
  "attendance_records", "attendance_devices", "device_credentials",
  "biometric_mappings", "device_events", "attendance_settings"
  TO "gym_platform";
