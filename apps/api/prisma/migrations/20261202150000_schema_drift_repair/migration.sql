-- Repair schema drift discovered by the live Phase 2/3/4 smoke suites.
--
-- These objects were added to the Prisma schema but never had a migration:
--   * invoices.dueAmount (invoices could not be created at all)
--   * payments.outletId
--   * member_workouts / member_exercises (fitness logging)
--
-- Tenant tables get the same FORCE RLS policy and grants as every other
-- organization-owned table so a missed migration cannot become a cross-tenant
-- read/write hole.

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN "dueAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "outletId" UUID;

-- CreateTable
CREATE TABLE "member_workouts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "workoutDate" TIMESTAMPTZ(6) NOT NULL,
    "durationMinutes" INTEGER,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_workouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_exercises" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workoutId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "exerciseId" UUID NOT NULL,
    "sets" INTEGER,
    "reps" INTEGER,
    "weightKg" DECIMAL(8, 2),
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_exercises_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "member_workout_member_time_idx" ON "member_workouts"("organizationId", "memberId", "workoutDate");

-- CreateIndex
CREATE UNIQUE INDEX "member_workouts_id_organizationId_key" ON "member_workouts"("id", "organizationId");

-- CreateIndex
CREATE INDEX "member_exercise_workout_exercise_idx" ON "member_exercises"("organizationId", "workoutId", "exerciseId");

-- CreateIndex
CREATE UNIQUE INDEX "member_exercises_id_organizationId_key" ON "member_exercises"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "member_workouts" ADD CONSTRAINT "member_workouts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_workouts" ADD CONSTRAINT "member_workouts_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_exercises" ADD CONSTRAINT "member_exercises_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_exercises" ADD CONSTRAINT "member_exercises_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_exercises" ADD CONSTRAINT "member_exercises_workoutId_organizationId_fkey" FOREIGN KEY ("workoutId", "organizationId") REFERENCES "member_workouts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_exercises" ADD CONSTRAINT "member_exercises_exerciseId_organizationId_fkey" FOREIGN KEY ("exerciseId", "organizationId") REFERENCES "exercises"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_workouts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_workouts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "member_workouts_tenant_isolation"
    ON "member_workouts"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

ALTER TABLE "member_exercises" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_exercises" FORCE ROW LEVEL SECURITY;
CREATE POLICY "member_exercises_tenant_isolation"
    ON "member_exercises"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "member_workouts" TO "gym_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON "member_exercises" TO "gym_app";
GRANT SELECT ON "member_workouts" TO "gym_platform";
GRANT SELECT ON "member_exercises" TO "gym_platform";
