import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import type { CreateInvoiceDto, CreditNoteDto, InvoiceQueryDto } from './invoices.dto';
import { calculateInvoiceTotals, indianFiscalYear } from './invoice-tax';
import { renderInvoicePdf } from './invoice-pdf';

type InvoiceWithRelations = Prisma.InvoiceGetPayload<{
  include: { items: true; allocations: true; creditNotes: true };
}>;

const D = (value: Prisma.Decimal): string => value.toFixed(2);
const notFound = (): NotFoundException =>
  new NotFoundException({ code: 'INVOICE_NOT_FOUND', message: 'Invoice not found' });

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
    private readonly events: OutboxPublisherService,
  ) {}

  async list(context: TenantContext, query: InvoiceQueryDto): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);

    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const where: Prisma.InvoiceWhereInput = {
        organizationId: context.organizationId,
        ...(query.memberId !== undefined ? { memberId: query.memberId } : {}),
        ...(query.outletId !== undefined ? { outletId: query.outletId } : {}),
        ...(query.status !== undefined ? { status: query.status as Prisma.EnumInvoiceStatusFilter } : {}),
        ...(query.from !== undefined || query.to !== undefined
          ? {
              issuedAt: {
                ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                ...(query.to !== undefined ? { lt: new Date(query.to) } : {}),
              },
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        tx.invoice.findMany({
          where,
          include: { items: true, allocations: true, creditNotes: true },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.invoice.count({ where }),
      ]);
      return { items, total };
    });
    return {
      data: result.items.map((invoice) => this.map(invoice, false)),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    const invoice = await this.find(context, id);
    this.tenants.assertOutletAccess(context, invoice.outletId);
    return this.map(invoice, true);
  }

  /** Guessed invoice numbers must look absent outside the tenant. */
  async getByNumber(context: TenantContext, number: string): Promise<unknown> {
    const invoice = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.invoice.findFirst({
        where: { organizationId: context.organizationId, invoiceNumber: number },
        include: { items: true, allocations: true, creditNotes: true },
      }),
    );
    if (!invoice) throw notFound();
    this.tenants.assertOutletAccess(context, invoice.outletId);
    return this.map(invoice, true);
  }

  async create(context: TenantContext, dto: CreateInvoiceDto): Promise<unknown> {
    if (dto.outletId !== undefined) this.tenants.assertOutletAccess(context, dto.outletId);
    const invoice = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.outletId !== undefined) await this.assertOutlet(tx, context, dto.outletId);
      if (dto.memberId !== undefined) await this.assertMember(tx, context, dto.memberId);
      for (const item of dto.items) {
        if (item.itemType !== 'MANUAL' && item.itemId !== undefined) {
          const version = await tx.membershipPlanVersion.findFirst({
            where: { id: item.itemId, organizationId: context.organizationId },
            select: { id: true },
          });
          if (!version) {
            throw new NotFoundException({
              code: 'MEMBERSHIP_PLAN_VERSION_NOT_FOUND',
              message: 'Membership plan version not found',
            });
          }
        }
      }

      const organization = await tx.organization.findFirst({
        where: { id: context.organizationId },
        select: { stateCode: true, logoUrl: true },
      });
      const organizationSettings = await tx.organizationSettings.findUnique({
        where: { organizationId: context.organizationId },
      });
      let totals;
      try {
        totals = calculateInvoiceTotals(dto.items, organization?.stateCode ?? null, dto.customerStateCode);
      } catch (error) {
        if (error instanceof Error && error.message === 'ORG_STATE_CODE_REQUIRED') {
          throw new UnprocessableEntityException({
            code: 'ORG_STATE_CODE_REQUIRED',
            message: 'Configure the organization and customer state codes before taxing an invoice',
          });
        }
        throw error;
      }

      const fiscalYear = indianFiscalYear(new Date());
      const prefix = await this.invoicePrefix(tx, context.organizationId);
      const number = await this.nextNumber(tx, context.organizationId, fiscalYear, prefix);
      const invoiceNumber = `INV/${fiscalYear}/${prefix}/${String(number).padStart(6, '0')}`;
      const issuing = dto.issue === true;

      const created = await tx.invoice.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          invoiceNumber,
          fiscalYear,
          ...(dto.outletId !== undefined ? { outletId: dto.outletId } : {}),
          ...(dto.memberId !== undefined ? { memberId: dto.memberId } : {}),
          customerName: dto.customerName,
          customerStateCode: dto.customerStateCode ?? null,
          // Items must be inserted while the invoice is still a draft: the
          // database freezes invoice items as soon as the status leaves DRAFT.
          status: 'DRAFT',
          subtotal: new Prisma.Decimal(totals.subtotal),
          tax: new Prisma.Decimal(totals.tax),
          total: new Prisma.Decimal(totals.total),
          ...(totals.breakup ? { taxBreakupJson: totals.breakup as unknown as Prisma.InputJsonValue } : {}),
          currency: context.currency,
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.dueAt !== undefined ? { dueAt: new Date(dto.dueAt) } : {}),
          createdBy: context.userId,
          items: {
            create: totals.items.map((item) => ({
              id: randomUUID(),
              itemType: item.itemType,
              itemId: item.itemId ?? undefined,
              description: item.description,
              quantity: new Prisma.Decimal(item.quantity),
              unitPrice: new Prisma.Decimal(item.unitPrice),
              taxRate: new Prisma.Decimal(item.taxRate),
              taxAmount: new Prisma.Decimal(item.taxAmount),
              hsnSacCode: item.hsnSacCode ?? undefined,
              amount: new Prisma.Decimal(item.amount),
            })),
          },
        },
        include: { items: true, allocations: true, creditNotes: true },
      });

      const finalInvoice = issuing
        ? await tx.invoice.update({
            where: { id: created.id },
            data: { status: 'ISSUED', issuedAt: new Date() },
            include: { items: true, allocations: true, creditNotes: true },
          })
        : created;
      if (issuing) {
        await this.writeEvent(tx, context, 'invoice.issued', finalInvoice.id, finalInvoice.invoiceNumber);
      }
      return finalInvoice;
    });
    await this.writeAudit(context, 'invoice.created', invoice.id);
    if (dto.issue === true) await this.writeAudit(context, 'invoice.issued', invoice.id);
    return this.map(invoice as InvoiceWithRelations, true);
  }

  async issue(context: TenantContext, id: string): Promise<unknown> {
    const current = await this.find(context, id);
    if (current.status !== 'DRAFT') {
      throw new ConflictException({
        code: 'INVOICE_ALREADY_ISSUED',
        message: 'Only a draft invoice can be issued',
      });
    }
    const invoice = await withTenantTransaction(this.prisma, context, async (tx) => {
      const updated = await tx.invoice.update({
        where: { id },
        data: { status: 'ISSUED', issuedAt: new Date() },
        include: { items: true, allocations: true, creditNotes: true },
      });
      await this.writeEvent(tx, context, 'invoice.issued', updated.id, updated.invoiceNumber);
      return updated;
    });
    await this.writeAudit(context, 'invoice.issued', id);
    return this.map(invoice, true);
  }

  async pdf(context: TenantContext, id: string): Promise<Buffer> {
    const invoice = await this.find(context, id);
    this.tenants.assertOutletAccess(context, invoice.outletId);
    const organizationSettings = await withTenantTransaction(this.prisma, context, async (tx) =>
      tx.organizationSettings.findUnique({ where: { organizationId: invoice.organizationId } })
    );
    return renderInvoicePdf({
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      customerName: invoice.customerName,
      subtotal: D(invoice.subtotal),
      tax: D(invoice.tax),
      total: D(invoice.total),
      currency: invoice.currency,
      issuedAt: invoice.issuedAt?.toISOString() ?? null,
      items: invoice.items.map((item) => ({
        description: item.description,
        quantity: D(item.quantity),
        unitPrice: D(item.unitPrice),
        taxRate: D(item.taxRate),
        amount: D(item.amount),
      })),
      organizationName: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationName?.toString() ?? '',
      organizationLogo: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationLogo?.toString() ?? '',
      organizationAddress: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationAddress?.toString() ?? '',
      organizationEmail: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationEmail?.toString() ?? '',
      organizationWebsite: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationWebsite?.toString() ?? '',
      organizationWhatsApp: (organizationSettings?.settingsJson as Record<string, unknown> | undefined)?.organizationWhatsApp?.toString() ?? '',
    });
  }

  async addCreditNote(
    context: TenantContext,
    id: string,
    dto: CreditNoteDto,
  ): Promise<unknown> {
    const invoice = await withTenantTransaction(this.prisma, context, async (tx) => {
      const found = await tx.invoice.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { allocations: true, creditNotes: true },
      });
      if (!found) throw notFound();
      const amount = new Prisma.Decimal(dto.amount);
      const allocated = found.allocations.reduce(
        (total, item) => total.plus(item.allocatedAmount),
        new Prisma.Decimal(0),
      );
      const credited = found.creditNotes.reduce(
        (total, item) => total.plus(item.amount),
        new Prisma.Decimal(0),
      );
      if (amount.greaterThan(found.total.minus(allocated).minus(credited))) {
        throw new UnprocessableEntityException({
          code: 'CREDIT_NOTE_EXCEEDS_DUE',
          message: 'Credit note cannot exceed the invoice amount due',
        });
      }
      return tx.creditNote.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          number: dto.number,
          invoiceId: id,
          amount,
          ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          createdBy: context.userId,
        },
      });
    });
    await this.writeAudit(context, 'invoice.credit_note_created', invoice.id, 'invoice');
    return { id: invoice.id, number: invoice.number, amount: D(invoice.amount) };
  }

  private async find(context: TenantContext, id: string): Promise<InvoiceWithRelations> {
    const invoice = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.invoice.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { items: true, allocations: true, creditNotes: true },
      }),
    );
    if (!invoice) throw notFound();
    return invoice;
  }

  private async invoicePrefix(tx: TenantPrismaClient, organizationId: string): Promise<string> {
    const settings = await tx.organizationSettings.findUnique({
      where: { organizationId },
      select: { settingsJson: true },
    });
    const value = (settings?.settingsJson as { invoicePrefix?: unknown } | null)?.invoicePrefix;
    return typeof value === 'string' && value.trim()
      ? value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) || 'GYM'
      : 'GYM';
  }

  private async nextNumber(
    tx: TenantPrismaClient,
    organizationId: string,
    fiscalYear: string,
    prefix: string,
  ): Promise<number> {
    await tx.invoiceSequence.upsert({
      where: { organizationId_fiscalYear_prefix: { organizationId, fiscalYear, prefix } },
      create: { id: randomUUID(), organizationId, fiscalYear, prefix, nextNumber: 1 },
      update: {},
    });
    const rows = await tx.$queryRaw<Array<{ nextNumber: number }>>`
      SELECT "nextNumber" FROM "invoice_sequences"
      WHERE "organizationId" = ${organizationId}::uuid
        AND "fiscalYear" = ${fiscalYear}
        AND "prefix" = ${prefix}
      FOR UPDATE
    `;
    const nextNumber = rows[0]?.nextNumber;
    if (nextNumber === undefined) throw new Error('Invoice sequence disappeared inside transaction');
    await tx.invoiceSequence.update({
      where: { organizationId_fiscalYear_prefix: { organizationId, fiscalYear, prefix } },
      data: { nextNumber: { increment: 1 } },
    });
    return nextNumber;
  }

  private async assertOutlet(
    tx: TenantPrismaClient,
    context: TenantContext,
    outletId: string,
  ): Promise<void> {
    const outlet = await tx.outlet.findFirst({
      where: { id: outletId, organizationId: context.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!outlet) {
      throw new NotFoundException({ code: 'OUTLET_NOT_FOUND', message: 'Outlet not found' });
    }
  }

  private async assertMember(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
  ): Promise<void> {
    const member = await tx.member.findFirst({
      where: { id: memberId, organizationId: context.organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!member) {
      throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });
    }
  }

  private map(invoice: InvoiceWithRelations, includeItems: boolean): unknown {
    const allocated = invoice.allocations.reduce(
      (total, item) => total.plus(item.allocatedAmount),
      new Prisma.Decimal(0),
    );
    const credited = invoice.creditNotes.reduce(
      (total, item) => total.plus(item.amount),
      new Prisma.Decimal(0),
    );
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      fiscalYear: invoice.fiscalYear,
      outletId: invoice.outletId,
      memberId: invoice.memberId,
      customerName: invoice.customerName,
      customerStateCode: invoice.customerStateCode,
      status: invoice.status,
      subtotal: D(invoice.subtotal),
      tax: D(invoice.tax),
      total: D(invoice.total),
      amountDue: D(invoice.total.minus(allocated).minus(credited)),
      taxBreakup: invoice.taxBreakupJson ?? null,
      currency: invoice.currency,
      notes: invoice.notes,
      issuedAt: invoice.issuedAt?.toISOString() ?? null,
      dueAt: invoice.dueAt?.toISOString() ?? null,
      ...(includeItems
        ? {
            items: invoice.items.map((item) => ({
              id: item.id,
              itemType: item.itemType,
              itemId: item.itemId,
              description: item.description,
              quantity: D(item.quantity),
              unitPrice: D(item.unitPrice),
              taxRate: D(item.taxRate),
              taxAmount: D(item.taxAmount),
              hsnSacCode: item.hsnSacCode,
              amount: D(item.amount),
            })),
          }
        : {}),
    };
  }

  private async writeEvent(
    tx: TenantPrismaClient,
    context: TenantContext,
    eventType: string,
    entityId: string,
    invoiceNumber: string,
  ): Promise<void> {
    await this.events.publishIfAbsent(tx, context.organizationId, {
      type: eventType,
      entityType: 'invoice',
      entityId,
      payload: { invoiceNumber },
      idempotencyKey: `${eventType}:${entityId}`,
    });
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType = 'invoice',
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
