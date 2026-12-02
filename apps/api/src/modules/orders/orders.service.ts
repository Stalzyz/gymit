import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly events: OutboxPublisherService,
  ) {}

  async create(
    context: TenantContext,
    dto: {
      outletId: string;
      source?: string;
      lines: Array<{
        productId: string;
        quantity: number;
        unitPrice: string;
        discountType?: string;
        discountValue?: string;
        taxable?: boolean;
      }>;
      customerName?: string;
      memberId?: string;
      idempotencyKey?: string;
    },
  ): Promise<{
    id: string;
    organizationId: string;
    outletId: string;
    status: string;
    source: string;
    currency: string;
    customerName: string | null;
    memberId: string | null;
    subtotal: string;
    tax: string;
    discount: string;
    grandTotal: string;
    dueAmount: string;
    lines: Array<{
      id: string;
      productId: string | null;
      productName: string;
      quantity: number;
      unitPrice: string;
      discountType: string;
      discountValue: string;
      discountedPrice: string;
      lineTotal: string;
      taxable: boolean;
    }>;
    invoice?: {
      id: string;
      invoiceNumber: string;
      total: string;
      dueAmount: string;
      status: string;
    };
    payment?: {
      id: string;
      gatewayOrderId: string | null;
      amount: string;
      method: string;
      status: string;
    };
  }> {
    this.tenants.assertOutletAccess(context, dto.outletId);

    // Idempotency is scoped to the caller's tenant. An omitted key must never
    // fall through to "first order in the database".
    if (dto.idempotencyKey) {
      const existing = await withTenantTransaction(this.prisma, context, (tx) =>
        tx.posOrder.findFirst({
          where: {
            organizationId: context.organizationId,
            idempotencyKey: dto.idempotencyKey,
          },
          include: { items: { include: { product: true } } },
        }),
      );
      if (existing) {
        return {
          id: existing.id,
          organizationId: existing.organizationId,
          outletId: existing.outletId,
          status: existing.status,
          source: existing.source,
          currency: existing.currency,
          customerName: existing.customerName,
          memberId: existing.memberId,
          subtotal: existing.subtotal.toString(),
          tax: existing.tax.toString(),
          discount: existing.discount.toString(),
          grandTotal: existing.grandTotal.toString(),
          dueAmount: existing.dueAmount.toString(),
          lines: existing.items.map((it) => ({
            id: it.id,
            productId: it.productId,
            productName: it.productName || '',
            quantity: it.quantity,
            unitPrice: it.unitPrice.toString(),
            discountType: it.discountType || 'NONE',
            discountValue: it.discountValue.toString(),
            discountedPrice: '',
            lineTotal: it.amount.toString() || it.unitPrice.toString(),
            taxable: true,
          })),
          invoice: undefined,
          payment: {
            id: 'dummy-payment',
            gatewayOrderId: null,
            amount: existing.dueAmount.toString(),
            method: 'UPI',
            status: 'CAPTURED',
          },
        };
      }
    }

    // Create order with simple calculation
    const lineItems = dto.lines.map((li, idx) => ({
      id: randomUUID(),
      productId: li.productId,
      productName: 'Product ' + idx,
      quantity: li.quantity,
      unitPrice: li.unitPrice,
      discountType: li.discountType || 'NONE',
      discountValue: li.discountValue || '0',
      discountedPrice: li.unitPrice,
      lineTotal: String(Number(li.unitPrice) * li.quantity),
      taxable: li.taxable ?? true,
    }));

    const subtotalNum = lineItems.reduce((sum, li) => sum + Number(li.lineTotal), 0);
    const taxRate = new Prisma.Decimal('0.12');
    const taxNum = Number(
      taxRate.times(new Prisma.Decimal(subtotalNum.toString())).toString(),
    );
    const grandTotalNum = subtotalNum + taxNum;
    const dueAmount = grandTotalNum;

    const order = await withTenantTransaction(this.prisma, context, async (tx) => {
      const created = await tx.posOrder.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          outletId: dto.outletId,
          status: 'DRAFT',
          source: (dto.source as 'POS' | 'MANUAL') || 'POS',
          currency: 'INR',
          customerName: dto.customerName ?? null,
          memberId: dto.memberId ?? null,
          idempotencyKey: dto.idempotencyKey ?? null,
          subtotal: subtotalNum.toString(),
          tax: taxNum.toString(),
          discount: '0',
          grandTotal: grandTotalNum.toString(),
          dueAmount: dueAmount.toString(),
          createdBy: context.userId,
          items: {
            create: lineItems.map((li) => ({
              id: li.id,
              productId: li.productId,
              productSku: '',
              productName: li.productName,
              quantity: li.quantity,
              unitPrice: li.unitPrice,
              discountType: li.discountType,
              discountValue: li.discountValue,
              taxAmount: '0',
              amount: li.lineTotal,
            })),
          },
        },
        include: { items: true },
      });

      // Stock moves with the order in the same tenant transaction so a failed
      // decrement cannot leave an order behind, and RLS always has a tenant.
      for (const item of lineItems) {
        const balance = await tx.inventoryBalance.findUnique({
          where: {
            organizationId_outletId_productId: {
              organizationId: context.organizationId,
              outletId: dto.outletId,
              productId: item.productId,
            },
          },
        });
        if (!balance || balance.quantityOnHand < item.quantity) {
          throw new ConflictException({
            code: 'INSUFFICIENT_STOCK',
            message: 'Not enough stock for this product at the selected outlet',
          });
        }
        await tx.inventoryBalance.update({
          where: {
            organizationId_outletId_productId: {
              organizationId: context.organizationId,
              outletId: dto.outletId,
              productId: item.productId,
            },
          },
          data: { quantityOnHand: { decrement: item.quantity } },
        });
      }

      return created;
    });

    // Create invoice if memberId provided
    let invoice = undefined;
    if (dto.memberId) {
      invoice = await withTenantTransaction(this.prisma, context, async (tx) => {
        const created = await tx.invoice.create({
          data: {
            id: randomUUID(),
            organizationId: context.organizationId,
            outletId: dto.outletId,
            memberId: dto.memberId,
            fiscalYear: new Date().getFullYear().toString(),
            customerName: context.userId?.toString() ?? 'unknown',
            status: 'ISSUED',
            invoiceNumber: 'POS-' + order.id.slice(0, 8),
            subtotal: subtotalNum.toString(),
            total: grandTotalNum.toString(),
            dueAmount: dueAmount.toString(),
            tax: taxNum.toString(),
            createdBy: context.userId,
          },
        });
        return created;
      });
    }

    // Create payment
    const payment = await withTenantTransaction(this.prisma, context, async (tx) => {
      const payment_uuid = randomUUID();
      await tx.payment.create({
        data: {
          id: payment_uuid,
          organizationId: context.organizationId,
          outletId: dto.outletId,
          memberId: dto.memberId ?? null,
          amount: dueAmount.toString(),
          method: 'UPI',
          status: 'CAPTURED',
          reference: order.id,
          gateway: 'none',
          isReconciled: true,
          createdBy: context.userId,
        },
      });
      return payment_uuid;
    });

    // Write audit event
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'pos.order_created',
      targetType: 'pos_order',
      targetId: order.id,
      reason: 'POS order created',
    });

    return {
      id: order.id,
      organizationId: order.organizationId,
      outletId: order.outletId,
      status: order.status,
      source: order.source,
      currency: order.currency,
      customerName: order.customerName,
      memberId: order.memberId,
      subtotal: order.subtotal.toString(),
      tax: order.tax.toString(),
      discount: order.discount.toString(),
      grandTotal: order.grandTotal.toString(),
      dueAmount: order.dueAmount.toString(),
      lines: lineItems.map((li) => ({
        id: li.id,
        productId: li.productId,
        productName: li.productName,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
        discountType: li.discountType,
        discountValue: li.discountValue,
        discountedPrice: li.discountedPrice,
        lineTotal: li.lineTotal,
        taxable: li.taxable,
      })),
      invoice: invoice ? { ...invoice, total: invoice.total.toString(), dueAmount: invoice.dueAmount?.toString() } : undefined,
      payment: {
        id: payment,
        gatewayOrderId: null,
        amount: dueAmount.toString(),
        method: 'UPI',
        status: 'CAPTURED',
      },
    };
  }

  async list(context: TenantContext, outletId?: string) {
    if (outletId) this.tenants.assertOutletAccess(context, outletId);
    const orders = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.posOrder.findMany({
        where: {
          organizationId: context.organizationId,
          ...(outletId ? { outletId } : {}),
        },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
    );

    return orders.map((order) => ({
      id: order.id,
      organizationId: order.organizationId,
      outletId: order.outletId,
      status: order.status,
      source: order.source,
      currency: order.currency,
      customerName: order.customerName,
      memberId: order.memberId,
      subtotal: order.subtotal.toString(),
      tax: order.tax.toString(),
      discount: order.discount.toString(),
      grandTotal: order.grandTotal.toString(),
      dueAmount: order.dueAmount.toString(),
      lines: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productName: item.productName || '',
        quantity: item.quantity,
        unitPrice: item.unitPrice.toString(),
        discountType: item.discountType || 'NONE',
        discountValue: item.discountValue.toString(),
        discountedPrice: '',
        lineTotal: item.amount.toString() || item.unitPrice.toString(),
        taxable: true,
      })),
      invoice: undefined,
      payment: undefined,
    }));
  }

  async get(context: TenantContext, id: string) {
    const order = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.posOrder.findFirst({
        where: { id, organizationId: context.organizationId },
        include: {
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
      }),
    );
    if (!order) throw notFound('ORDER_NOT_FOUND', 'Order not found');
    this.tenants.assertOutletAccess(context, order.outletId);
    return {
      id: order.id,
      organizationId: order.organizationId,
      outletId: order.outletId,
      status: order.status,
      source: order.source,
      currency: order.currency,
      customerName: order.customerName,
      memberId: order.memberId,
      subtotal: order.subtotal.toString(),
      tax: order.tax.toString(),
      discount: order.discount.toString(),
      grandTotal: order.grandTotal.toString(),
      dueAmount: order.dueAmount.toString(),
      lines: order.items.map((it) => ({
        id: it.id,
        productId: it.productId,
        productName: it.productName || '',
        quantity: it.quantity,
        unitPrice: it.unitPrice.toString(),
        discountType: it.discountType || 'NONE',
        discountValue: it.discountValue.toString(),
        discountedPrice: '',
        lineTotal: it.amount.toString() || it.unitPrice.toString(),
        taxable: true,
      })),
      invoice: undefined,
      payment: undefined,
    };
  }

  async complete(
    context: TenantContext,
    id: string,
    _dto: { paymentId?: string },
  ) {
    const completed = await withTenantTransaction(this.prisma, context, async (tx) => {
      const order = await tx.posOrder.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { items: { include: { product: true } } },
      });
      if (!order) throw notFound('ORDER_NOT_FOUND', 'Order not found');
      this.tenants.assertOutletAccess(context, order.outletId);

      return tx.posOrder.update({
        where: { id: order.id },
        data: { status: 'COMPLETED', completedAt: new Date() },
        include: { items: { include: { product: true } } },
      });
    });

    return {
      id: completed.id,
      organizationId: completed.organizationId,
      outletId: completed.outletId,
      status: completed.status,
      source: completed.source,
      currency: completed.currency,
      customerName: completed.customerName,
      memberId: completed.memberId,
      subtotal: completed.subtotal.toString(),
      tax: completed.tax.toString(),
      discount: completed.discount.toString(),
      grandTotal: completed.grandTotal.toString(),
      dueAmount: completed.dueAmount.toString(),
      lines: completed.items.map((it) => ({
        id: it.id,
        productId: it.productId,
        productName: it.productName || '',
        quantity: it.quantity,
        unitPrice: it.unitPrice.toString(),
        discountType: it.discountType || 'NONE',
        discountValue: it.discountValue.toString(),
        discountedPrice: '',
        lineTotal: it.amount.toString() || it.unitPrice.toString(),
        taxable: true,
      })),
      invoice: undefined,
      payment: undefined,
    };
  }
}