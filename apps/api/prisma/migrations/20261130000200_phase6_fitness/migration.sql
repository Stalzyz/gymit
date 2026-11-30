-- Phase 6: fitness operations (trainers, plans, measurements and classes).
-- Tenant-owned tables use the same FORCE RLS + composite-FK backstop as earlier phases.

CREATE TYPE "StaffType" AS ENUM ('TRAINER', 'RECEPTIONIST', 'SALES', 'ACCOUNTANT', 'OTHER');
CREATE TYPE "TrainerStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "TrainerSessionStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');
CREATE TYPE "PlanAssignmentStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');
CREATE TYPE "MealType" AS ENUM ('BREAKFAST', 'LUNCH', 'DINNER', 'SNACK');
CREATE TYPE "ClassScheduleStatus" AS ENUM ('ACTIVE', 'CANCELLED');
CREATE TYPE "ClassBookingStatus" AS ENUM ('BOOKED', 'WAITLISTED', 'CANCELLED', 'ATTENDED');
CREATE TYPE "WaitlistStatus" AS ENUM ('ACTIVE', 'PROMOTED', 'CANCELLED');

CREATE TABLE "staff_profiles" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "organizationUserId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "staffType" "StaffType" NOT NULL DEFAULT 'TRAINER',
    "salaryPaise" INTEGER,
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "staff_profiles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "trainers" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "staffProfileId" UUID NOT NULL,
    "specialization" VARCHAR(160),
    "bio" TEXT,
    "certifications" JSONB NOT NULL DEFAULT '[]',
    "status" "TrainerStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "trainers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "trainer_availability" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "trainerId" UUID NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" VARCHAR(5) NOT NULL,
    "endTime" VARCHAR(5) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trainer_availability_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "trainer_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "trainerId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMPTZ(6),
    "status" "PlanAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "trainer_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "trainer_sessions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "trainerId" UUID NOT NULL,
    "memberId" UUID,
    "outletId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "status" "TrainerSessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "trainer_sessions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exercises" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "muscleGroup" VARCHAR(80),
    "equipment" VARCHAR(80),
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "exercises_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workout_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "workout_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workout_plan_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "dayIndex" INTEGER NOT NULL,
    "sets" INTEGER,
    "reps" INTEGER,
    "restSeconds" INTEGER,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workout_plan_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "diet_plans" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "diet_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "diet_meals" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "mealType" "MealType" NOT NULL,
    "foodsJson" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "diet_meals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_workout_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "assignedBy" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "status" "PlanAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "member_workout_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_diet_assignments" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "assignedBy" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "status" "PlanAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "member_diet_assignments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "member_measurements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "measuredAt" TIMESTAMPTZ(6) NOT NULL,
    "weightKg" DECIMAL(8,2),
    "bodyFatPct" DECIMAL(6,2),
    "bmi" DECIMAL(6,2),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "member_measurements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "class_schedules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "trainerId" UUID,
    "title" VARCHAR(160) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "startAt" TIMESTAMPTZ(6) NOT NULL,
    "endAt" TIMESTAMPTZ(6) NOT NULL,
    "recurrenceRule" VARCHAR(200),
    "status" "ClassScheduleStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "class_schedules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "class_bookings" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "status" "ClassBookingStatus" NOT NULL DEFAULT 'BOOKED',
    "bookedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "class_bookings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "class_waitlists" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "class_waitlists_pkey" PRIMARY KEY ("id")
);

-- Explicit short index names keep every identifier below PostgreSQL's 63-byte limit.
CREATE INDEX "staff_profile_org_type_idx" ON "staff_profiles"("organizationId", "staffType");
CREATE UNIQUE INDEX "staff_profile_org_user_outlet_key" ON "staff_profiles"("organizationId", "organizationUserId", "outletId");
CREATE UNIQUE INDEX "staff_profiles_id_organizationId_key" ON "staff_profiles"("id", "organizationId");

CREATE INDEX "trainer_org_status_idx" ON "trainers"("organizationId", "status");
CREATE UNIQUE INDEX "trainer_org_staff_profile_key" ON "trainers"("organizationId", "staffProfileId");
CREATE UNIQUE INDEX "trainer_staff_profile_unique_key" ON "trainers"("staffProfileId", "organizationId");
CREATE UNIQUE INDEX "trainers_id_organizationId_key" ON "trainers"("id", "organizationId");

CREATE UNIQUE INDEX "trainer_availability_slot_key" ON "trainer_availability"("organizationId", "trainerId", "dayOfWeek", "startTime");
CREATE UNIQUE INDEX "trainer_availability_id_organizationId_key" ON "trainer_availability"("id", "organizationId");

CREATE INDEX "trainer_assignment_member_idx" ON "trainer_assignments"("organizationId", "memberId", "status");
CREATE UNIQUE INDEX "trainer_member_assignment_key" ON "trainer_assignments"("organizationId", "trainerId", "memberId");
CREATE UNIQUE INDEX "trainer_assignments_id_organizationId_key" ON "trainer_assignments"("id", "organizationId");

