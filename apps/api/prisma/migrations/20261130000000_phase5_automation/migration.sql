-- Phase 5: automation. Workflow graphs are versioned data, never executable
-- code. Every row is tenant-owned, fail-closed under FORCE RLS and tied to an
-- org-scoped parent. No default workflow or other demo record is seeded here;
-- defaults are materialised per organization by the application service.

-- CreateEnum
CREATE TYPE "AutomationWorkflowStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED');
CREATE TYPE "AutomationExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'WAITING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "AutomationStepStatus" AS ENUM ('PENDING', 'RUNNING', 'WAITING', 'SUCCEEDED', 'FAILED', 'SKIPPED');
CREATE TYPE "AutomationScheduleStatus" AS ENUM ('ACTIVE', 'PAUSED');
CREATE TYPE "AutomationEventStatus" AS ENUM ('PENDING', 'PROCESSED', 'FAILED');
CREATE TYPE "AutomationDlqStatus" AS ENUM ('OPEN', 'RETRIED', 'RESOLVED');
CREATE TYPE "AutomationPaymentLinkStatus" AS ENUM ('ACTIVE', 'PAID', 'EXPIRED', 'CANCELLED');

-- CreateTable
CREATE TABLE "automation_workflows" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "status" "AutomationWorkflowStatus" NOT NULL DEFAULT 'DRAFT',
    "triggerType" VARCHAR(120) NOT NULL,
    "triggerConfig" JSONB,
    "currentVersionId" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" UUID NOT NULL,
    "updatedBy" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "automation_workflows_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_workflow_versions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "definitionJson" JSONB NOT NULL,
    "validatedAt" TIMESTAMPTZ(6),
    "publishedAt" TIMESTAMPTZ(6),
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "automation_workflow_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "eventType" VARCHAR(120) NOT NULL,
    "entityId" UUID,
    "payload" JSONB NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "status" "AutomationEventStatus" NOT NULL DEFAULT 'PENDING',
    "processedAt" TIMESTAMPTZ(6),
    "errorCode" VARCHAR(80),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "automation_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_executions" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "eventId" UUID,
    "triggerType" VARCHAR(120) NOT NULL,
    "status" "AutomationExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "contextJson" JSONB NOT NULL,
    "errorCode" VARCHAR(80),
    "error" TEXT,
    "deadlineAt" TIMESTAMPTZ(6) NOT NULL,
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "automation_executions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_execution_steps" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "executionId" UUID NOT NULL,
    "nodeId" VARCHAR(80) NOT NULL,
    "nodeType" VARCHAR(40) NOT NULL,
    "status" "AutomationStepStatus" NOT NULL DEFAULT 'PENDING',
    "inputJson" JSONB,
    "outputJson" JSONB,
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" VARCHAR(240) NOT NULL,
    "errorCode" VARCHAR(80),
    "error" TEXT,
    "dueAt" TIMESTAMPTZ(6),
    "startedAt" TIMESTAMPTZ(6),
    "completedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "automation_execution_steps_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_execution_logs" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "executionId" UUID NOT NULL,
    "stepId" UUID,
    "level" VARCHAR(10) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "detailsJson" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "automation_execution_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_schedules" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "rrule" VARCHAR(200) NOT NULL,
    "nextRunAt" TIMESTAMPTZ(6) NOT NULL,
    "lastRunAt" TIMESTAMPTZ(6),
    "status" "AutomationScheduleStatus" NOT NULL DEFAULT 'ACTIVE',
    "configJson" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "automation_schedules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_dlq" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "executionId" UUID NOT NULL,
    "nodeId" VARCHAR(80),
    "errorCode" VARCHAR(80),
    "error" TEXT NOT NULL,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "status" "AutomationDlqStatus" NOT NULL DEFAULT 'OPEN',
    "failedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(6),
    CONSTRAINT "automation_dlq_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_webhook_credentials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "nodeId" VARCHAR(80) NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "encryptedDek" TEXT NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "authTag" VARCHAR(64) NOT NULL,
    "keyVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "automation_webhook_credentials_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "automation_payment_links" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "executionId" UUID NOT NULL,
    "nodeId" VARCHAR(80) NOT NULL,
    "memberId" UUID NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "description" VARCHAR(200),
    "status" "AutomationPaymentLinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "automation_payment_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "automation_workflows_organizationId_name_key" ON "automation_workflows"("organizationId", "name");
