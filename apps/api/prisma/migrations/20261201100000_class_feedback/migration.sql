CREATE TYPE "ClassFeedbackStatus" AS ENUM ('PUBLISHED', 'HIDDEN');

CREATE TABLE "class_feedback" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "scheduleId" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "status" "ClassFeedbackStatus" NOT NULL DEFAULT 'PUBLISHED',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "class_feedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "class_feedback_booking_key"
    ON "class_feedback" ("bookingId", "organizationId");
CREATE UNIQUE INDEX "class_feedback_id_organizationId_key"
    ON "class_feedback" ("id", "organizationId");
CREATE INDEX "class_feedback_schedule_idx"
    ON "class_feedback" ("organizationId", "scheduleId", "status", "createdAt");

ALTER TABLE "class_feedback"
    ADD CONSTRAINT "class_feedback_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_feedback"
    ADD CONSTRAINT "class_feedback_scheduleId_organizationId_fkey"
    FOREIGN KEY ("scheduleId", "organizationId") REFERENCES "class_schedules"("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_feedback"
    ADD CONSTRAINT "class_feedback_bookingId_organizationId_fkey"
    FOREIGN KEY ("bookingId", "organizationId") REFERENCES "class_bookings"("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_feedback"
    ADD CONSTRAINT "class_feedback_memberId_organizationId_fkey"
    FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_feedback"
    ADD CONSTRAINT "class_feedback_rating_valid"
    CHECK ("rating" BETWEEN 1 AND 5);

ALTER TABLE "class_feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "class_feedback" FORCE ROW LEVEL SECURITY;
CREATE POLICY "class_feedback_tenant_isolation"
    ON "class_feedback"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "class_feedback" TO "gym_app";
GRANT SELECT ON "class_feedback" TO "gym_platform";
