import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type {
  InventoryBalanceView,
  RetailProductView,
  StockAdjustmentResult,
  StockMovementView,
  StockMovementType,
  TenantContext,
} from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type {
  AdjustStockDto,
  CreateRetailProductDto,
  ListBalancesQueryDto,
  ListMovementsQueryDto,
  ListProductsQueryDto,
  UpdateRetailProductDto,
} from './inventory.dto';
import {
  assertStockMovementDirection,
  nextStockBalance,
  normalizeSku,
} from './inventory-math';

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });
const conflict = (code: string, message: string): ConflictException =>
  new ConflictException({ code, message });

const uniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

interface BalanceRow {
  id: string;
  quantityOnHand: number;
  reservedQuantity: number;
}

interface ProductWithBalances extends BalanceRow {
  organizationId: string;
  sku: string;
  name: string;
  description: string | null;
  category: string | null;
  unitType: string;
  hsnCode: string | null;
  salePrice: Prisma.Decimal;
  costPrice: Prisma.Decimal | null;
  taxRate: Prisma.Decimal;
  status: 'ACTIVE' | 'ARCHIVED';
  trackInventory: boolean;
  lowStockThreshold: number;
  createdAt: Date;
  updatedAt: Date;
  balances: BalanceViewRow[];
}

interface BalanceViewRow {
  id: string;
  organizationId: string;
  outletId: string;
  productId: string;
  quantityOnHand: number;
  reservedQuantity: number;
  updatedAt: Date;
  product?: { id: string; sku: string; name: string } | null;
}

