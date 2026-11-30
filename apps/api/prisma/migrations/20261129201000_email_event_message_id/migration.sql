-- Phase 4 follow-up: store the provider message id separately from the unique
-- webhook event id so bounce/complaint events can be deduplicated independently.

ALTER TABLE "email_events" ADD COLUMN "providerMessageId" VARCHAR(200);

CREATE INDEX "email_events_organizationId_providerMessageId_idx"
  ON "email_events"("organizationId", "providerMessageId");