CREATE INDEX "trainer_session_trainer_time_idx" ON "trainer_sessions"("organizationId", "trainerId", "scheduledAt");
CREATE INDEX "trainer_session_org_time_idx" ON "trainer_sessions"("organizationId", "status", "scheduledAt");
CREATE UNIQUE INDEX "trainer_sessions_id_organizationId_key" ON "trainer_sessions"("id", "organizationId");

CREATE UNIQUE INDEX "fitness_exercise_org_name_key" ON "exercises"("organizationId", "name");
CREATE UNIQUE INDEX "exercises_id_organizationId_key" ON "exercises"("id", "organizationId");

CREATE UNIQUE INDEX "workout_plan_org_name_key" ON "workout_plans"("organizationId", "name");
CREATE UNIQUE INDEX "workout_plans_id_organizationId_key" ON "workout_plans"("id", "organizationId");
CREATE UNIQUE INDEX "workout_plan_item_key" ON "workout_plan_items"("organizationId", "planId", "dayIndex", "exerciseId");
CREATE UNIQUE INDEX "workout_plan_items_id_organizationId_key" ON "workout_plan_items"("id", "organizationId");

CREATE UNIQUE INDEX "diet_plan_org_name_key" ON "diet_plans"("organizationId", "name");
CREATE UNIQUE INDEX "diet_plans_id_organizationId_key" ON "diet_plans"("id", "organizationId");
CREATE UNIQUE INDEX "diet_plan_meal_key" ON "diet_meals"("organizationId", "planId", "mealType");
CREATE UNIQUE INDEX "diet_meals_id_organizationId_key" ON "diet_meals"("id", "organizationId");

CREATE UNIQUE INDEX "member_workout_plan_key" ON "member_workout_assignments"("organizationId", "memberId", "planId");
CREATE INDEX "workout_assignment_status_idx" ON "member_workout_assignments"("organizationId", "status");
CREATE UNIQUE INDEX "member_workout_assignments_id_organizationId_key" ON "member_workout_assignments"("id", "organizationId");

CREATE UNIQUE INDEX "member_diet_plan_key" ON "member_diet_assignments"("organizationId", "memberId", "planId");
CREATE INDEX "diet_assignment_status_idx" ON "member_diet_assignments"("organizationId", "status");
CREATE UNIQUE INDEX "member_diet_assignments_id_organizationId_key" ON "member_diet_assignments"("id", "organizationId");

CREATE INDEX "member_measurement_member_time_idx" ON "member_measurements"("organizationId", "memberId", "measuredAt");
CREATE UNIQUE INDEX "member_measurements_id_organizationId_key" ON "member_measurements"("id", "organizationId");

CREATE INDEX "class_schedule_org_time_idx" ON "class_schedules"("organizationId", "startAt", "status");
CREATE UNIQUE INDEX "class_schedules_id_organizationId_key" ON "class_schedules"("id", "organizationId");
CREATE INDEX "class_booking_schedule_status_idx" ON "class_bookings"("organizationId", "scheduleId", "status");
CREATE UNIQUE INDEX "class_booking_member_key" ON "class_bookings"("organizationId", "scheduleId", "memberId");
CREATE UNIQUE INDEX "class_bookings_id_organizationId_key" ON "class_bookings"("id", "organizationId");
CREATE UNIQUE INDEX "class_waitlist_member_key" ON "class_waitlists"("organizationId", "scheduleId", "memberId");
CREATE UNIQUE INDEX "class_waitlist_position_key" ON "class_waitlists"("organizationId", "scheduleId", "position");
CREATE UNIQUE INDEX "class_waitlists_id_organizationId_key" ON "class_waitlists"("id", "organizationId");

