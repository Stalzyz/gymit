-- Phase 4: communications. Tenant-owned tables use fail-closed FORCE RLS and
-- composite organization FKs. Credential columns hold envelope-encrypted blobs;
-- no demo accounts, templates or credentials are seeded here.

-- CreateEnum
CREATE TYPE "CommunicationChannel" AS ENUM ('WHATSAPP', 'EMAIL');

-- CreateEnum
CREATE TYPE "ConsentPurpose" AS ENUM ('MARKETING', 'UTILITY', 'AUTHENTICATION');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('OPT_IN', 'OPT_OUT');

-- CreateEnum
CREATE TYPE "CommunicationAccountStatus" AS ENUM ('ACTIVE', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "WebhookVerificationStatus" AS ENUM ('PENDING', 'VERIFIED');

-- CreateEnum
CREATE TYPE "WhatsAppTemplateCategory" AS ENUM ('MARKETING', 'UTILITY', 'AUTHENTICATION');

-- CreateEnum
CREATE TYPE "WhatsAppTemplateStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'DISABLED');

-- CreateEnum
CREATE TYPE "WhatsAppMessageType" AS ENUM ('SESSION', 'TEMPLATE');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EmailProvider" AS ENUM ('RESEND', 'SMTP', 'SES');

-- CreateEnum
CREATE TYPE "EmailEventType" AS ENUM ('SENT', 'DELIVERED', 'BOUNCE', 'COMPLAINT', 'OPEN', 'CLICK', 'UNSUBSCRIBE');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SUPPRESSED', 'REJECTED');
-- CreateTable
CREATE TABLE "whatsapp_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "wabaId" VARCHAR(80) NOT NULL,
    "phoneNumberId" VARCHAR(80) NOT NULL,
    "businessId" VARCHAR(80),
    "displayPhone" VARCHAR(20) NOT NULL,
    "status" "CommunicationAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "webhookStatus" "WebhookVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_credentials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "encryptedAccessToken" TEXT NOT NULL,
    "encryptedDek" TEXT NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "authTag" VARCHAR(64) NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "tokenExpiresAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_templates" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "metaTemplateId" VARCHAR(120) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" "WhatsAppTemplateCategory" NOT NULL,
    "status" "WhatsAppTemplateStatus" NOT NULL,
    "language" VARCHAR(10) NOT NULL DEFAULT 'en',
    "componentsJson" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_messages" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "recipient" VARCHAR(20) NOT NULL,
    "messageType" "WhatsAppMessageType" NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" VARCHAR(200),
    "templateId" UUID,
    "conversationId" UUID,
    "idempotencyKey" VARCHAR(200) NOT NULL,
    "cost" DECIMAL(12,6),
    "sentAt" TIMESTAMPTZ(6),
    "errorCode" VARCHAR(80),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_conversations" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "contact" VARCHAR(20) NOT NULL,
    "assignedUserId" UUID,
    "status" "CommunicationAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastMessageAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_conversation_messages" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "direction" "MessageDirection" NOT NULL,
    "content" TEXT NOT NULL,
    "providerMessageId" VARCHAR(200) NOT NULL,
    "mediaKey" VARCHAR(200),
    "occurredAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_conversation_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_webhook_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "eventKey" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "whatsapp_campaigns" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "audienceFilterJson" JSONB NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6),
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "whatsapp_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_accounts" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "senderEmail" VARCHAR(254) NOT NULL,
    "provider" "EmailProvider" NOT NULL,
    "status" "CommunicationAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "dailyLimit" INTEGER NOT NULL DEFAULT 1000,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_credentials" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "encryptedDek" TEXT NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "authTag" VARCHAR(64) NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_templates" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "htmlContent" TEXT NOT NULL,
    "variablesJson" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_campaigns" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "accountId" UUID,
    "name" VARCHAR(120) NOT NULL,
    "audienceFilterJson" JSONB NOT NULL,
    "scheduledAt" TIMESTAMPTZ(6),
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_events" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "campaignId" UUID,
    "recipient" VARCHAR(254) NOT NULL,
    "type" "EmailEventType" NOT NULL,
    "providerEventId" VARCHAR(200),
    "payload" JSONB,
    "occurredAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "communication_consents" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "status" "ConsentStatus" NOT NULL,
    "source" VARCHAR(120) NOT NULL,
    "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "communication_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppression_lists" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "recipient" VARCHAR(254) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suppression_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_messages" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "channel" "CommunicationChannel" NOT NULL,
    "recipient" VARCHAR(254) NOT NULL,
    "purpose" "ConsentPurpose" NOT NULL,
    "memberId" UUID,
    "status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" VARCHAR(200),
    "templateName" VARCHAR(120),
    "errorCode" VARCHAR(80),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whatsapp_accounts_organizationId_status_idx" ON "whatsapp_accounts"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_wabaId_key" ON "whatsapp_accounts"("wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_phoneNumberId_key" ON "whatsapp_accounts"("phoneNumberId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_accounts_id_organizationId_key" ON "whatsapp_accounts"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_credentials_accountId_organizationId_key" ON "whatsapp_credentials"("accountId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_credentials_id_organizationId_key" ON "whatsapp_credentials"("id", "organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_templates_organizationId_name_idx" ON "whatsapp_templates"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_templates_organizationId_accountId_metaTemplateId_key" ON "whatsapp_templates"("organizationId", "accountId", "metaTemplateId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_templates_id_organizationId_key" ON "whatsapp_templates"("id", "organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_messages_organizationId_accountId_createdAt_idx" ON "whatsapp_messages"("organizationId", "accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_organizationId_idempotencyKey_key" ON "whatsapp_messages"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_messages_id_organizationId_key" ON "whatsapp_messages"("id", "organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_conversations_organizationId_status_lastMessageAt_idx" ON "whatsapp_conversations"("organizationId", "status", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_conversations_organizationId_accountId_contact_key" ON "whatsapp_conversations"("organizationId", "accountId", "contact");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_conversations_id_organizationId_key" ON "whatsapp_conversations"("id", "organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_conversation_messages_organizationId_conversationI_idx" ON "whatsapp_conversation_messages"("organizationId", "conversationId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_conversation_messages_organizationId_providerMessa_key" ON "whatsapp_conversation_messages"("organizationId", "providerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_conversation_messages_id_organizationId_key" ON "whatsapp_conversation_messages"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_webhook_events_organizationId_accountId_eventKey_key" ON "whatsapp_webhook_events"("organizationId", "accountId", "eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_webhook_events_id_organizationId_key" ON "whatsapp_webhook_events"("id", "organizationId");

-- CreateIndex
CREATE INDEX "whatsapp_campaigns_organizationId_status_scheduledAt_idx" ON "whatsapp_campaigns"("organizationId", "status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "whatsapp_campaigns_id_organizationId_key" ON "whatsapp_campaigns"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "email_accounts_organizationId_senderEmail_key" ON "email_accounts"("organizationId", "senderEmail");

-- CreateIndex
CREATE UNIQUE INDEX "email_accounts_id_organizationId_key" ON "email_accounts"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "email_credentials_accountId_organizationId_key" ON "email_credentials"("accountId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "email_credentials_id_organizationId_key" ON "email_credentials"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "email_templates_organizationId_name_key" ON "email_templates"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "email_templates_id_organizationId_key" ON "email_templates"("id", "organizationId");

-- CreateIndex
CREATE INDEX "email_campaigns_organizationId_status_scheduledAt_idx" ON "email_campaigns"("organizationId", "status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "email_campaigns_id_organizationId_key" ON "email_campaigns"("id", "organizationId");

-- CreateIndex
CREATE INDEX "email_events_organizationId_campaignId_type_idx" ON "email_events"("organizationId", "campaignId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "email_events_organizationId_providerEventId_key" ON "email_events"("organizationId", "providerEventId");

-- CreateIndex
CREATE UNIQUE INDEX "email_events_id_organizationId_key" ON "email_events"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "communication_consents_organizationId_memberId_channel_purp_key" ON "communication_consents"("organizationId", "memberId", "channel", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "communication_consents_id_organizationId_key" ON "communication_consents"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "suppression_lists_organizationId_channel_recipient_key" ON "suppression_lists"("organizationId", "channel", "recipient");

-- CreateIndex
CREATE UNIQUE INDEX "suppression_lists_id_organizationId_key" ON "suppression_lists"("id", "organizationId");

-- CreateIndex
CREATE INDEX "notification_messages_organizationId_channel_createdAt_idx" ON "notification_messages"("organizationId", "channel", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_messages_id_organizationId_key" ON "notification_messages"("id", "organizationId");

-- AddForeignKey
ALTER TABLE "whatsapp_accounts" ADD CONSTRAINT "whatsapp_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_credentials" ADD CONSTRAINT "whatsapp_credentials_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_credentials" ADD CONSTRAINT "whatsapp_credentials_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_templateId_organizationId_fkey" FOREIGN KEY ("templateId", "organizationId") REFERENCES "whatsapp_templates"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_conversationId_organizationId_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "whatsapp_conversations"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_assignedUserId_fkey" FOREIGN KEY ("assignedUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_conversation_messages" ADD CONSTRAINT "whatsapp_conversation_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_conversation_messages" ADD CONSTRAINT "whatsapp_conversation_messages_conversationId_organization_fkey" FOREIGN KEY ("conversationId", "organizationId") REFERENCES "whatsapp_conversations"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_webhook_events" ADD CONSTRAINT "whatsapp_webhook_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_webhook_events" ADD CONSTRAINT "whatsapp_webhook_events_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_campaigns" ADD CONSTRAINT "whatsapp_campaigns_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_campaigns" ADD CONSTRAINT "whatsapp_campaigns_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "whatsapp_accounts"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_campaigns" ADD CONSTRAINT "whatsapp_campaigns_templateId_organizationId_fkey" FOREIGN KEY ("templateId", "organizationId") REFERENCES "whatsapp_templates"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_accounts" ADD CONSTRAINT "email_accounts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_credentials" ADD CONSTRAINT "email_credentials_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_credentials" ADD CONSTRAINT "email_credentials_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "email_accounts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_templateId_organizationId_fkey" FOREIGN KEY ("templateId", "organizationId") REFERENCES "email_templates"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_campaigns" ADD CONSTRAINT "email_campaigns_accountId_organizationId_fkey" FOREIGN KEY ("accountId", "organizationId") REFERENCES "email_accounts"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_events" ADD CONSTRAINT "email_events_campaignId_organizationId_fkey" FOREIGN KEY ("campaignId", "organizationId") REFERENCES "email_campaigns"("id", "organizationId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_consents" ADD CONSTRAINT "communication_consents_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "communication_consents" ADD CONSTRAINT "communication_consents_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suppression_lists" ADD CONSTRAINT "suppression_lists_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_messages" ADD CONSTRAINT "notification_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_messages" ADD CONSTRAINT "notification_messages_memberId_organizationId_fkey" FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Fail-closed RLS on every tenant-owned Phase 4 table ------------------------
DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'whatsapp_accounts', 'whatsapp_credentials', 'whatsapp_templates',
    'whatsapp_messages', 'whatsapp_conversations', 'whatsapp_conversation_messages',
    'whatsapp_webhook_events', 'whatsapp_campaigns', 'email_accounts',
    'email_credentials', 'email_templates', 'email_campaigns', 'email_events',
    'communication_consents', 'suppression_lists', 'notification_messages'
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
  "whatsapp_accounts", "whatsapp_credentials", "whatsapp_templates",
  "whatsapp_messages", "whatsapp_conversations", "whatsapp_conversation_messages",
  "whatsapp_webhook_events", "whatsapp_campaigns", "email_accounts",
  "email_credentials", "email_templates", "email_campaigns", "email_events",
  "communication_consents", "suppression_lists", "notification_messages"
  TO "gym_app";
GRANT SELECT ON
  "whatsapp_accounts", "whatsapp_credentials", "whatsapp_templates",
  "whatsapp_messages", "whatsapp_conversations", "whatsapp_conversation_messages",
  "whatsapp_webhook_events", "whatsapp_campaigns", "email_accounts",
  "email_credentials", "email_templates", "email_campaigns", "email_events",
  "communication_consents", "suppression_lists", "notification_messages"
  TO "gym_platform";

