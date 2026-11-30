-- R1: a retained tenant can contain ISSUED invoices and POSTED journal entries.
-- Their immutability triggers correctly reject ordinary DML, so a plain
-- `DELETE FROM organizations` can fail halfway through Prisma's cascade and
-- leave a partially purged tenant.
--
-- This migration adds ONE intentionally authorised purge path. It is a
-- SECURITY DEFINER function owned by the schema owner, executable only by the
-- platform role, and guarded by `session_user`. It disables exactly the four
-- immutability triggers on the four affected tenant tables for the duration of
-- the call, deletes the immutable rows explicitly before the organization, and
-- re-enables the triggers in the same transaction. No trigger definition is
-- weakened or dropped, no `session_replication_role` bypass is used, and no
-- normal business flow can call this function (the platform API route is gated
-- behind MFA + `platform.organizations.write` and the 90-day retention check).
--
-- The purge writes its own audit row inside the same transaction, including
-- the actor, reason, request id and deleted-row counts. `audit_logs` has no FK
-- to `organizations`, so the evidence survives the tenant deletion (unlike an
-- audit row written before the delete by the caller).
CREATE OR REPLACE FUNCTION "purge_organization_authorized"(
  p_organization_id uuid,
  p_actor_id uuid,
  p_reason text,
  p_request_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_at timestamptz;
  v_retention_expires_at timestamptz;
  v_invoices integer;
  v_invoice_items integer;
  v_journal_entries integer;
  v_journal_lines integer;
BEGIN
  IF session_user <> 'gym_platform' THEN
    RAISE EXCEPTION 'authorized purge is restricted to the platform role'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT "deletedAt", "retentionExpiresAt"
    INTO v_deleted_at, v_retention_expires_at
    FROM "organizations"
    WHERE "id" = p_organization_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization not found' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_deleted_at IS NULL OR v_retention_expires_at IS NULL OR v_retention_expires_at > now() THEN
    RAISE EXCEPTION 'retention window has not elapsed' USING ERRCODE = 'check_violation';
  END IF;

  SELECT count(*) INTO v_invoices FROM "invoices" WHERE "organizationId" = p_organization_id;
  SELECT count(*) INTO v_invoice_items FROM "invoice_items" WHERE "organizationId" = p_organization_id;
  SELECT count(*) INTO v_journal_entries FROM "journal_entries" WHERE "organizationId" = p_organization_id;
  SELECT count(*) INTO v_journal_lines FROM "journal_lines" WHERE "organizationId" = p_organization_id;

  -- Explicitly scoped DDL: the named triggers only, never `ALL` or the
  -- session-level replication-role escape hatch. All of this is transactional;
  -- a failure before the ENABLE statements rolls the whole purge back.
  ALTER TABLE "invoices" DISABLE TRIGGER "invoices_issued_immutable";
  ALTER TABLE "invoice_items" DISABLE TRIGGER "invoice_items_frozen_after_issue";
  ALTER TABLE "journal_entries" DISABLE TRIGGER "journal_entries_posted_immutable";
  ALTER TABLE "journal_lines" DISABLE TRIGGER "journal_lines_posted_immutable";

  -- Children first, then parents, then the tenant root. Every remaining
  -- tenant-owned table is removed by its existing ON DELETE CASCADE FK.
  DELETE FROM "invoice_items" WHERE "organizationId" = p_organization_id;
  DELETE FROM "invoices" WHERE "organizationId" = p_organization_id;
  DELETE FROM "journal_lines" WHERE "organizationId" = p_organization_id;
  DELETE FROM "journal_entries" WHERE "organizationId" = p_organization_id;
  DELETE FROM "organizations" WHERE "id" = p_organization_id;

  ALTER TABLE "invoices" ENABLE TRIGGER "invoices_issued_immutable";
  ALTER TABLE "invoice_items" ENABLE TRIGGER "invoice_items_frozen_after_issue";
  ALTER TABLE "journal_entries" ENABLE TRIGGER "journal_entries_posted_immutable";
  ALTER TABLE "journal_lines" ENABLE TRIGGER "journal_lines_posted_immutable";

  INSERT INTO "audit_logs" (
    "id", "organizationId", "actorType", "actorId", "action", "targetType",
    "targetId", "reason", "requestId", "createdAt"
  ) VALUES (
    gen_random_uuid(), p_organization_id, 'PLATFORM', p_actor_id,
    'platform.organization.purged', 'organization', p_organization_id,
    format('%s | authorized purge: invoices=%s, invoiceItems=%s, journalEntries=%s, journalLines=%s',
           p_reason, v_invoices, v_invoice_items, v_journal_entries, v_journal_lines),
    p_request_id, now()
  );

  RETURN jsonb_build_object(
    'id', p_organization_id,
    'purged', true,
    'invoicesDeleted', v_invoices,
    'invoiceItemsDeleted', v_invoice_items,
    'journalEntriesDeleted', v_journal_entries,
    'journalLinesDeleted', v_journal_lines
  );
END;
$$;

-- This function is a privileged tenant-destruction path, not a general util.
REVOKE ALL ON FUNCTION "purge_organization_authorized"(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "purge_organization_authorized"(uuid, uuid, text, text) TO "gym_platform";
