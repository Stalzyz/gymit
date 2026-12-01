CREATE TABLE "member_health_questionnaires" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "answers" JSONB NOT NULL,
    "riskFlag" BOOLEAN NOT NULL DEFAULT false,
    "consentedAt" TIMESTAMPTZ(6) NOT NULL,
    "submittedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "member_health_questionnaires_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "member_health_questionnaires_id_organizationId_key"
    ON "member_health_questionnaires" ("id", "organizationId");
CREATE INDEX "member_health_questionnaire_member_idx"
    ON "member_health_questionnaires" ("organizationId", "memberId", "submittedAt");
CREATE INDEX "member_health_questionnaire_risk_idx"
    ON "member_health_questionnaires" ("organizationId", "riskFlag", "submittedAt");

ALTER TABLE "member_health_questionnaires"
    ADD CONSTRAINT "member_health_questionnaires_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_health_questionnaires"
    ADD CONSTRAINT "member_health_questionnaires_memberId_organizationId_fkey"
    FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "member_health_questionnaires"
    ADD CONSTRAINT "member_health_questionnaires_reviewedBy_fkey"
    FOREIGN KEY ("reviewedBy") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "member_health_questionnaires" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_health_questionnaires" FORCE ROW LEVEL SECURITY;
CREATE POLICY "member_health_questionnaires_tenant_isolation"
    ON "member_health_questionnaires"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "member_health_questionnaires" TO "gym_app";
GRANT SELECT ON "member_health_questionnaires" TO "gym_platform";