CREATE UNIQUE INDEX "automation_workflows_id_organizationId_key" ON "automation_workflows"("id", "organizationId");
CREATE INDEX "automation_workflows_organizationId_status_triggerType_idx" ON "automation_workflows"("organizationId", "status", "triggerType");

CREATE UNIQUE INDEX "automation_workflow_versions_organizationId_workflowId_version_key" ON "automation_workflow_versions"("organizationId", "workflowId", "version");
CREATE UNIQUE INDEX "automation_workflow_versions_id_organizationId_key" ON "automation_workflow_versions"("id", "organizationId");

CREATE UNIQUE INDEX "automation_events_organizationId_eventId_key" ON "automation_events"("organizationId", "eventId");
CREATE UNIQUE INDEX "automation_events_id_organizationId_key" ON "automation_events"("id", "organizationId");
CREATE INDEX "automation_events_organizationId_status_createdAt_idx" ON "automation_events"("organizationId", "status", "createdAt");

CREATE UNIQUE INDEX "automation_executions_organizationId_workflowId_eventId_key" ON "automation_executions"("organizationId", "workflowId", "eventId");
CREATE UNIQUE INDEX "automation_executions_id_organizationId_key" ON "automation_executions"("id", "organizationId");
CREATE INDEX "automation_executions_organizationId_status_createdAt_idx" ON "automation_executions"("organizationId", "status", "createdAt");

CREATE UNIQUE INDEX "automation_execution_steps_organizationId_executionId_nodeId_key" ON "automation_execution_steps"("organizationId", "executionId", "nodeId");
CREATE UNIQUE INDEX "automation_execution_steps_id_organizationId_key" ON "automation_execution_steps"("id", "organizationId");
CREATE INDEX "automation_execution_steps_organizationId_status_dueAt_idx" ON "automation_execution_steps"("organizationId", "status", "dueAt");

CREATE UNIQUE INDEX "automation_execution_logs_id_organizationId_key" ON "automation_execution_logs"("id", "organizationId");
CREATE INDEX "automation_execution_logs_organizationId_executionId_createdAt_idx" ON "automation_execution_logs"("organizationId", "executionId", "createdAt");

CREATE UNIQUE INDEX "automation_schedules_organizationId_workflowId_name_key" ON "automation_schedules"("organizationId", "workflowId", "name");
CREATE UNIQUE INDEX "automation_schedules_id_organizationId_key" ON "automation_schedules"("id", "organizationId");
CREATE INDEX "automation_schedules_status_nextRunAt_idx" ON "automation_schedules"("status", "nextRunAt");

CREATE UNIQUE INDEX "automation_dlq_organizationId_executionId_nodeId_key" ON "automation_dlq"("organizationId", "executionId", "nodeId");
CREATE UNIQUE INDEX "automation_dlq_id_organizationId_key" ON "automation_dlq"("id", "organizationId");
CREATE INDEX "automation_dlq_organizationId_status_failedAt_idx" ON "automation_dlq"("organizationId", "status", "failedAt");

CREATE UNIQUE INDEX "automation_webhook_credentials_organizationId_workflowId_nodeId_key" ON "automation_webhook_credentials"("organizationId", "workflowId", "nodeId");
CREATE UNIQUE INDEX "automation_webhook_credentials_id_organizationId_key" ON "automation_webhook_credentials"("id", "organizationId");