-- Composite tenant FKs: a child can never point at a parent from another org.
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_organizationUserId_organizationId_fkey" FOREIGN KEY ("organizationUserId", "organizationId") REFERENCES "organization_users"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "staff_profiles" ADD CONSTRAINT "staff_profiles_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trainers" ADD CONSTRAINT "trainers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trainers" ADD CONSTRAINT "trainers_staffProfileId_organizationId_fkey" FOREIGN KEY ("staffProfileId", "organizationId") REFERENCES "staff_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trainer_availability" ADD CONSTRAINT "trainer_availability_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trainer_availability" ADD CONSTRAINT "trainer_availability_trainerId_organizationId_fkey" FOREIGN KEY ("trainerId", "organizationId") REFERENCES "trainers"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_trainerId_organizationId_fkey" FOREIGN KEY ("trainerId", "organizationId") REFERENCES "trainers"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trainer_assignments" ADD CONSTRAINT "trainer_assignments_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trainer_sessions" ADD CONSTRAINT "trainer_sessions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trainer_sessions" ADD CONSTRAINT "trainer_sessions_trainerId_organizationId_fkey" FOREIGN KEY ("trainerId", "organizationId") REFERENCES "trainers"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "trainer_sessions" ADD CONSTRAINT "trainer_sessions_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "trainer_sessions" ADD CONSTRAINT "trainer_sessions_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "exercises" ADD CONSTRAINT "exercises_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_plan_items" ADD CONSTRAINT "workout_plan_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_plan_items" ADD CONSTRAINT "workout_plan_items_planId_organizationId_fkey" FOREIGN KEY ("planId", "organizationId") REFERENCES "workout_plans"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_plan_items" ADD CONSTRAINT "workout_plan_items_exerciseId_organizationId_fkey" FOREIGN KEY ("exerciseId", "organizationId") REFERENCES "exercises"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "diet_plans" ADD CONSTRAINT "diet_plans_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "diet_meals" ADD CONSTRAINT "diet_meals_planId_organizationId_fkey" FOREIGN KEY ("planId", "organizationId") REFERENCES "diet_plans"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_workout_assignments" ADD CONSTRAINT "member_workout_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_workout_assignments" ADD CONSTRAINT "member_workout_assignments_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_workout_assignments" ADD CONSTRAINT "member_workout_assignments_planId_organizationId_fkey" FOREIGN KEY ("planId", "organizationId") REFERENCES "workout_plans"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_diet_assignments" ADD CONSTRAINT "member_diet_assignments_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_diet_assignments" ADD CONSTRAINT "member_diet_assignments_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_diet_assignments" ADD CONSTRAINT "member_diet_assignments_planId_organizationId_fkey" FOREIGN KEY ("planId", "organizationId") REFERENCES "diet_plans"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_measurements" ADD CONSTRAINT "member_measurements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_measurements" ADD CONSTRAINT "member_measurements_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_outletId_organizationId_fkey" FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_trainerId_organizationId_fkey" FOREIGN KEY ("trainerId", "organizationId") REFERENCES "trainers"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_scheduleId_organizationId_fkey" FOREIGN KEY ("scheduleId", "organizationId") REFERENCES "class_schedules"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_bookings" ADD CONSTRAINT "class_bookings_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "class_waitlists" ADD CONSTRAINT "class_waitlists_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_waitlists" ADD CONSTRAINT "class_waitlists_scheduleId_organizationId_fkey" FOREIGN KEY ("scheduleId", "organizationId") REFERENCES "class_schedules"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_waitlists" ADD CONSTRAINT "class_waitlists_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trainer_availability" ADD CONSTRAINT "trainer_availability_time_valid" CHECK ("dayOfWeek" BETWEEN 0 AND 6 AND "endTime" > "startTime");
ALTER TABLE "trainer_sessions" ADD CONSTRAINT "trainer_session_duration_valid" CHECK ("durationMinutes" BETWEEN 15 AND 480);
ALTER TABLE "workout_plan_items" ADD CONSTRAINT "workout_plan_item_values_valid" CHECK ("dayIndex" BETWEEN 0 AND 6 AND ("sets" IS NULL OR "sets" > 0) AND ("reps" IS NULL OR "reps" > 0));
ALTER TABLE "member_measurements" ADD CONSTRAINT "member_measurement_values_valid" CHECK (("weightKg" IS NULL OR "weightKg" >= 0) AND ("bodyFatPct" IS NULL OR "bodyFatPct" >= 0) AND ("bmi" IS NULL OR "bmi" >= 0));
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedule_capacity_positive" CHECK ("capacity" > 0);
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedule_time_valid" CHECK ("endAt" > "startAt");
ALTER TABLE "class_waitlists" ADD CONSTRAINT "class_waitlist_position_positive" CHECK ("position" > 0);

-- Fail-closed RLS on every tenant-owned Phase 6 table.
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'staff_profiles', 'trainers', 'trainer_availability', 'trainer_assignments',
    'trainer_sessions', 'exercises', 'workout_plans', 'workout_plan_items',
    'diet_plans', 'diet_meals', 'member_workout_assignments', 'member_diet_assignments',
    'member_measurements', 'class_schedules', 'class_bookings', 'class_waitlists'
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
  "staff_profiles", "trainers", "trainer_availability", "trainer_assignments",
  "trainer_sessions", "exercises", "workout_plans", "workout_plan_items",
  "diet_plans", "diet_meals", "member_workout_assignments", "member_diet_assignments",
  "member_measurements", "class_schedules", "class_bookings", "class_waitlists"
  TO "gym_app";
GRANT SELECT ON
  "staff_profiles", "trainers", "trainer_availability", "trainer_assignments",
  "trainer_sessions", "exercises", "workout_plans", "workout_plan_items",
  "diet_plans", "diet_meals", "member_workout_assignments", "member_diet_assignments",
  "member_measurements", "class_schedules", "class_bookings", "class_waitlists"
  TO "gym_platform";
