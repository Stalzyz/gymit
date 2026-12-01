-- Retail POS order drafts and line items. Drafts persist calculated money;
-- checkout will convert them into the existing invoice/payment domains without
-- duplicating ledger behaviour.

CREATE TYPE "PosOrderStatus" AS ENUM ('DRAFT', 'COMPLETED', 'CANCELLED');
CREATE TYPE "PosOrderSource" AS ENUM ('POS', 'MANUAL');

CREATE TABLE "pos_orders" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "status" "PosOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "source" "PosOrderSource" NOT NULL DEFAULT 'POS',
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "customerName" VARCHAR(160),
    "memberId" UUID,
    "idempotencyKey" VARCHAR(160),
    "subtotal" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "tax" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "discount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "dueAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,
    "completedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),

    CONSTRAINT "pos_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pos_order_items" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID,
    "productSku" VARCHAR(64),
    "productName" VARCHAR(160) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(14, 2) NOT NULL,
    "discountType" VARCHAR(20),
    "discountValue" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(7, 4) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(14, 2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_order_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "pos_orders_organizationId_idempotencyKey_key"
    ON "pos_orders"("organizationId", "idempotencyKey");
CREATE UNIQUE INDEX "pos_orders_id_organizationId_key"
    ON "pos_orders"("id", "organizationId");
CREATE INDEX "pos_orders_organizationId_status_createdAt_idx"
    ON "pos_orders"("organizationId", "status", "createdAt");
CREATE UNIQUE INDEX "pos_order_items_id_organizationId_key"
    ON "pos_order_items"("id", "organizationId");
CREATE INDEX "pos_order_items_organizationId_orderId_idx"
    ON "pos_order_items"("organizationId", "orderId");

ALTER TABLE "pos_orders"
    ADD CONSTRAINT "pos_orders_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pos_orders"
    ADD CONSTRAINT "pos_orders_outletId_organizationId_fkey"
    FOREIGN KEY ("outletId", "organizationId") REFERENCES "outlets"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pos_orders"
    ADD CONSTRAINT "pos_orders_memberId_organizationId_fkey"
    FOREIGN KEY ("memberId", "organizationId") REFERENCES "members"("id", "organizationId")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pos_orders"
    ADD CONSTRAINT "pos_orders_createdBy_fkey"
    FOREIGN KEY ("createdBy") REFERENCES "users"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "pos_order_items"
    ADD CONSTRAINT "pos_order_items_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pos_order_items"
    ADD CONSTRAINT "pos_order_items_orderId_organizationId_fkey"
    FOREIGN KEY ("orderId", "organizationId") REFERENCES "pos_orders"("id", "organizationId")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pos_order_items"
    ADD CONSTRAINT "pos_order_items_productId_organizationId_fkey"
    FOREIGN KEY ("productId", "organizationId") REFERENCES "retail_products"("id", "organizationId")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pos_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pos_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY "pos_orders_tenant_isolation"
    ON "pos_orders"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

ALTER TABLE "pos_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pos_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY "pos_order_items_tenant_isolation"
    ON "pos_order_items"
    USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)
    WITH CHECK ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON "pos_orders" TO "gym_app";
GRANT SELECT ON "pos_orders" TO "gym_platform";
GRANT SELECT, INSERT, UPDATE, DELETE ON "pos_order_items" TO "gym_app";
GRANT SELECT ON "pos_order_items" TO "gym_platform";