CREATE UNIQUE INDEX "automation_payment_links_organizationId_tokenHash_key" ON "automation_payment_links"("organizationId", "tokenHash");
CREATE UNIQUE INDEX "automation_payment_links_organizationId_executionId_nodeId_key" ON "automation_payment_links"("organizationId", "executionId", "nodeId");
CREATE UNIQUE INDEX "automation_payment_links_id_organizationId_key" ON "automation_payment_links"("id", "organizationId");
CREATE INDEX "automation_payment_links_organizationId_status_expiresAt_idx" ON "automation_payment_links"("organizationId", "status", "expiresAt");

-- AddForeignKey
ALTER TABLE "automation_workflows" ADD CONSTRAINT "automation_workflows_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_workflow_versions" ADD CONSTRAINT "automation_workflow_versions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_workflow_versions" ADD CONSTRAINT "automation_workflow_versions_workflowId_organizationId_fkey" FOREIGN KEY ("workflowId", "organizationId") REFERENCES "automation_workflows"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_events" ADD CONSTRAINT "automation_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_executions" ADD CONSTRAINT "automation_executions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_executions" ADD CONSTRAINT "automation_executions_workflowId_organizationId_fkey" FOREIGN KEY ("workflowId", "organizationId") REFERENCES "automation_workflows"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "automation_executions" ADD CONSTRAINT "automation_executions_versionId_organizationId_fkey" FOREIGN KEY ("versionId", "organizationId") REFERENCES "automation_workflow_versions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "automation_execution_steps" ADD CONSTRAINT "automation_execution_steps_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_execution_steps" ADD CONSTRAINT "automation_execution_steps_executionId_organizationId_fkey" FOREIGN KEY ("executionId", "organizationId") REFERENCES "automation_executions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_execution_logs" ADD CONSTRAINT "automation_execution_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_execution_logs" ADD CONSTRAINT "automation_execution_logs_executionId_organizationId_fkey" FOREIGN KEY ("executionId", "organizationId") REFERENCES "automation_executions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_schedules" ADD CONSTRAINT "automation_schedules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_schedules" ADD CONSTRAINT "automation_schedules_workflowId_organizationId_fkey" FOREIGN KEY ("workflowId", "organizationId") REFERENCES "automation_workflows"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_dlq" ADD CONSTRAINT "automation_dlq_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_dlq" ADD CONSTRAINT "automation_dlq_executionId_organizationId_fkey" FOREIGN KEY ("executionId", "organizationId") REFERENCES "automation_executions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_webhook_credentials" ADD CONSTRAINT "automation_webhook_credentials_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_webhook_credentials" ADD CONSTRAINT "automation_webhook_credentials_workflowId_organizationId_fkey" FOREIGN KEY ("workflowId", "organizationId") REFERENCES "automation_workflows"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "automation_payment_links" ADD CONSTRAINT "automation_payment_links_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_payment_links" ADD CONSTRAINT "automation_payment_links_executionId_organizationId_fkey" FOREIGN KEY ("executionId", "organizationId") REFERENCES "automation_executions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "automation_payment_links" ADD CONSTRAINT "automation_payment_links_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail-closed RLS on every tenant-owned Phase 5 table ------------------------
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'automation_workflows', 'automation_workflow_versions', 'automation_events',
    'automation_executions', 'automation_execution_steps', 'automation_execution_logs',
    'automation_schedules', 'automation_dlq', 'automation_webhook_credentials',
    'automation_payment_links'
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
  "automation_workflows", "automation_workflow_versions", "automation_events",
  "automation_executions", "automation_execution_steps", "automation_execution_logs",
  "automation_schedules", "automation_dlq", "automation_webhook_credentials",
  "automation_payment_links"
  TO "gym_app";
GRANT SELECT ON
  "automation_workflows", "automation_workflow_versions", "automation_events",
  "automation_executions", "automation_execution_steps", "automation_execution_logs",
  "automation_schedules", "automation_dlq", "automation_webhook_credentials",
  "automation_payment_links"
  TO "gym_platform";
