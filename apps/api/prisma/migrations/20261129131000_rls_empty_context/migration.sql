-- PostgreSQL custom GUCs reset to '' (empty string), not NULL. Casting '' to uuid
-- would raise an error instead of failing closed. Recreate the Phase 0 policies
-- with NULLIF so an unset/reset tenant context always sees zero rows.
-- This is additive policy maintenance; no table or row is modified.

DROP POLICY "organizations_tenant_isolation" ON "organizations";
CREATE POLICY "organizations_tenant_isolation" ON "organizations"
  USING (
    "id" = NULLIF(current_setting('app.organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM "organization_users" "ou"
      WHERE "ou"."organizationId" = "organizations"."id"
        AND "ou"."userId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK ("id" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

DROP POLICY "organization_users_tenant_isolation" ON "organization_users";
CREATE POLICY "organization_users_tenant_isolation" ON "organization_users"
  USING (
    "userId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  );

DO $$
DECLARE tenant_table text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'organization_settings', 'outlets', 'roles', 'role_permissions',
    'user_outlet_access', 'subscriptions', 'idempotency_keys', 'domain_events'
  ]
  LOOP
    EXECUTE format('DROP POLICY %I ON %I', tenant_table || '_tenant_isolation', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid) WITH CHECK ("organizationId" = NULLIF(current_setting(''app.organization_id'', true), '''')::uuid)',
      tenant_table || '_tenant_isolation', tenant_table
    );
  END LOOP;
END $$;

DROP POLICY "audit_logs_tenant_isolation" ON "audit_logs";
CREATE POLICY "audit_logs_tenant_isolation" ON "audit_logs"
  USING (
    "organizationId" IS NULL
    OR "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  )
  WITH CHECK (
    "organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid
  );
