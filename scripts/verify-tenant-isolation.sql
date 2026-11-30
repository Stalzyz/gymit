-- Database-level tenant isolation checks. Runs from the schema-owner connection
-- (see README / CI). Any failure aborts with a non-zero exit code.
-- Verifies: RLS + FORCE + policy on every tenant table, composite FK, runtime
-- role properties, grants, and fail-closed behaviour for two tenants.

DO $$
DECLARE
  missing text;
BEGIN
  SELECT coalesce(string_agg(c.relname, ', ' ORDER BY c.relname), '')
    INTO missing
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND a.attname = 'organizationId'
    AND NOT a.attisdropped
    -- Platform accounting carries organizationId for reporting but has no
    -- tenant policy or grant by design.
    AND c.relname NOT IN ('platform_ledger_entries')
    AND (
      NOT c.relrowsecurity
      OR NOT c.relforcerowsecurity
      OR NOT EXISTS (
        SELECT 1 FROM pg_policy p
        WHERE p.polrelid = c.oid
          AND p.polcmd = '*'
          AND p.polqual IS NOT NULL
          AND p.polwithcheck IS NOT NULL
      )
    );

  IF missing <> '' THEN
    RAISE EXCEPTION 'Tenant tables missing FORCE RLS or a full isolation policy: %', missing;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_outlet_access_membership_fk'
      AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'Composite organization FK for user_outlet_access is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'organization_user_roles_organizationUserId_organizationId_fkey'
      AND contype = 'f'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invitations_roleId_organizationId_fkey'
      AND contype = 'f'
  ) THEN
    RAISE EXCEPTION 'Phase 1 composite organization FKs are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname = 'invitations_one_pending_per_email_org'
  ) THEN
    RAISE EXCEPTION 'Pending invitations must be unique per organization and email';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'members_outletId_organizationId_fkey',
          'member_profiles_memberId_organizationId_fkey',
          'member_documents_memberId_organizationId_fkey',
          'member_notes_memberId_organizationId_fkey',
          'member_tag_assignments_memberId_organizationId_fkey',
          'member_tag_assignments_tagId_organizationId_fkey',
          'membership_plan_versions_planId_organizationId_fkey',
          'member_memberships_memberId_organizationId_fkey',
          'member_memberships_planId_organizationId_fkey',
          'member_memberships_planVersionId_organizationId_fkey',
          'membership_freezes_membershipId_organizationId_fkey',
          'membership_history_membershipId_organizationId_fkey',
          'attendance_records_outletId_organizationId_fkey',
          'attendance_records_memberId_organizationId_fkey',
          'attendance_devices_outletId_organizationId_fkey',
          'device_credentials_deviceId_organizationId_fkey',
          'biometric_mappings_deviceId_organizationId_fkey',
          'biometric_mappings_memberId_organizationId_fkey',
          'device_events_deviceId_organizationId_fkey',
          'attendance_settings_outletId_organizationId_fkey'
        ]::text[])) <> 20 THEN
    RAISE EXCEPTION 'Phase 2 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'members_organizationId_memberCode_key',
          'member_memberships_one_active_per_member',
          'attendance_one_open_checkin_per_member',
          'attendance_devices_organizationId_deviceIdentifier_key',
          'biometric_mappings_organizationId_deviceId_externalUserId_key',
          'device_events_organizationId_deviceId_eventId_key'
        ]::text[])) <> 6 THEN
    RAISE EXCEPTION 'Phase 2 uniqueness constraints are missing';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'enquiries_outletId_organizationId_fkey',
          'enquiries_sourceId_organizationId_fkey',
          'lead_assignments_enquiryId_organizationId_fkey',
          'follow_ups_enquiryId_organizationId_fkey',
          'trial_bookings_outletId_organizationId_fkey',
          'invoices_outletId_organizationId_fkey',
          'invoices_memberId_organizationId_fkey',
          'invoice_items_invoiceId_organizationId_fkey',
          'payments_invoiceId_organizationId_fkey',
          'payments_memberId_organizationId_fkey',
          'payment_allocations_paymentId_organizationId_fkey',
          'payment_allocations_invoiceId_organizationId_fkey',
          'refunds_paymentId_organizationId_fkey',
          'credit_notes_invoiceId_organizationId_fkey',
          'expenses_outletId_organizationId_fkey',
          'expenses_categoryId_organizationId_fkey',
          'journal_lines_journalEntryId_organizationId_fkey',
          'journal_lines_ledgerAccountId_organizationId_fkey'
        ]::text[])) <> 18 THEN
    RAISE EXCEPTION 'Phase 3 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'lead_assignments_one_active_per_enquiry',
          'invoice_sequences_organizationId_fiscalYear_prefix_key',
          'invoices_organizationId_invoiceNumber_key',
          'payment_gateway_events_organizationId_gateway_eventId_key',
          'payment_allocations_organizationId_paymentId_invoiceId_key',
          'ledger_accounts_organizationId_accountCode_key',
          'journal_entries_organizationId_reference_key'
        ]::text[])) <> 7 THEN
    RAISE EXCEPTION 'Phase 3 uniqueness constraints are missing';
  END IF;

  IF (SELECT count(*) FROM pg_trigger
      WHERE NOT tgisinternal
        AND tgname = ANY(ARRAY[
          'journal_entries_posted_immutable',
          'journal_lines_posted_immutable',
          'journal_entries_balanced_on_post',
          'invoices_issued_immutable',
          'invoice_items_frozen_after_issue',
          'payment_allocations_within_payment',
          'refunds_within_payment'
        ]::text[])) <> 7 THEN
    RAISE EXCEPTION 'Phase 3 immutability or money-cap triggers are missing';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'whatsapp_credentials_accountId_organizationId_fkey',
          'whatsapp_templates_accountId_organizationId_fkey',
          'whatsapp_messages_accountId_organizationId_fkey',
          'whatsapp_messages_templateId_organizationId_fkey',
          'whatsapp_messages_conversationId_organizationId_fkey',
          'whatsapp_conversations_accountId_organizationId_fkey',
          'whatsapp_conversation_messages_conversationId_organization_fkey',
          'whatsapp_webhook_events_accountId_organizationId_fkey',
          'whatsapp_campaigns_accountId_organizationId_fkey',
          'whatsapp_campaigns_templateId_organizationId_fkey',
          'email_credentials_accountId_organizationId_fkey',
          'email_campaigns_templateId_organizationId_fkey',
          'email_campaigns_accountId_organizationId_fkey',
          'email_events_campaignId_organizationId_fkey',
          'communication_consents_memberId_organizationId_fkey',
          'notification_messages_memberId_organizationId_fkey'
        ]::text[])) <> 16 THEN
    RAISE EXCEPTION 'Phase 4 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'whatsapp_accounts_wabaId_key',
          'whatsapp_accounts_phoneNumberId_key',
          'whatsapp_credentials_accountId_organizationId_key',
          'whatsapp_templates_organizationId_accountId_metaTemplateId_key',
          'whatsapp_messages_organizationId_idempotencyKey_key',
          'whatsapp_conversations_organizationId_accountId_contact_key',
          'whatsapp_webhook_events_organizationId_accountId_eventKey_key',
          'email_accounts_organizationId_senderEmail_key',
          'email_credentials_accountId_organizationId_key',
          'email_templates_organizationId_name_key',
          'email_events_organizationId_providerEventId_key',
          'email_events_organizationId_providerMessageId_idx',
          'communication_consents_organizationId_memberId_channel_purp_key',
          'suppression_lists_organizationId_channel_recipient_key'
        ]::text[])) <> 14 THEN
    RAISE EXCEPTION 'Phase 4 uniqueness or webhook idempotency indexes are missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'gym_app' AND rolbypassrls
  ) THEN
    RAISE EXCEPTION 'Runtime role gym_app must not have BYPASSRLS';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.outlets', 'SELECT')
     OR NOT has_table_privilege('gym_app', 'public.outlets', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.invoices', 'SELECT')
     OR NOT has_table_privilege('gym_app', 'public.payments', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.journal_entries', 'UPDATE') THEN
    RAISE EXCEPTION 'Runtime role gym_app is missing DML grants';
  END IF;

  IF NOT has_table_privilege('gym_platform', 'public.payments', 'SELECT')
     OR has_table_privilege('gym_platform', 'public.payments', 'INSERT') THEN
    RAISE EXCEPTION 'Platform role must read but never write tenant finance rows';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.whatsapp_messages', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.email_events', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.notification_messages', 'UPDATE')
     OR NOT has_table_privilege('gym_platform', 'public.whatsapp_credentials', 'SELECT')
     OR has_table_privilege('gym_platform', 'public.whatsapp_credentials', 'INSERT') THEN
    RAISE EXCEPTION 'Phase 4 communication DML grants are incorrect';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'automation_workflow_versions_workflowId_organizationId_fkey',
          'automation_executions_workflowId_organizationId_fkey',
          'automation_executions_versionId_organizationId_fkey',
          'automation_execution_steps_executionId_organizationId_fkey',
          'automation_execution_logs_executionId_organizationId_fkey',
          'automation_schedules_workflowId_organizationId_fkey',
          'automation_dlq_executionId_organizationId_fkey',
          'automation_webhook_credentials_workflowId_organizationId_fkey',
          'automation_payment_links_memberId_organizationId_fkey'
        ]::text[])) <> 9 THEN
    RAISE EXCEPTION 'Phase 5 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'automation_workflows_organizationId_name_key',
          'automation_events_organizationId_eventId_key',
          'automation_executions_organizationId_workflowId_eventId_key',
          'automation_execution_step_node_key',
          'automation_dlq_organizationId_executionId_nodeId_key',
          'automation_webhook_credential_node_key',
          'automation_payment_links_organizationId_executionId_nodeId_key'
        ]::text[])) <> 7 THEN
    RAISE EXCEPTION 'Phase 5 automation idempotency or uniqueness indexes are missing';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.automation_workflows', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.automation_executions', 'UPDATE')
     OR NOT has_table_privilege('gym_app', 'public.automation_execution_logs', 'INSERT')
     OR NOT has_table_privilege('gym_platform', 'public.automation_webhook_credentials', 'SELECT')
     OR has_table_privilege('gym_platform', 'public.automation_webhook_credentials', 'INSERT') THEN
    RAISE EXCEPTION 'Phase 5 automation DML grants are incorrect';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'staff_profiles_organizationUserId_organizationId_fkey',
          'staff_profiles_outletId_organizationId_fkey',
          'trainers_staffProfileId_organizationId_fkey',
          'trainer_availability_trainerId_organizationId_fkey',
          'trainer_assignments_trainerId_organizationId_fkey',
          'trainer_assignments_memberId_organizationId_fkey',
          'trainer_sessions_trainerId_organizationId_fkey',
          'trainer_sessions_memberId_organizationId_fkey',
          'trainer_sessions_outletId_organizationId_fkey',
          'workout_plan_items_planId_organizationId_fkey',
          'workout_plan_items_exerciseId_organizationId_fkey',
          'diet_meals_planId_organizationId_fkey',
          'member_workout_assignments_memberId_organizationId_fkey',
          'member_workout_assignments_planId_organizationId_fkey',
          'member_diet_assignments_memberId_organizationId_fkey',
          'member_diet_assignments_planId_organizationId_fkey',
          'member_measurements_memberId_organizationId_fkey',
          'class_schedules_outletId_organizationId_fkey',
          'class_schedules_trainerId_organizationId_fkey',
          'class_bookings_scheduleId_organizationId_fkey',
          'class_bookings_memberId_organizationId_fkey',
          'class_waitlists_scheduleId_organizationId_fkey',
          'class_waitlists_memberId_organizationId_fkey'
        ]::text[])) <> 23 THEN
    RAISE EXCEPTION 'Phase 6 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'staff_profile_org_user_outlet_key',
          'trainer_availability_slot_key',
          'trainer_member_assignment_key',
          'trainer_session_trainer_time_idx',
          'fitness_exercise_org_name_key',
          'workout_plan_item_key',
          'diet_plan_meal_key',
          'member_workout_plan_key',
          'member_diet_plan_key',
          'member_measurement_member_time_idx',
          'class_booking_member_key',
          'class_waitlist_member_key',
          'class_waitlist_position_key'
        ]::text[])) <> 13 THEN
    RAISE EXCEPTION 'Phase 6 fitness uniqueness indexes are missing';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'c'
        AND conname = ANY(ARRAY[
          'trainer_availability_time_valid',
          'trainer_session_duration_valid',
          'workout_plan_item_values_valid',
          'member_measurement_values_valid',
          'class_schedule_capacity_positive',
          'class_schedule_time_valid',
          'class_waitlist_position_positive'
        ]::text[])) <> 7 THEN
    RAISE EXCEPTION 'Phase 6 fitness check constraints are missing';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.class_bookings', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.class_bookings', 'UPDATE')
     OR NOT has_table_privilege('gym_app', 'public.class_bookings', 'DELETE')
     OR NOT has_table_privilege('gym_app', 'public.trainers', 'SELECT')
     OR NOT has_table_privilege('gym_platform', 'public.class_bookings', 'SELECT')
     OR has_table_privilege('gym_platform', 'public.class_bookings', 'INSERT') THEN
    RAISE EXCEPTION 'Phase 6 fitness DML grants are incorrect';
  END IF;

  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'member_invitations_memberId_organizationId_fkey',
          'member_devices_memberId_organizationId_fkey',
          'member_support_requests_memberId_organizationId_fkey',
          'member_referrals_memberId_organizationId_fkey',
          'member_referrals_convertedMemberId_organizationId_fkey'
        ]::text[])) <> 5 THEN
    RAISE EXCEPTION 'Phase 7 composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'members_userId_key',
          'members_organizationId_userId_key',
          'member_invitations_tokenHash_key',
          'member_invitations_id_organizationId_key',
          'member_invitation_member_token_key',
          'member_invitation_member_status_idx',
          'member_device_token_hash_key',
          'member_devices_id_organizationId_key',
          'member_device_member_status_idx',
          'member_support_requests_id_organizationId_key',
          'member_support_member_created_idx',
          'member_referral_org_code_key',
          'member_referrals_id_organizationId_key',
          'member_referral_member_created_idx'
        ]::text[])) <> 14 THEN
    RAISE EXCEPTION 'Phase 7 member portal uniqueness or lookup indexes are missing';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.member_invitations', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.member_devices', 'UPDATE')
     OR NOT has_table_privilege('gym_app', 'public.member_support_requests', 'DELETE')
     OR NOT has_table_privilege('gym_app', 'public.member_referrals', 'INSERT')
     OR NOT has_table_privilege('gym_platform', 'public.member_invitations', 'SELECT')
     OR has_table_privilege('gym_platform', 'public.member_devices', 'INSERT') THEN
    RAISE EXCEPTION 'Phase 7 member portal DML grants are incorrect';
  END IF;

  -- Phase 8 subscriptions: tenant read models are RLS-protected and read-only;
  -- platform accounting, coupons and webhook dedupe are invisible to gym_app.
  IF (SELECT count(*) FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(ARRAY[
          'subscription_invoices_organizationId_fkey',
          'subscription_invoices_subscriptionId_organizationId_fkey',
          'usage_records_organizationId_fkey',
          'platform_ledger_entries_subscriptionInvoiceId_organizationId_fk'
        ]::text[])) <> 4 THEN
    RAISE EXCEPTION 'Phase 8 billing composite organization FKs are missing';
  END IF;

  IF (SELECT count(*) FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(ARRAY[
          'coupons_code_key',
          'coupons_status_code_idx',
          'subscriptions_id_organizationId_key',
          'subscriptions_status_currentPeriodEnd_idx',
          'subscription_invoices_org_number_key',
          'subscription_invoices_razorpayOrderId_key',
          'subscription_invoices_id_organizationId_key',
          'subscription_invoices_org_issued_idx',
          'subscription_invoices_status_periodEnd_idx',
          'usage_records_org_metric_day_key',
          'usage_records_org_recorded_idx',
          'platform_ledger_entries_occurred_type_idx',
          'platform_ledger_entries_org_occurred_idx',
          'platform_webhook_events_provider_event_key'
        ]::text[])) <> 14 THEN
    RAISE EXCEPTION 'Phase 8 billing uniqueness or lookup indexes are missing';
  END IF;

  IF NOT has_table_privilege('gym_app', 'public.subscription_invoices', 'SELECT')
     OR has_table_privilege('gym_app', 'public.subscription_invoices', 'INSERT')
     OR NOT has_table_privilege('gym_app', 'public.usage_records', 'SELECT')
     OR has_table_privilege('gym_app', 'public.usage_records', 'UPDATE')
     OR has_table_privilege('gym_app', 'public.coupons', 'SELECT')
     OR has_table_privilege('gym_app', 'public.platform_ledger_entries', 'SELECT')
     OR has_table_privilege('gym_app', 'public.platform_webhook_events', 'SELECT')
     OR NOT has_table_privilege('gym_platform', 'public.coupons', 'INSERT')
     OR NOT has_table_privilege('gym_platform', 'public.platform_ledger_entries', 'INSERT')
     OR NOT has_table_privilege('gym_platform', 'public.platform_webhook_events', 'INSERT') THEN
    RAISE EXCEPTION 'Phase 8 billing role grants are incorrect';
  END IF;

  -- The global plan catalogue is platform-owned: the tenant runtime can read it
  -- but must never insert, update or delete plans. Platform administration uses
  -- the separate gym_platform role, which retains DML.
  IF NOT has_table_privilege('gym_app', 'public.subscription_plans', 'SELECT')
     OR has_table_privilege('gym_app', 'public.subscription_plans', 'INSERT')
     OR has_table_privilege('gym_app', 'public.subscription_plans', 'UPDATE')
     OR has_table_privilege('gym_app', 'public.subscription_plans', 'DELETE')
     OR NOT has_table_privilege('gym_platform', 'public.subscription_plans', 'INSERT') THEN
    RAISE EXCEPTION 'Global subscription plans must be SELECT-only for gym_app and writable by gym_platform';
  END IF;