interface MovementRow {
  id: string;
  organizationId: string;
  outletId: string;
  productId: string;
  balanceId: string;
  movementType: StockMovementType;
  quantityDelta: number;
  balanceAfter: number;
  reason: string | null;
  referenceType: string | null;
  referenceId: string | null;
  actorId: string;
  createdAt: Date;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tenants: TenantContextService,
  ) {}

  async listProducts(context: TenantContext, query: ListProductsQueryDto): Promise<RetailProductView[]> {
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);
    const visibleOutlets = this.visibleOutlets(context);
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.retailProduct.findMany({
        where: {
          organizationId: context.organizationId,
          deletedAt: null,
          ...(query.status && query.status !== 'ALL' ? { status: query.status as 'ACTIVE' | 'ARCHIVED' } : {}),
          ...(query.search
            ? {
                OR: [
                  { name: { contains: query.search, mode: 'insensitive' } },
                  { sku: { contains: query.search, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        include: {
          balances: {
            where:
              query.outletId !== undefined
                ? { outletId: query.outletId }
                : visibleOutlets
                  ? { outletId: { in: visibleOutlets } }
                  : {},
            orderBy: { outletId: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
        take: 500,
      }),
    );
    return rows.map((row) => this.mapProduct(row as unknown as ProductWithBalances));
  }

  async createProduct(context: TenantContext, dto: CreateRetailProductDto): Promise<RetailProductView> {
    const sku = normalizeSku(dto.sku);
    try {
      const created = await withTenantTransaction(this.prisma, context, (tx) =>
        tx.retailProduct.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            sku,
            name: dto.name,
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.category !== undefined ? { category: dto.category } : {}),
            ...(dto.unitType !== undefined ? { unitType: dto.unitType } : {}),
            ...(dto.hsnCode !== undefined ? { hsnCode: dto.hsnCode } : {}),
            salePrice: new Prisma.Decimal(dto.salePrice),
            ...(dto.costPrice !== undefined ? { costPrice: new Prisma.Decimal(dto.costPrice) } : {}),
            taxRate: new Prisma.Decimal(dto.taxRate ?? '0'),
            trackInventory: dto.trackInventory ?? true,
            lowStockThreshold: dto.lowStockThreshold ?? 0,
          },
        }),
      );
      await this.writeAudit(context, 'inventory.product_created', created.id, 'retail_product');
      return this.mapProduct({ ...created, balances: [] } as unknown as ProductWithBalances);
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('PRODUCT_SKU_EXISTS', 'A product with this SKU already exists');
      }
      throw error;
    }
  }

  async getProduct(context: TenantContext, id: string): Promise<RetailProductView> {
    const visibleOutlets = this.visibleOutlets(context);
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.retailProduct.findFirst({
        where: { id, organizationId: context.organizationId, deletedAt: null },
        include: {
          balances: {
            where: visibleOutlets ? { outletId: { in: visibleOutlets } } : {},
            orderBy: { outletId: 'asc' },
          },
        },
      }),
    );
    if (!row) throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
    return this.mapProduct(row as unknown as ProductWithBalances);
  }

  async updateProduct(
    context: TenantContext,
    id: string,
    dto: UpdateRetailProductDto,
  ): Promise<RetailProductView> {
    const sku = dto.sku !== undefined ? normalizeSku(dto.sku) : undefined;
    try {
      const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
        await this.requireProduct(tx, context, id);
        return tx.retailProduct.update({
          where: { id },
          data: {
            ...(sku !== undefined ? { sku } : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            ...(dto.category !== undefined ? { category: dto.category } : {}),
            ...(dto.unitType !== undefined ? { unitType: dto.unitType } : {}),
            ...(dto.hsnCode !== undefined ? { hsnCode: dto.hsnCode } : {}),
            ...(dto.salePrice !== undefined ? { salePrice: new Prisma.Decimal(dto.salePrice) } : {}),
            ...(dto.costPrice !== undefined ? { costPrice: new Prisma.Decimal(dto.costPrice) } : {}),
            ...(dto.taxRate !== undefined ? { taxRate: new Prisma.Decimal(dto.taxRate) } : {}),
            ...(dto.trackInventory !== undefined ? { trackInventory: dto.trackInventory } : {}),
            ...(dto.lowStockThreshold !== undefined
              ? { lowStockThreshold: dto.lowStockThreshold }
              : {}),
          },
        });
      });
      await this.writeAudit(context, 'inventory.product_updated', id, 'retail_product');
      return this.getProduct(context, updated.id);
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('PRODUCT_SKU_EXISTS', 'A product with this SKU already exists');
      }
      throw error;
    }
  }

  async archiveProduct(context: TenantContext, id: string): Promise<RetailProductView> {
    await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.requireProduct(tx, context, id);
      await tx.retailProduct.update({
        where: { id },
        data: { status: 'ARCHIVED' },
      });
    });
    await this.writeAudit(context, 'inventory.product_archived', id, 'retail_product');
    return this.getProduct(context, id);
  }

  async balances(context: TenantContext, query: ListBalancesQueryDto): Promise<InventoryBalanceView[]> {
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);
    const visibleOutlets = this.visibleOutlets(context);
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.inventoryBalance.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.outletId !== undefined ? { outletId: query.outletId } : {}),
          ...(visibleOutlets ? { outletId: { in: visibleOutlets } } : {}),
        },
        include: { product: { select: { id: true, sku: true, name: true } } },
        orderBy: [{ outletId: 'asc' }, { productId: 'asc' }],
        take: 500,
      }),
    );
    return rows.map((row) => this.mapBalance(row));
  }

  async adjustStock(
    context: TenantContext,
    productId: string,
    dto: AdjustStockDto,
  ): Promise<StockAdjustmentResult> {
    this.tenants.assertOutletAccess(context, dto.outletId);
    assertStockMovementDirection(dto.movementType as StockMovementType, dto.quantityDelta);

    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const product = await this.requireProduct(tx, context, productId, true);
      if (!product.trackInventory) {
        throw conflict('PRODUCT_NOT_STOCK_TRACKED', 'This product does not track inventory');
      }
      await this.requireOutlet(tx, context, dto.outletId);

      // Serialize adjustments for the same tenant/outlet/product so two
      // concurrent counter sales cannot both read the same opening balance.
      const lockKey = `inventory:${context.organizationId}:${dto.outletId}:${productId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const currentRows = await tx.$queryRaw<BalanceRow[]>`
        SELECT "id", "quantityOnHand", "reservedQuantity"
        FROM "inventory_balances"
        WHERE "organizationId" = ${context.organizationId}::uuid
          AND "outletId" = ${dto.outletId}::uuid
          AND "productId" = ${productId}::uuid
        FOR UPDATE
      `;

      let balance: BalanceViewRow;
      let balanceAfter: number;
      if (currentRows.length === 0) {
        balanceAfter = nextStockBalance({ quantityOnHand: 0, reservedQuantity: 0 }, dto.quantityDelta);
        const created = await tx.inventoryBalance.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            outletId: dto.outletId,
            productId,
            quantityOnHand: balanceAfter,
            reservedQuantity: 0,
          },
        });
        balance = created;
      } else {
        const current = currentRows[0]!;
        balanceAfter = nextStockBalance(current, dto.quantityDelta);
        const updated = await tx.inventoryBalance.update({
          where: { id: current.id },
          data: { quantityOnHand: balanceAfter },
        });
        balance = updated;
      }

      const movement = await tx.stockMovement.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          outletId: dto.outletId,
          productId,
          balanceId: balance.id,
          movementType: dto.movementType as StockMovementType,
          quantityDelta: dto.quantityDelta,
          balanceAfter,
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          ...(dto.referenceType !== undefined ? { referenceType: dto.referenceType } : {}),
          ...(dto.referenceId !== undefined ? { referenceId: dto.referenceId } : {}),
          actorId: context.userId,
        },
      });

      return {
        balance: this.mapBalance({ ...balance, product: { id: product.id, sku: product.sku, name: product.name } }),
        movement: this.mapMovement(movement),
      };
    });

    await this.writeAudit(
      context,
      'inventory.stock_adjusted',
      result.movement.id,
      dto.reason ?? `${dto.movementType}:${dto.quantityDelta}`,
    );
    return result;
  }

  async movements(context: TenantContext, query: ListMovementsQueryDto): Promise<StockMovementView[]> {
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);
    const visibleOutlets = this.visibleOutlets(context);
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.stockMovement.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.outletId !== undefined ? { outletId: query.outletId } : {}),
          ...(query.productId !== undefined ? { productId: query.productId } : {}),
          ...(visibleOutlets ? { outletId: { in: visibleOutlets } } : {}),
          ...(query.from !== undefined || query.to !== undefined
            ? {
                createdAt: {
                  ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                  ...(query.to !== undefined
                    ? { lt: new Date(new Date(query.to).getTime() + 86_400_000) }
                    : {}),
                },
              }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );
    return rows.map((row) => this.mapMovement(row));
  }

  private visibleOutlets(context: TenantContext): string[] | undefined {
    return context.allowedOutletIds === 'ALL' ? undefined : context.allowedOutletIds;
  }

  private async requireProduct(
    tx: TenantPrismaClient,
    context: TenantContext,
    id: string,
    activeOnly = false,
  ): Promise<{ id: string; sku: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; trackInventory: boolean }> {
    const product = await tx.retailProduct.findFirst({
      where: { id, organizationId: context.organizationId, deletedAt: null },
      select: { id: true, sku: true, name: true, status: true, trackInventory: true },
    });
    if (!product) throw notFound('PRODUCT_NOT_FOUND', 'Product not found');
    if (activeOnly && product.status !== 'ACTIVE') {
      throw conflict('PRODUCT_ARCHIVED', 'Archived products cannot receive stock');
    }
    return product;
  }

  private async requireOutlet(
    tx: TenantPrismaClient,
    context: TenantContext,
    outletId: string,
  ): Promise<void> {
    const outlet = await tx.outlet.findFirst({
      where: { id: outletId, organizationId: context.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!outlet) throw notFound('OUTLET_NOT_FOUND', 'Outlet not found');
  }

  private mapBalance(row: BalanceViewRow): InventoryBalanceView {
    return {
      id: row.id,
      organizationId: row.organizationId,
      outletId: row.outletId,
      productId: row.productId,
      quantityOnHand: row.quantityOnHand,
      reservedQuantity: row.reservedQuantity,
      availableQuantity: Math.max(0, row.quantityOnHand - row.reservedQuantity),
      updatedAt: row.updatedAt.toISOString(),
      ...(row.product ? { product: row.product } : {}),
    };
  }

  private mapProduct(row: ProductWithBalances): RetailProductView {
    return {
      id: row.id,
      organizationId: row.organizationId,
      sku: row.sku,
      name: row.name,
      description: row.description,
      category: row.category,
      unitType: row.unitType,
      hsnCode: row.hsnCode,
      salePrice: row.salePrice.toString(),
      costPrice: row.costPrice?.toString() ?? null,
      taxRate: row.taxRate.toString(),
      status: row.status,
      trackInventory: row.trackInventory,
      lowStockThreshold: row.lowStockThreshold,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      balances: row.balances.map((balance) => this.mapBalance(balance)),
    };
  }

  private mapMovement(row: MovementRow): StockMovementView {
    return {
      id: row.id,
      organizationId: row.organizationId,
      outletId: row.outletId,
      productId: row.productId,
      balanceId: row.balanceId,
      movementType: row.movementType,
      quantityDelta: row.quantityDelta,
      balanceAfter: row.balanceAfter,
      reason: row.reason,
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      actorId: row.actorId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    reason?: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType: action.startsWith('inventory.stock') ? 'stock_movement' : 'retail_product',
      targetId,
      ...(reason !== undefined ? { reason } : {}),
    });
  }
}
