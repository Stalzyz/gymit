-- PostgreSQL truncates identifiers at 63 bytes. The default names for these two
-- composite uniqueness constraints exceeded that limit, so pin short explicit
-- names that fit and stay stable across fresh deploys and existing databases.
ALTER INDEX "automation_execution_steps_organizationId_executionId_nodeId_ke"
  RENAME TO "automation_execution_step_node_key";

ALTER INDEX "automation_webhook_credentials_organizationId_workflowId_nodeId"
  RENAME TO "automation_webhook_credential_node_key";