END $$;

BEGIN;
  -- A platform audit row (no organizationId) must stay invisible to tenants.
  INSERT INTO audit_logs (id, "actorType", "actorId", action, "createdAt")
    VALUES ('77777777-7777-7777-7777-777777777777', 'PLATFORM',
            '88888888-8888-8888-8888-888888888888', 'isolation.check', now());

  -- All rows below are rolled back; this check never seeds persistent data.
  SET LOCAL ROLE gym_app;

  -- No tenant context: tenant tables must be invisible and unwritable.
  DO $$
  BEGIN
    IF (SELECT count(*) FROM organizations) <> 0 THEN
      RAISE EXCEPTION 'RLS failed closed: rows visible with no organization context';
    END IF;
    IF (SELECT count(*) FROM audit_logs) <> 0 THEN
      RAISE EXCEPTION 'Platform audit rows leaked to a tenant session';
    END IF;
    IF (SELECT count(*) FROM members) <> 0 THEN
      RAISE EXCEPTION 'Phase 2 tenant rows visible with no organization context';
    END IF;
    IF (SELECT count(*) FROM invoices) <> 0 OR (SELECT count(*) FROM payments) <> 0 THEN
      RAISE EXCEPTION 'Phase 3 finance rows visible with no organization context';
    END IF;
    IF (SELECT count(*) FROM whatsapp_accounts) <> 0
       OR (SELECT count(*) FROM email_accounts) <> 0
       OR (SELECT count(*) FROM communication_consents) <> 0
       OR (SELECT count(*) FROM notification_messages) <> 0 THEN
      RAISE EXCEPTION 'Phase 4 communication rows visible with no organization context';
    END IF;
    IF (SELECT count(*) FROM automation_workflows) <> 0
       OR (SELECT count(*) FROM automation_executions) <> 0
       OR (SELECT count(*) FROM automation_execution_logs) <> 0 THEN
      RAISE EXCEPTION 'Phase 5 automation rows visible with no organization context';
    END IF;
    IF (SELECT count(*) FROM member_invitations) <> 0
       OR (SELECT count(*) FROM member_devices) <> 0
       OR (SELECT count(*) FROM member_support_requests) <> 0
       OR (SELECT count(*) FROM member_referrals) <> 0 THEN
      RAISE EXCEPTION 'Phase 7 member portal rows visible with no organization context';
    END IF;
  END $$;

  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);
  SELECT set_config('app.user_id', '33333333-3333-3333-3333-333333333333', true);
  INSERT INTO users (id, name, email, "passwordHash", "updatedAt")
    VALUES ('33333333-3333-3333-3333-333333333333', 'Isolation check', 'isolation-check@example.invalid', 'not-a-real-hash', now());
  INSERT INTO organizations (id, "name", slug, "updatedAt")
    VALUES ('11111111-1111-1111-1111-111111111111', 'Isolation A', 'isolation-a', now());
  INSERT INTO organization_users (id, "organizationId", "userId", "updatedAt")
    VALUES ('55555555-5555-5555-5555-555555555555', '11111111-1111-1111-1111-111111111111',
            '33333333-3333-3333-3333-333333333333', now());
  INSERT INTO outlets (id, "organizationId", "name", code, "updatedAt")
    VALUES ('66666666-6666-6666-6666-666666666666', '11111111-1111-1111-1111-111111111111',
            'Outlet A', 'iso-a', now());
  INSERT INTO members (id, "organizationId", "memberCode", name, phone, "updatedAt")
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111',
            'ISO-A', 'Member A', '+910000000001', now());

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  INSERT INTO organizations (id, "name", slug, "updatedAt")
    VALUES ('22222222-2222-2222-2222-222222222222', 'Isolation B', 'isolation-b', now());
  INSERT INTO members (id, "organizationId", "memberCode", name, phone, "updatedAt")
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222',
            'ISO-B', 'Member B', '+910000000002', now());

  -- Phase 3 finance rows: every write carries the organization id and every
  -- child points to a parent in the same organization.
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);
  INSERT INTO ledger_accounts (id, "organizationId", "accountCode", name, "accountType", "createdAt")
    VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', '11111111-1111-1111-1111-111111111111',
            'CASH', 'Cash', 'ASSET', now());
  INSERT INTO invoices
    (id, "organizationId", "invoiceNumber", "fiscalYear", "memberId", "customerName",
     subtotal, tax, total, currency, "createdBy", "issuedAt", "createdAt", "updatedAt", status)
    VALUES ('dddddddd-dddd-dddd-dddd-dddddddddddd', '11111111-1111-1111-1111-111111111111',
            'INV/2026-2027/ISO/000001', '2026-2027', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            'Isolation Member', 100, 0, 100, 'INR', '33333333-3333-3333-3333-333333333333',
            now(), now(), now(), 'ISSUED');
  INSERT INTO payments
    (id, "organizationId", "invoiceId", "memberId", amount, method, status, "paidAt",
     "createdBy", "createdAt", "updatedAt")
    VALUES ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111',
            'dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            100, 'CASH', 'CAPTURED', now(), '33333333-3333-3333-3333-333333333333', now(), now());
  INSERT INTO payment_allocations
    (id, "organizationId", "paymentId", "invoiceId", "allocatedAmount", "createdAt")
    VALUES ('ffffffff-ffff-ffff-ffff-ffffffffffff', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'dddddddd-dddd-dddd-dddd-dddddddddddd',
            100, now());
  INSERT INTO journal_entries
    (id, "organizationId", reference, "entryDate", status, "createdBy", "createdAt", "updatedAt")
    VALUES ('99999999-9999-4999-8999-999999999999', '11111111-1111-1111-1111-111111111111',
            'isolation.check', CURRENT_DATE, 'DRAFT', '33333333-3333-3333-3333-333333333333',
            now(), now());
  INSERT INTO journal_lines
    (id, "organizationId", "journalEntryId", "ledgerAccountId", debit, credit)
    VALUES ('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', '11111111-1111-1111-1111-111111111111',
            '99999999-9999-4999-8999-999999999999', 'cccccccc-cccc-cccc-cccc-cccccccccccc',
            100, 0);

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM invoices) <> 0
       OR (SELECT count(*) FROM payments) <> 0
       OR (SELECT count(*) FROM journal_entries) <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A finance rows';
    END IF;
    BEGIN
      INSERT INTO payments
        (id, "organizationId", amount, method, status, "createdBy", "createdAt", "updatedAt")
        VALUES ('bbbbbbbb-cccc-4ddd-8eee-ffffffffffff', '11111111-1111-1111-1111-111111111111',
                10, 'CASH', 'CAPTURED', '33333333-3333-3333-3333-333333333333', now(), now());
      RAISE EXCEPTION 'RLS allowed organization B to write an organization A payment';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END $$;
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);

  -- Phase 4 communications: every child carries the organization id and points
  -- to a parent in that same organization. Cross-tenant writes fail the RLS
  -- WITH CHECK even before the composite FK is evaluated.
  INSERT INTO whatsapp_accounts
    (id, "organizationId", "wabaId", "phoneNumberId", "displayPhone", "createdAt", "updatedAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000001', '11111111-1111-1111-1111-111111111111',
            'iso-waba-a', 'iso-phone-a', '+910000000003', now(), now());
  INSERT INTO whatsapp_credentials
    (id, "organizationId", "accountId", "encryptedAccessToken", "encryptedDek", "nonce", "authTag", "createdAt", "updatedAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000002', '11111111-1111-1111-1111-111111111111',
            'cccccccc-dddd-4eee-8fff-000000000001', 'cipher', 'dek', 'nonce', 'tag', now(), now());
  INSERT INTO email_accounts
    (id, "organizationId", "senderEmail", "provider", "createdAt", "updatedAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000003', '11111111-1111-1111-1111-111111111111',
            'iso-a@example.invalid', 'SMTP', now(), now());
  INSERT INTO communication_consents
    (id, "organizationId", "memberId", "channel", "purpose", "status", "source", "recordedAt", "createdAt", "updatedAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000004', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'WHATSAPP', 'MARKETING', 'OPT_IN', 'isolation.check', now(), now(), now());
  INSERT INTO suppression_lists
    (id, "organizationId", "channel", "recipient", "reason", "createdAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000005', '11111111-1111-1111-1111-111111111111',
            'EMAIL', 'suppressed-a@example.invalid', 'isolation.check', now());
  INSERT INTO notification_messages
    (id, "organizationId", "channel", "recipient", "purpose", "createdAt", "updatedAt")
    VALUES ('cccccccc-dddd-4eee-8fff-000000000006', '11111111-1111-1111-1111-111111111111',
            'EMAIL', 'notify-a@example.invalid', 'UTILITY', now(), now());

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM whatsapp_accounts) <> 0
       OR (SELECT count(*) FROM whatsapp_credentials) <> 0
       OR (SELECT count(*) FROM email_accounts) <> 0
       OR (SELECT count(*) FROM communication_consents) <> 0
       OR (SELECT count(*) FROM suppression_lists) <> 0
       OR (SELECT count(*) FROM notification_messages) <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A communication rows';
    END IF;
    BEGIN
      INSERT INTO notification_messages
        (id, "organizationId", "channel", "recipient", "purpose", "createdAt", "updatedAt")
        VALUES ('cccccccc-dddd-4eee-8fff-000000000007', '11111111-1111-1111-1111-111111111111',
                'EMAIL', 'cross-tenant@example.invalid', 'UTILITY', now(), now());
      RAISE EXCEPTION 'RLS allowed organization B to write an organization A notification';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END $$;
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);

  -- Phase 5 automation: workflow graphs are data, and every child row carries
  -- the same organization id as its parent.
  INSERT INTO automation_workflows
    (id, "organizationId", name, "triggerType", "createdBy", "updatedAt")
    VALUES ('dddddddd-eeee-4fff-8000-000000000001', '11111111-1111-1111-1111-111111111111',
            'Isolation workflow', 'manual', '33333333-3333-3333-3333-333333333333', now());
  INSERT INTO automation_workflow_versions
    (id, "organizationId", "workflowId", version, "definitionJson", "createdBy")
    VALUES ('dddddddd-eeee-4fff-8000-000000000002', '11111111-1111-1111-1111-111111111111',
            'dddddddd-eeee-4fff-8000-000000000001', 1, '{}'::jsonb,
            '33333333-3333-3333-3333-333333333333');
  INSERT INTO automation_executions
    (id, "organizationId", "workflowId", "versionId", "triggerType", "contextJson",
     "deadlineAt", "updatedAt")
    VALUES ('dddddddd-eeee-4fff-8000-000000000003', '11111111-1111-1111-1111-111111111111',
            'dddddddd-eeee-4fff-8000-000000000001', 'dddddddd-eeee-4fff-8000-000000000002',
            'manual', '{}'::jsonb, now() + interval '1 hour', now());
  INSERT INTO automation_execution_steps
    (id, "organizationId", "executionId", "nodeId", "nodeType", "idempotencyKey", "updatedAt")
    VALUES ('dddddddd-eeee-4fff-8000-000000000004', '11111111-1111-1111-1111-111111111111',
            'dddddddd-eeee-4fff-8000-000000000003', 'task_1', 'task', 'iso:step:1', now());
  INSERT INTO automation_execution_logs
    (id, "organizationId", "executionId", level, message)
    VALUES ('dddddddd-eeee-4fff-8000-000000000005', '11111111-1111-1111-1111-111111111111',
            'dddddddd-eeee-4fff-8000-000000000003', 'INFO', 'isolation check');

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM automation_workflows) <> 0
       OR (SELECT count(*) FROM automation_workflow_versions) <> 0
       OR (SELECT count(*) FROM automation_executions) <> 0
       OR (SELECT count(*) FROM automation_execution_steps) <> 0
       OR (SELECT count(*) FROM automation_execution_logs) <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A automation rows';
    END IF;
    BEGIN
      INSERT INTO automation_workflows
        (id, "organizationId", name, "triggerType", "createdBy", "updatedAt")
        VALUES ('dddddddd-eeee-4fff-8000-000000000006', '11111111-1111-1111-1111-111111111111',
                'cross tenant workflow', 'manual', '33333333-3333-3333-3333-333333333333', now());
      RAISE EXCEPTION 'RLS allowed organization B to write an organization A workflow';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END $$;
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);

  -- Phase 6 fitness: every child row carries organization A's id and points
  -- back to a parent in that same organization.
  INSERT INTO staff_profiles
    (id, "organizationId", "organizationUserId", "outletId", "staffType", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000001', '11111111-1111-1111-1111-111111111111',
            '55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666',
            'TRAINER', now());
  INSERT INTO trainers (id, "organizationId", "staffProfileId", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000002', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000001', now());
  INSERT INTO trainer_availability
    (id, "organizationId", "trainerId", "dayOfWeek", "startTime", "endTime")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000003', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000002', 1, '09:00', '17:00');
  INSERT INTO trainer_assignments
    (id, "organizationId", "trainerId", "memberId", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000004', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now());
  INSERT INTO trainer_sessions
    (id, "organizationId", "trainerId", "outletId", title, "scheduledAt", "createdBy", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000005', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000002', '66666666-6666-6666-6666-666666666666',
            'Isolation PT', now() + interval '1 day', '33333333-3333-3333-3333-333333333333', now());
  INSERT INTO exercises (id, "organizationId", name, "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000006', '11111111-1111-1111-1111-111111111111',
            'Isolation squat', now());
  INSERT INTO workout_plans (id, "organizationId", name, "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000007', '11111111-1111-1111-1111-111111111111',
            'Isolation workout', now());
  INSERT INTO workout_plan_items
    (id, "organizationId", "planId", "exerciseId", "dayIndex")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000008', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000007', 'eeeeeeee-ffff-4aaa-8bbb-000000000006', 0);
  INSERT INTO diet_plans (id, "organizationId", name, "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000009', '11111111-1111-1111-1111-111111111111',
            'Isolation diet', now());
  INSERT INTO diet_meals (id, "organizationId", "planId", "mealType", "foodsJson")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000a', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-000000000009', 'BREAKFAST', '["oats"]'::jsonb);
  INSERT INTO member_workout_assignments
    (id, "organizationId", "memberId", "planId", "assignedBy", "startDate", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000b', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-ffff-4aaa-8bbb-000000000007',
            '33333333-3333-3333-3333-333333333333', CURRENT_DATE, now());
  INSERT INTO member_diet_assignments
    (id, "organizationId", "memberId", "planId", "assignedBy", "startDate", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000c', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-ffff-4aaa-8bbb-000000000009',
            '33333333-3333-3333-3333-333333333333', CURRENT_DATE, now());
  INSERT INTO member_measurements (id, "organizationId", "memberId", "measuredAt", "weightKg")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000d', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now(), 70);
  INSERT INTO class_schedules
    (id, "organizationId", "outletId", "trainerId", title, capacity, "startAt", "endAt", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000e', '11111111-1111-1111-1111-111111111111',
            '66666666-6666-6666-6666-666666666666', 'eeeeeeee-ffff-4aaa-8bbb-000000000002',
            'Isolation class', 1, now() + interval '2 days', now() + interval '3 days', now());
  INSERT INTO class_bookings
    (id, "organizationId", "scheduleId", "memberId", "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-00000000000f', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-00000000000e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now());
  INSERT INTO class_waitlists
    (id, "organizationId", "scheduleId", "memberId", position, "updatedAt")
    VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000010', '11111111-1111-1111-1111-111111111111',
            'eeeeeeee-ffff-4aaa-8bbb-00000000000e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, now());
  INSERT INTO member_invitations
    (id, "organizationId", "memberId", email, "tokenHash", "invitedByUserId", "expiresAt", "updatedAt")
    VALUES ('f0000000-0000-4000-8000-000000000001', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'iso-member@example.invalid',
            'iso-invite-token-hash', '33333333-3333-3333-3333-333333333333',
            now() + interval '1 day', now());
  INSERT INTO member_devices
    (id, "organizationId", "memberId", platform, "tokenHash", "updatedAt")
    VALUES ('f0000000-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'WEB', 'iso-device-token-hash', now());
  INSERT INTO member_support_requests
    (id, "organizationId", "memberId", subject, message, "updatedAt")
    VALUES ('f0000000-0000-4000-8000-000000000003', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Isolation support', 'Only tenant A', now());
  INSERT INTO member_referrals
    (id, "organizationId", "memberId", code, "updatedAt")
    VALUES ('f0000000-0000-4000-8000-000000000004', '11111111-1111-1111-1111-111111111111',
            'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ISO-A-REFERRAL', now());

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM staff_profiles) <> 0
       OR (SELECT count(*) FROM trainers) <> 0
       OR (SELECT count(*) FROM trainer_availability) <> 0
       OR (SELECT count(*) FROM trainer_assignments) <> 0
       OR (SELECT count(*) FROM trainer_sessions) <> 0
       OR (SELECT count(*) FROM exercises) <> 0
       OR (SELECT count(*) FROM workout_plans) <> 0
       OR (SELECT count(*) FROM workout_plan_items) <> 0
       OR (SELECT count(*) FROM diet_plans) <> 0
       OR (SELECT count(*) FROM diet_meals) <> 0
       OR (SELECT count(*) FROM member_workout_assignments) <> 0
       OR (SELECT count(*) FROM member_diet_assignments) <> 0
       OR (SELECT count(*) FROM member_measurements) <> 0
       OR (SELECT count(*) FROM class_schedules) <> 0
       OR (SELECT count(*) FROM class_bookings) <> 0
       OR (SELECT count(*) FROM class_waitlists) <> 0
       OR (SELECT count(*) FROM member_invitations) <> 0
       OR (SELECT count(*) FROM member_devices) <> 0
       OR (SELECT count(*) FROM member_support_requests) <> 0
       OR (SELECT count(*) FROM member_referrals) <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A fitness or member portal rows';
    END IF;
    BEGIN
      INSERT INTO class_bookings
        (id, "organizationId", "scheduleId", "memberId", "updatedAt")
        VALUES ('eeeeeeee-ffff-4aaa-8bbb-000000000011', '11111111-1111-1111-1111-111111111111',
                'eeeeeeee-ffff-4aaa-8bbb-00000000000e', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', now());
      RAISE EXCEPTION 'RLS allowed organization B to write an organization A booking';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      INSERT INTO member_support_requests
        (id, "organizationId", "memberId", subject, message, "updatedAt")
        VALUES ('f0000000-0000-4000-8000-000000000005', '11111111-1111-1111-1111-111111111111',
                'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Forbidden', 'Tenant B write', now());
      RAISE EXCEPTION 'RLS allowed organization B to write an organization A support request';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END $$;
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);

  -- Phase 8 billing read models. Platform-owned rows are written as the owner
  -- role, then gym_app must see only its own invoice/usage and never the ledger.
  RESET ROLE;
  INSERT INTO subscription_plans
    (id, name, "priceMonthly", "featuresJson", "limitsJson", "trialDays", "graceDays", "updatedAt")
    VALUES ('f1000000-0000-4000-8000-000000000001', 'Isolation plan', 100,
            '["members"]'::jsonb, '{"members": 5}'::jsonb, 14, 7, now());
  INSERT INTO subscriptions
    (id, "organizationId", "planId", status, "currentPeriodStart", "currentPeriodEnd", "updatedAt")
    VALUES ('f1000000-0000-4000-8000-000000000002', '11111111-1111-1111-1111-111111111111',
            'f1000000-0000-4000-8000-000000000001', 'ACTIVE', now(), now() + interval '30 days', now());
  INSERT INTO subscription_invoices
    (id, "organizationId", "subscriptionId", "invoiceNumber", status, amount, "taxAmount",
     "totalAmount", "periodStart", "periodEnd", "updatedAt")
    VALUES ('f1000000-0000-4000-8000-000000000003', '11111111-1111-1111-1111-111111111111',
            'f1000000-0000-4000-8000-000000000002', 'PSUB/ISO/000001', 'OPEN', 100, 0, 100,
            now(), now() + interval '30 days', now());
  INSERT INTO usage_records
    (id, "organizationId", metric, quantity, "recordedAt")
    VALUES ('f1000000-0000-4000-8000-000000000004', '11111111-1111-1111-1111-111111111111',
            'members', 1, date_trunc('day', now()));
  SET LOCAL ROLE gym_app;
  DO $$
  BEGIN
    IF (SELECT count(*) FROM subscription_invoices) <> 1
       OR (SELECT count(*) FROM usage_records) <> 1 THEN
      RAISE EXCEPTION 'Tenant A cannot read its own billing read models';
    END IF;
    BEGIN
      INSERT INTO subscription_invoices
        (id, "organizationId", "subscriptionId", "invoiceNumber", amount, "totalAmount",
         "periodStart", "periodEnd", "updatedAt")
        VALUES ('f1000000-0000-4000-8000-000000000005', '11111111-1111-1111-1111-111111111111',
                'f1000000-0000-4000-8000-000000000002', 'PSUB/ISO/FORBIDDEN', 1, 1,
                now(), now(), now());
      RAISE EXCEPTION 'RLS allowed a tenant to forge a platform invoice';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM 1 FROM platform_ledger_entries;
      RAISE EXCEPTION 'Tenant role can read platform ledger entries';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM 1 FROM coupons;
      RAISE EXCEPTION 'Tenant role can read platform coupons';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      PERFORM 1 FROM platform_webhook_events;
      RAISE EXCEPTION 'Tenant role can read platform webhook events';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END $$;

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM subscription_invoices) <> 0
       OR (SELECT count(*) FROM usage_records) <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A billing rows';
    END IF;
  END $$;
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);

  -- With no user id the organizations policy is purely tenant-scoped. A's
  -- context must not see B and vice versa. Tenant-owned tables use the same
  -- rule even when a user id is present (see the outlet check below).
  RESET "app.user_id";
  SELECT set_config('app.organization_id', '11111111-1111-1111-1111-111111111111', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM organizations) <> 1
       OR (SELECT count(*) FROM organizations WHERE id = '22222222-2222-2222-2222-222222222222') <> 0
       OR (SELECT count(*) FROM members) <> 1
       OR (SELECT count(*) FROM members WHERE id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') <> 0 THEN
      RAISE EXCEPTION 'Organization A context leaked organization B rows';
    END IF;
  END $$;

  SELECT set_config('app.organization_id', '22222222-2222-2222-2222-222222222222', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM organizations) <> 1
       OR (SELECT count(*) FROM organizations WHERE id = '11111111-1111-1111-1111-111111111111') <> 0
       OR (SELECT count(*) FROM outlets) <> 0
       OR (SELECT count(*) FROM members) <> 1
       OR (SELECT count(*) FROM members WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') <> 0 THEN
      RAISE EXCEPTION 'Organization B context leaked organization A rows';
    END IF;
  END $$;

  -- Auth bootstrap: with a verified user id, the org switcher can list that
  -- user's memberships but cannot see another user's memberships.
  RESET "app.organization_id";
  SELECT set_config('app.user_id', '33333333-3333-3333-3333-333333333333', true);
  SELECT set_config('app.user_id', '33333333-3333-3333-3333-333333333333', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM organization_users) <> 1 THEN
      RAISE EXCEPTION 'Self-membership lookup failed with no organization context';
    END IF;
  END $$;

  SELECT set_config('app.user_id', '44444444-4444-4444-4444-444444444444', true);
  DO $$
  BEGIN
    IF (SELECT count(*) FROM organization_users) <> 0 THEN
      RAISE EXCEPTION 'User context leaked another user''s membership';
    END IF;
  END $$;

  -- Platform audit rows require an explicit platform-admin context. Check the
  -- row inserted by this transaction: the database may already contain audit
  -- history from earlier API runs, so a global count is not a valid assertion.
  SELECT set_config('app.is_platform_admin', 'true', true);
  DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1 FROM audit_logs
      WHERE id = '77777777-7777-7777-7777-777777777777'
        AND "organizationId" IS NULL
    ) THEN
      RAISE EXCEPTION 'Platform audit row invisible to platform-admin context';
    END IF;
  END $$;
  RESET "app.is_platform_admin";

  RESET ROLE;
ROLLBACK;
