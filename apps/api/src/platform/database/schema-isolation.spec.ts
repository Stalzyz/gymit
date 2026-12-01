import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppConfigService } from '../config/config.service';

/**
 * Database-shape gate for the tenant RLS backstop. `db:verify` checks live
 * behaviour; this introspection test fails when a future migration drops a
 * policy, FORCE RLS, a composite FK or a critical business constraint.
 */
describe('tenant database shape', () => {
  let owner: PrismaClient;

  beforeAll(() => {
    owner = new PrismaClient({
      datasources: { db: { url: new AppConfigService().values.DATABASE_URL } },
    });
  });

  afterAll(async () => {
    await owner.$disconnect();
  });

  it('enables FORCE RLS with a full policy on every tenant-owned table', async () => {
    const rows = await owner.$queryRaw<
      Array<{
        name: string;
        rowSecurity: boolean;
        forceRowSecurity: boolean;
        policies: number;
      }>
    >`
      SELECT c.relname AS "name",
             c.relrowsecurity AS "rowSecurity",
             c.relforcerowsecurity AS "forceRowSecurity",
             count(p.oid)::int AS "policies"
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid
      LEFT JOIN pg_policy p ON p.polrelid = c.oid AND p.polcmd = '*'
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND NOT a.attisdropped
        -- Platform-owned accounting has organizationId for reporting only and
        -- intentionally has no tenant RLS policy or gym_app grant.
        AND c.relname NOT IN ('platform_ledger_entries')
        AND (
          a.attname = 'organizationId'
          OR (c.relname = 'organizations' AND a.attname = 'id')
        )
      GROUP BY c.relname, c.relrowsecurity, c.relforcerowsecurity
      ORDER BY c.relname
    `;

    const expected = [
      'automation_dlq',
      'automation_events',
      'automation_execution_logs',
      'automation_execution_steps',
      'automation_executions',
      'automation_payment_links',
      'automation_schedules',
      'automation_webhook_credentials',
      'automation_workflow_versions',
      'automation_workflows',
      'class_bookings',
      'class_schedules',
      'class_waitlists',
      'inventory_balances',
      'retail_products',
      'stock_movements',
      'diet_meals',
      'diet_plans',
      'exercises',
      'member_diet_assignments',
      'member_devices',
      'member_invitations',
      'member_measurements',
      'member_referrals',
      'member_support_requests',
      'member_workout_assignments',
      'staff_profiles',
      'trainer_assignments',
      'trainer_availability',
      'trainer_sessions',
      'trainers',
      'workout_plan_items',
      'workout_plans',
      'attendance_devices',
      'attendance_records',
      'attendance_settings',
      'biometric_mappings',
      'credit_notes',
      'device_credentials',
      'audit_logs',
      'device_events',
      'domain_events',
      'enquiries',
      'expense_categories',
      'expenses',
      'follow_ups',
      'idempotency_keys',
      'invitations',
      'invoice_items',
      'invoice_sequences',
      'invoices',
      'journal_entries',
      'journal_lines',
      'lead_activities',
      'lead_assignments',
      'lead_sources',
      'ledger_accounts',
      'member_documents',
      'member_memberships',
      'member_notes',
      'member_profiles',
      'member_tag_assignments',
      'member_tags',
      'members',
      'membership_freezes',
      'membership_history',
      'membership_plan_versions',
      'membership_plans',
      'subscription_invoices',
      'usage_records',
      'organization_user_roles',
      'organization_users',
      'organizations',
      'outlets',
      'payment_allocations',
      'payment_gateway_accounts',
      'payment_gateway_events',
      'payments',
      'refunds',
      'tasks',
      'trial_bookings',
      'user_outlet_access',
    ];
    expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining(expected));

    for (const row of rows) {
      expect(row.rowSecurity, `${row.name} RLS`).toBe(true);
      expect(row.forceRowSecurity, `${row.name} FORCE RLS`).toBe(true);
      expect(row.policies, `${row.name} isolation policy`).toBeGreaterThan(0);
    }
  });

  it('keeps composite organization FKs and critical uniqueness constraints', async () => {
    const expectedConstraints = [
      'user_outlet_access_membership_fk',
      'organization_user_roles_organizationUserId_organizationId_fkey',
      'organization_user_roles_roleId_organizationId_fkey',
      'invitations_roleId_organizationId_fkey',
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
      'attendance_settings_outletId_organizationId_fkey',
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
      'journal_lines_ledgerAccountId_organizationId_fkey',
      'automation_workflow_versions_workflowId_organizationId_fkey',
      'automation_executions_workflowId_organizationId_fkey',
      'automation_executions_versionId_organizationId_fkey',
      'automation_execution_steps_executionId_organizationId_fkey',
      'automation_execution_logs_executionId_organizationId_fkey',
      'automation_schedules_workflowId_organizationId_fkey',
      'automation_dlq_executionId_organizationId_fkey',
      'automation_webhook_credentials_workflowId_organizationId_fkey',
      'automation_payment_links_memberId_organizationId_fkey',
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
      'class_waitlists_memberId_organizationId_fkey',
      'member_invitations_memberId_organizationId_fkey',
      'member_devices_memberId_organizationId_fkey',
      'member_support_requests_memberId_organizationId_fkey',
      'member_referrals_memberId_organizationId_fkey',
      'member_referrals_convertedMemberId_organizationId_fkey',
      'inventory_balances_outletId_organizationId_fkey',
      'inventory_balances_productId_organizationId_fkey',
      'stock_movements_outletId_organizationId_fkey',
      'stock_movements_productId_organizationId_fkey',
      'stock_movements_balanceId_organizationId_fkey',
    ];
    const constraints = await owner.$queryRaw<Array<{ name: string }>>`
      SELECT conname AS name
      FROM pg_constraint
      WHERE contype = 'f'
        AND conname = ANY(${expectedConstraints}::text[])
    `;
    expect(constraints.map((row) => row.name)).toEqual(
      expect.arrayContaining(expectedConstraints),
    );

    const expectedIndexes = [
      'invitations_one_pending_per_email_org',
      'members_organizationId_memberCode_key',
      'member_memberships_one_active_per_member',
      'attendance_one_open_checkin_per_member',
      'attendance_devices_organizationId_deviceIdentifier_key',
      'biometric_mappings_organizationId_deviceId_externalUserId_key',
      'device_events_organizationId_deviceId_eventId_key',
      'membership_plan_versions_organizationId_planId_version_key',
      'lead_assignments_one_active_per_enquiry',
      'invoice_sequences_organizationId_fiscalYear_prefix_key',
      'invoices_organizationId_invoiceNumber_key',
      'payment_gateway_events_organizationId_gateway_eventId_key',
      'payment_allocations_organizationId_paymentId_invoiceId_key',
      'ledger_accounts_organizationId_accountCode_key',
      'journal_entries_organizationId_reference_key',
      'automation_workflows_organizationId_name_key',
      'automation_events_organizationId_eventId_key',
      'automation_executions_organizationId_workflowId_eventId_key',
      'automation_execution_step_node_key',
      'automation_dlq_organizationId_executionId_nodeId_key',
      'automation_webhook_credential_node_key',
      'automation_payment_links_organizationId_executionId_nodeId_key',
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
      'class_waitlist_position_key',
      'members_userId_key',
      'members_organizationId_userId_key',
      'member_invitations_tokenHash_key',
      'member_invitations_id_organizationId_key',
      'member_invitation_member_token_key',
      'member_invitation_member_status_idx',
      'member_devices_id_organizationId_key',
      'member_device_member_status_idx',
      'member_support_requests_id_organizationId_key',
      'member_support_member_created_idx',
      'member_referral_org_code_key',
      'member_referrals_id_organizationId_key',
      'member_referral_member_created_idx',
      'retail_product_org_sku_key',
      'retail_product_id_org_key',
      'inventory_balance_outlet_product_key',
      'inventory_balance_id_org_key',
      'stock_movement_id_org_key',
      'stock_movement_reference_idx',
      'coupons_code_key',
      'subscriptions_status_currentPeriodEnd_idx',
      'subscription_invoices_razorpayOrderId_key',
      'subscription_invoices_status_periodEnd_idx',
    ];
    const indexes = await owner.$queryRaw<Array<{ name: string }>>`
      SELECT indexname AS name
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname = ANY(${expectedIndexes}::text[])
    `;
    expect(indexes.map((row) => row.name)).toEqual(expect.arrayContaining(expectedIndexes));
  });

  it('keeps posted-journal, issued-invoice and money-cap triggers active', async () => {
    const expectedTriggers = [
      'journal_entries_posted_immutable',
      'journal_lines_posted_immutable',
      'journal_entries_balanced_on_post',
      'invoices_issued_immutable',
      'invoice_items_frozen_after_issue',
      'stock_movements_immutable',
      'payment_allocations_within_payment',
      'refunds_within_payment',
    ];
    const triggers = await owner.$queryRaw<Array<{ name: string }>>`
      SELECT tgname AS name
      FROM pg_trigger
      WHERE NOT tgisinternal
        AND tgname = ANY(${expectedTriggers}::text[])
    `;
    expect(triggers.map((row) => row.name)).toEqual(expect.arrayContaining(expectedTriggers));

    const expectedChecks = [
      'invoice_total_positive',
      'invoice_item_amounts_valid',
      'payment_amount_positive',
      'payment_allocation_amount_positive',
      'refund_amount_positive',
      'credit_note_amount_positive',
      'expense_amount_positive',
      'journal_line_one_sided',
      'trainer_availability_time_valid',
      'trainer_session_duration_valid',
      'workout_plan_item_values_valid',
      'member_measurement_values_valid',
      'class_schedule_capacity_positive',
      'class_schedule_time_valid',
      'class_waitlist_position_positive',
      'retail_products_prices_valid',
      'retail_products_tax_rate_valid',
      'retail_products_low_stock_valid',
      'inventory_balances_quantity_valid',
      'stock_movements_delta_nonzero',
      'stock_movements_balance_nonnegative',
    ];
    const checks = await owner.$queryRaw<Array<{ name: string }>>`
      SELECT conname AS name
      FROM pg_constraint
      WHERE contype = 'c'
        AND conname = ANY(${expectedChecks}::text[])
    `;
    expect(checks.map((row) => row.name)).toEqual(expect.arrayContaining(expectedChecks));
  });

  it('runs the API with a role that cannot bypass RLS', async () => {
    const roles = await owner.$queryRaw<
      Array<{
        name: string;
        bypassRls: boolean;
        canSelect: boolean;
        canReadInvoices: boolean;
        canWritePayments: boolean;
        canWriteBookings: boolean;
        canWriteMemberInvitations: boolean;
        canWriteMemberDevices: boolean;
        canReadPlatformInvoices: boolean;
        canWritePlatformInvoices: boolean;
        canReadUsageRecords: boolean;
        canWriteUsageRecords: boolean;
        canWriteLedger: boolean;
        canReadLedger: boolean;
        canReadCoupons: boolean;
        canReadWebhookEvents: boolean;
      }>
    >`
      SELECT r.rolname AS name,
             r.rolbypassrls AS "bypassRls",
             has_table_privilege(r.rolname, 'public.outlets', 'SELECT') AS "canSelect",
             has_table_privilege(r.rolname, 'public.invoices', 'SELECT') AS "canReadInvoices",
             has_table_privilege(r.rolname, 'public.payments', 'INSERT') AS "canWritePayments",
             has_table_privilege(r.rolname, 'public.class_bookings', 'INSERT') AS "canWriteBookings",
             has_table_privilege(r.rolname, 'public.member_invitations', 'INSERT') AS "canWriteMemberInvitations",
             has_table_privilege(r.rolname, 'public.member_devices', 'INSERT') AS "canWriteMemberDevices",
             has_table_privilege(r.rolname, 'public.subscription_invoices', 'SELECT') AS "canReadPlatformInvoices",
             has_table_privilege(r.rolname, 'public.subscription_invoices', 'INSERT') AS "canWritePlatformInvoices",
             has_table_privilege(r.rolname, 'public.usage_records', 'SELECT') AS "canReadUsageRecords",
             has_table_privilege(r.rolname, 'public.usage_records', 'INSERT') AS "canWriteUsageRecords",
             has_table_privilege(r.rolname, 'public.platform_ledger_entries', 'INSERT') AS "canWriteLedger",
             has_table_privilege(r.rolname, 'public.platform_ledger_entries', 'SELECT') AS "canReadLedger",
             has_table_privilege(r.rolname, 'public.coupons', 'SELECT') AS "canReadCoupons",
             has_table_privilege(r.rolname, 'public.platform_webhook_events', 'SELECT') AS "canReadWebhookEvents"
      FROM pg_roles r
      WHERE r.rolname = 'gym_app'
    `;
    expect(roles).toHaveLength(1);
    expect(roles[0]?.bypassRls).toBe(false);
    expect(roles[0]?.canSelect).toBe(true);
    expect(roles[0]?.canReadInvoices).toBe(true);
    expect(roles[0]?.canWritePayments).toBe(true);
    expect(roles[0]?.canWriteMemberInvitations).toBe(true);
    expect(roles[0]?.canWriteMemberDevices).toBe(true);
    expect(roles[0]?.canReadPlatformInvoices).toBe(true);
    expect(roles[0]?.canWritePlatformInvoices).toBe(false);
    expect(roles[0]?.canReadUsageRecords).toBe(true);
    expect(roles[0]?.canWriteUsageRecords).toBe(false);
    expect(roles[0]?.canWriteLedger).toBe(false);
    expect(roles[0]?.canReadLedger).toBe(false);
    expect(roles[0]?.canReadCoupons).toBe(false);
    expect(roles[0]?.canReadWebhookEvents).toBe(false);

    const platform = await owner.$queryRaw<
      Array<{
        canReadPayments: boolean;
        canWritePayments: boolean;
        canReadMemberInvitations: boolean;
        canWriteMemberDevices: boolean;
        canWriteCoupons: boolean;
        canWriteLedger: boolean;
        canReadLedger: boolean;
      }>
    >`
      SELECT has_table_privilege('gym_platform', 'public.payments', 'SELECT') AS "canReadPayments",
             has_table_privilege('gym_platform', 'public.payments', 'INSERT') AS "canWritePayments",
             has_table_privilege('gym_platform', 'public.member_invitations', 'SELECT') AS "canReadMemberInvitations",
             has_table_privilege('gym_platform', 'public.member_devices', 'INSERT') AS "canWriteMemberDevices",
             has_table_privilege('gym_platform', 'public.coupons', 'INSERT') AS "canWriteCoupons",
             has_table_privilege('gym_platform', 'public.platform_ledger_entries', 'INSERT') AS "canWriteLedger",
             has_table_privilege('gym_platform', 'public.platform_ledger_entries', 'SELECT') AS "canReadLedger"
    `;
    expect(platform[0]?.canReadPayments).toBe(true);
    expect(platform[0]?.canWritePayments).toBe(false);
    expect(platform[0]?.canReadMemberInvitations).toBe(true);
    expect(platform[0]?.canWriteMemberDevices).toBe(false);
    expect(platform[0]?.canWriteCoupons).toBe(true);
    expect(platform[0]?.canWriteLedger).toBe(true);
    expect(platform[0]?.canReadLedger).toBe(true);
  });
});
