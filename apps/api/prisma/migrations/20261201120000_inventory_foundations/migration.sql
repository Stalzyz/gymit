-- Retail catalog and per-outlet stock ledgers. Products are tenant-owned;
-- balances are outlet-owned; movements are append-only evidence of every
-- stock change. Prices and tax rates are server-controlled and snapshots will
-- be taken by the future sale domain, so editing a product never rewrites
-- historical transactions.

CREATE TYPE "RetailProductStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "StockMovementType" AS ENUM (
    'OPENING', 'PURCHASE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT',
    'DAMAGE', 'SALE', 'RETURN'
);

CREATE TABLE "retail_products" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "sku" VARCHAR(64) NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "category" VARCHAR(80),
    "unitType" VARCHAR(20) NOT NULL DEFAULT 'PIECE',
    "hsnCode" VARCHAR(20),
    "salePrice" NUMERIC(14, 2) NOT NULL,
    "costPrice" NUMERIC(14, 2),
    "taxRate" NUMERIC(7, 4) NOT NULL DEFAULT 0,
    "status" "RetailProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "trackInventory" BOOLEAN NOT NULL DEFAULT true,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "deletedAt" TIMESTAMPTZ(6),

    CONSTRAINT "retail_products_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "retail_products_prices_valid"
        CHECK ("salePrice" >= 0 AND ("costPrice" IS NULL OR "costPrice" >= 0)),
    CONSTRAINT "retail_products_tax_rate_valid"
        CHECK ("taxRate" >= 0 AND "taxRate" <= 100),
    CONSTRAINT "retail_products_low_stock_valid"
        CHECK ("lowStockThreshold" >= 0)
);

CREATE TABLE "inventory_balances" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantityOnHand" INTEGER NOT NULL DEFAULT 0,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_balances_quantity_valid"
        CHECK ("quantityOnHand" >= 0 AND "reservedQuantity" >= 0
               AND "reservedQuantity" <= "quantityOnHand")
);

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "balanceId" UUID NOT NULL,
    "movementType" "StockMovementType" NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" VARCHAR(500),
    "referenceType" VARCHAR(60),
    "referenceId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_movements_delta_nonzero" CHECK ("quantityDelta" <> 0),
    CONSTRAINT "stock_movements_balance_nonnegative" CHECK ("balanceAfter" >= 0)
);

CREATE UNIQUE INDEX "retail_product_org_sku_key"
    ON "retail_products" ("organizationId", "sku");
CREATE UNIQUE INDEX "retail_product_id_org_key"
    ON "retail_products" ("id", "organizationId");
CREATE INDEX "retail_product_org_status_name_idx"
    ON "retail_products" ("organizationId", "status", "name");

CREATE UNIQUE INDEX "inventory_balance_outlet_product_key"
    ON "inventory_balances" ("organizationId", "outletId", "productId");
CREATE UNIQUE INDEX "inventory_balance_id_org_key"
    ON "inventory_balances" ("id", "organizationId");
CREATE INDEX "inventory_balance_org_outlet_idx"
    ON "inventory_balances" ("organizationId", "outletId");

CREATE UNIQUE INDEX "stock_movement_id_org_key"
    ON "stock_movements" ("id", "organizationId");
CREATE INDEX "stock_movement_org_outlet_product_idx"
    ON "stock_movements" ("organizationId", "outletId", "productId", "createdAt");
CREATE INDEX "stock_movement_reference_idx"
    ON "stock_movements" ("organizationId", "referenceType", "referenceId");

ALTER TABLE "retail_products"
    ADD CONSTRAINT "retail_products_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_balances"
    ADD CONSTRAINT "inventory_balances_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory_balances"
    ADD CONSTRAINT "inventory_balances_outletId_organizationId_fkey"
    FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_balances"
    ADD CONSTRAINT "inventory_balances_productId_organizationId_fkey"
    FOREIGN KEY ("productId", "organizationId") REFERENCES "retail_products"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_outletId_organizationId_fkey"
    FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_productId_organizationId_fkey"
    FOREIGN KEY ("productId", "organizationId") REFERENCES "retail_products"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_balanceId_organizationId_fkey"
    FOREIGN KEY ("balanceId", "organizationId") REFERENCES "inventory_balances"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only ledger. Corrections are new movements with a negative or positive
-- delta, never edits of an existing row.
CREATE OR REPLACE FUNCTION "enforce_stock_movement_immutable"() RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'stock movements are immutable'
        USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "stock_movements_immutable"
    BEFORE UPDATE OR DELETE ON "stock_movements"
    FOR EACH ROW EXECUTE FUNCTION "enforce_stock_movement_immutable"();

ALTER TABLE "retail_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "retail_products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "retail_products_tenant_isolation"
    ON "retail_products"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

ALTER TABLE "inventory_balances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_balances" FORCE ROW LEVEL SECURITY;
CREATE POLICY "inventory_balances_tenant_isolation"
    ON "inventory_balances"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "stock_movements_tenant_isolation"
    ON "stock_movements"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "retail_products" TO "gym_app";
GRANT SELECT, INSERT, UPDATE, DELETE ON "inventory_balances" TO "gym_app";
GRANT SELECT, INSERT ON "stock_movements" TO "gym_app";
GRANT SELECT ON "retail_products" TO "gym_platform";
GRANT SELECT ON "inventory_balances" TO "gym_platform";
GRANT SELECT ON "stock_movements" TO "gym_platform";

-- The authorised retention purge must remove the append-only movement rows in
-- the correct order. Only this one privileged function may disable the named
-- trigger, and it does so transactionally with an audited count.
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
  v_stock_movements integer;
  v_inventory_balances integer;
  v_retail_products integer;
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
  SELECT count(*) INTO v_stock_movements FROM "stock_movements" WHERE "organizationId" = p_organization_id;
  SELECT count(*) INTO v_inventory_balances FROM "inventory_balances" WHERE "organizationId" = p_organization_id;
  SELECT count(*) INTO v_retail_products FROM "retail_products" WHERE "organizationId" = p_organization_id;

  -- Explicitly scoped DDL: only named immutability triggers, never ALL or a
  -- session-level replication-role bypass. All changes are transactional.
  ALTER TABLE "invoices" DISABLE TRIGGER "invoices_issued_immutable";
  ALTER TABLE "invoice_items" DISABLE TRIGGER "invoice_items_frozen_after_issue";
  ALTER TABLE "journal_entries" DISABLE TRIGGER "journal_entries_posted_immutable";
  ALTER TABLE "journal_lines" DISABLE TRIGGER "journal_lines_posted_immutable";
  ALTER TABLE "stock_movements" DISABLE TRIGGER "stock_movements_immutable";

  DELETE FROM "invoice_items" WHERE "organizationId" = p_organization_id;
  DELETE FROM "invoices" WHERE "organizationId" = p_organization_id;
  DELETE FROM "journal_lines" WHERE "organizationId" = p_organization_id;
  DELETE FROM "journal_entries" WHERE "organizationId" = p_organization_id;
  DELETE FROM "stock_movements" WHERE "organizationId" = p_organization_id;
  DELETE FROM "inventory_balances" WHERE "organizationId" = p_organization_id;
  DELETE FROM "retail_products" WHERE "organizationId" = p_organization_id;
  DELETE FROM "organizations" WHERE "id" = p_organization_id;

  ALTER TABLE "invoices" ENABLE TRIGGER "invoices_issued_immutable";
  ALTER TABLE "invoice_items" ENABLE TRIGGER "invoice_items_frozen_after_issue";
  ALTER TABLE "journal_entries" ENABLE TRIGGER "journal_entries_posted_immutable";
  ALTER TABLE "journal_lines" ENABLE TRIGGER "journal_lines_posted_immutable";
  ALTER TABLE "stock_movements" ENABLE TRIGGER "stock_movements_immutable";

  INSERT INTO "audit_logs" (
    "id", "organizationId", "actorType", "actorId", "action", "targetType",
    "targetId", "reason", "requestId", "createdAt"
  ) VALUES (
    gen_random_uuid(), p_organization_id, 'PLATFORM', p_actor_id,
    'platform.organization.purged', 'organization', p_organization_id,
    format('%s | authorized purge: invoices=%s, invoiceItems=%s, journalEntries=%s, journalLines=%s, stockMovements=%s, inventoryBalances=%s, retailProducts=%s',
           p_reason, v_invoices, v_invoice_items, v_journal_entries,
           v_journal_lines, v_stock_movements, v_inventory_balances,
           v_retail_products),
    p_request_id, now()
  );

  RETURN jsonb_build_object(
    'id', p_organization_id,
    'purged', true,
    'invoicesDeleted', v_invoices,
    'invoiceItemsDeleted', v_invoice_items,
    'journalEntriesDeleted', v_journal_entries,
    'journalLinesDeleted', v_journal_lines,
    'stockMovementsDeleted', v_stock_movements,
    'inventoryBalancesDeleted', v_inventory_balances,
    'retailProductsDeleted', v_retail_products
  );
END;
$$;

REVOKE ALL ON FUNCTION "purge_organization_authorized"(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION "purge_organization_authorized"(uuid, uuid, text, text) TO "gym_platform";
