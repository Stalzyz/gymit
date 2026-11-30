import { Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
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
import type {
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  FinanceRangeQueryDto,
  FinanceReportQueryDto,
  UpdateExpenseDto,
} from './finance.dto';
import { LEDGER_CODES, LedgerService } from './ledger.service';

const zero = new Prisma.Decimal(0);
const sum = (values: Prisma.Decimal[]): Prisma.Decimal =>
  values.reduce((total, value) => total.plus(value), zero);
const str = (value: Prisma.Decimal): string => value.toFixed(2);

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });

const paymentAccountCode = (method: string): string => {
  if (method === 'BANK_TRANSFER') return LEDGER_CODES.BANK;
  if (method === 'UPI' || method === 'CARD' || method === 'GATEWAY') {
    return LEDGER_CODES.GATEWAY_CLEARING;
  }
  return LEDGER_CODES.CASH;
};

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly ledgerService: LedgerService,
    private readonly audit: AuditService,
    private readonly events: OutboxPublisherService,
  ) {}

  async overview(context: TenantContext): Promise<unknown> {
    const totals = await withTenantTransaction(this.prisma, context, async (tx) => {
      const [payments, refunds, invoices, creditNotes, expenses, revenueLines] = await Promise.all([
        tx.payment.findMany({
          where: { organizationId: context.organizationId, status: 'CAPTURED' },
          select: { amount: true },
        }),
        tx.refund.findMany({
          where: { organizationId: context.organizationId, status: { not: 'FAILED' } },
          select: { amount: true },
        }),
        tx.invoice.findMany({
          where: { organizationId: context.organizationId, status: { not: 'VOID' } },
          select: {
            total: true,
            allocations: { select: { allocatedAmount: true } },
            creditNotes: { select: { amount: true } },
          },
        }),
        tx.creditNote.findMany({
          where: { organizationId: context.organizationId },
          select: { amount: true },
        }),
        tx.expense.findMany({
          where: { organizationId: context.organizationId },
          select: { amount: true },
        }),
        tx.journalLine.findMany({
          where: {
            organizationId: context.organizationId,
            credit: { gt: 0 },
            entry: { status: 'POSTED' },
            ledgerAccount: { accountCode: LEDGER_CODES.REVENUE },
          },
          select: { credit: true },
        }),
      ]);

      const invoiced = sum(invoices.map((invoice) => invoice.total));
      const amountDue = sum(
        invoices.map((invoice) =>
          invoice.total
            .minus(sum(invoice.allocations.map((allocation) => allocation.allocatedAmount)))
            .minus(sum(invoice.creditNotes.map((note) => note.amount))),
        ),
      );
      return {
        collected: sum(payments.map((payment) => payment.amount)),
        refunded: sum(refunds.map((refund) => refund.amount)),
        invoiced,
        amountDue,
        creditNotes: sum(creditNotes.map((note) => note.amount)),
        expenses: sum(expenses.map((expense) => expense.amount)),
        revenue: sum(revenueLines.map((line) => line.credit)),
      };
    });

    return {
      currency: context.currency,
      collected: str(totals.collected),
      refunded: str(totals.refunded),
      invoiced: str(totals.invoiced),
      amountDue: str(totals.amountDue),
      expenses: str(totals.expenses),
      revenue: str(totals.revenue),
    };
  }

  async ledger(context: TenantContext, query: FinanceRangeQueryDto): Promise<unknown[]> {
    const entries = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.journalEntry.findMany({
        where: {
          organizationId: context.organizationId,
          status: 'POSTED',
          ...(query.from !== undefined || query.to !== undefined
            ? {
                entryDate: {
                  ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                  ...(query.to !== undefined ? { lt: new Date(query.to) } : {}),
                },
              }
            : {}),
          ...(query.accountId !== undefined
            ? { lines: { some: { ledgerAccountId: query.accountId } } }
            : {}),
        },
        include: { lines: { orderBy: { id: 'asc' } } },
        orderBy: { entryDate: 'desc' },
        take: Math.min(query.limit ?? 100, 100),
        skip: ((query.page ?? 1) - 1) * Math.min(query.limit ?? 100, 100),
      }),
    );
    return entries.map((entry) => this.mapJournal(entry));
  }

  async journalEntries(context: TenantContext): Promise<unknown[]> {
    const entries = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.journalEntry.findMany({
        where: { organizationId: context.organizationId, status: 'POSTED' },
        include: { lines: { orderBy: { id: 'asc' } } },
        orderBy: { entryDate: 'desc' },
      }),
    );
    return entries.map((entry) => this.mapJournal(entry));
  }

  async reverseJournalEntry(
    context: TenantContext,
    id: string,
    reason: string,
  ): Promise<unknown> {
    const entryId = await withTenantTransaction(this.prisma, context, async (tx) => {
      const target = await tx.journalEntry.findFirst({
        where: { id, organizationId: context.organizationId, status: 'POSTED' },
        select: { reference: true },
      });
      if (!target) throw notFound('JOURNAL_ENTRY_NOT_FOUND', 'Journal entry not found');
      if (target.reference?.startsWith('reverse:')) {
        throw new Error('A reversing entry cannot itself be reversed');
      }
      return this.ledgerService.reverse(tx, context, id);
    });
    if (!entryId) return { success: true };
    await this.writeAudit(context, 'finance.journal_reversed', entryId, 'journal_entry', reason);
    return { success: true, reversalId: entryId };
  }

  async reports(context: TenantContext, query: FinanceReportQueryDto): Promise<unknown[]> {
    if (query.type === 'outstanding') return this.outstandingReport(context);
    return this.incomeExpenseReport(context, query);
  }

  async categories(context: TenantContext): Promise<unknown[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.expenseCategory.findMany({
        where: { organizationId: context.organizationId },
        orderBy: { name: 'asc' },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ledgerAccountId: row.ledgerAccountId,
    }));
  }

  async createCategory(context: TenantContext, dto: CreateExpenseCategoryDto): Promise<unknown> {
    const category = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.ledgerAccountId !== undefined) {
        const account = await tx.ledgerAccount.findFirst({
          where: { id: dto.ledgerAccountId, organizationId: context.organizationId },
          select: { id: true },
        });
        if (!account) throw notFound('LEDGER_ACCOUNT_NOT_FOUND', 'Ledger account not found');
      }
      return tx.expenseCategory.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          name: dto.name,
          ...(dto.ledgerAccountId !== undefined ? { ledgerAccountId: dto.ledgerAccountId } : {}),
        },
      });
    });
    await this.writeAudit(context, 'expense_category.created', category.id, 'expense_category');
    return { id: category.id, name: category.name, ledgerAccountId: category.ledgerAccountId };
  }

  async expenses(context: TenantContext, query: FinanceRangeQueryDto): Promise<unknown[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.expense.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.outletId !== undefined ? { outletId: query.outletId } : {}),
          ...(query.from !== undefined || query.to !== undefined
            ? {
                date: {
                  ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                  ...(query.to !== undefined ? { lt: new Date(query.to) } : {}),
                },
              }
            : {}),
        },
        orderBy: { date: 'desc' },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      outletId: row.outletId,
      categoryId: row.categoryId,
      amount: str(row.amount),
      date: row.date.toISOString().slice(0, 10),
      paymentMethod: row.paymentMethod,
      description: row.description,
      fileKey: row.fileKey,
      isRecurring: row.isRecurring,
    }));
  }

  async createExpense(context: TenantContext, dto: CreateExpenseDto): Promise<unknown> {
    if (dto.outletId !== undefined) this.tenants.assertOutletAccess(context, dto.outletId);
    const expense = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.outletId !== undefined) await this.assertOutlet(tx, context, dto.outletId);
      const category = dto.categoryId
        ? await tx.expenseCategory.findFirst({
            where: { id: dto.categoryId, organizationId: context.organizationId },
            include: { ledgerAccount: { select: { id: true, accountCode: true } } },
          })
        : null;
      if (dto.categoryId !== undefined && !category) {
        throw notFound('EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
      }
      const created = await tx.expense.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          ...(dto.outletId !== undefined ? { outletId: dto.outletId } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          amount: new Prisma.Decimal(dto.amount),
          date: new Date(dto.date),
          paymentMethod: (dto.paymentMethod ?? 'CASH') as PaymentMethod,
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.fileKey !== undefined ? { fileKey: dto.fileKey } : {}),
          isRecurring: dto.isRecurring ?? false,
          createdBy: context.userId,
        },
      });
      await this.ledgerService.post(tx, context, {
        reference: `expense:${created.id}`,
        entryDate: created.date,
        description: `Expense ${created.description ?? created.id}`,
        lines: [
          {
            ...(category?.ledgerAccount
              ? { ledgerAccountId: category.ledgerAccount.id }
              : { accountCode: LEDGER_CODES.OPERATING_EXPENSE }),
            debit: str(created.amount),
          },
          {
            accountCode: paymentAccountCode(created.paymentMethod),
            credit: str(created.amount),
          },
        ],
      });
      await this.emit(tx, context, 'expense.created', created.id, {
        amount: str(created.amount),
        date: dto.date,
      });
      return created;
    });
    await this.writeAudit(context, 'expense.created', expense.id, 'expense');
    return this.mapExpense(expense);
  }

  async updateExpense(context: TenantContext, id: string, dto: UpdateExpenseDto): Promise<unknown> {
    if (dto.outletId !== undefined) this.tenants.assertOutletAccess(context, dto.outletId);
    const expense = await withTenantTransaction(this.prisma, context, async (tx) => {
      const current = await tx.expense.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!current) throw notFound('EXPENSE_NOT_FOUND', 'Expense not found');
      if (dto.outletId !== undefined) await this.assertOutlet(tx, context, dto.outletId);
      if (dto.categoryId !== undefined) {
        const category = await tx.expenseCategory.findFirst({
          where: { id: dto.categoryId, organizationId: context.organizationId },
          select: { id: true },
        });
        if (!category) throw notFound('EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
      }
      return tx.expense.update({
        where: { id },
        data: {
          ...(dto.outletId !== undefined ? { outletId: dto.outletId } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.amount !== undefined ? { amount: new Prisma.Decimal(dto.amount) } : {}),
          ...(dto.date !== undefined ? { date: new Date(dto.date) } : {}),
          ...(dto.paymentMethod !== undefined
            ? { paymentMethod: dto.paymentMethod as PaymentMethod }
            : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.fileKey !== undefined ? { fileKey: dto.fileKey } : {}),
          ...(dto.isRecurring !== undefined ? { isRecurring: dto.isRecurring } : {}),
        },
      });
    });
    await this.writeAudit(context, 'expense.updated', id, 'expense');
    return this.mapExpense(expense);
  }

  private async incomeExpenseReport(
    context: TenantContext,
    query: FinanceReportQueryDto,
  ): Promise<unknown[]> {
    const lines = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.journalLine.findMany({
        where: {
          organizationId: context.organizationId,
          entry: {
            status: 'POSTED',
            ...(query.from !== undefined || query.to !== undefined
              ? {
                  entryDate: {
                    ...(query.from !== undefined ? { gte: new Date(query.from) } : {}),
                    ...(query.to !== undefined ? { lt: new Date(query.to) } : {}),
                  },
                }
              : {}),
          },
        },
        select: {
          debit: true,
          credit: true,
          entry: { select: { entryDate: true } },
          ledgerAccount: { select: { accountCode: true, accountType: true } },
        },
      }),
    );

    const byMonth = new Map<string, { income: Prisma.Decimal; expenses: Prisma.Decimal }>();
    for (const line of lines) {
      const period = line.entry.entryDate.toISOString().slice(0, 7);
      const bucket = byMonth.get(period) ?? { income: zero, expenses: zero };
      if (line.ledgerAccount.accountCode === LEDGER_CODES.REVENUE) {
        bucket.income = bucket.income.plus(line.credit);
      }
      if (line.ledgerAccount.accountType === 'EXPENSE') {
        bucket.expenses = bucket.expenses.plus(line.debit);
      }
      byMonth.set(period, bucket);
    }
    return [...byMonth.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, bucket]) => ({
        period,
        income: str(bucket.income),
        expenses: str(bucket.expenses),
        net: str(bucket.income.minus(bucket.expenses)),
      }));
  }

  private async outstandingReport(context: TenantContext): Promise<unknown[]> {
    const invoices = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.invoice.findMany({
        where: { organizationId: context.organizationId, status: { not: 'VOID' } },
        select: {
          fiscalYear: true,
          total: true,
          allocations: { select: { allocatedAmount: true } },
          creditNotes: { select: { amount: true } },
        },
      }),
    );
    const byYear = new Map<string, Prisma.Decimal>();
    for (const invoice of invoices) {
      const due = invoice.total
        .minus(sum(invoice.allocations.map((item) => item.allocatedAmount)))
        .minus(sum(invoice.creditNotes.map((item) => item.amount)));
      byYear.set(invoice.fiscalYear, (byYear.get(invoice.fiscalYear) ?? zero).plus(due));
    }
    return [...byYear.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, due]) => ({ period, income: str(due), expenses: '0.00', net: str(due) }));
  }

  private mapJournal(entry: {
    id: string;
    reference: string | null;
    entryDate: Date;
    status: string;
    description: string | null;
    postedAt: Date | null;
    lines: Array<{
      id: string;
      ledgerAccountId: string;
      debit: Prisma.Decimal;
      credit: Prisma.Decimal;
      description: string | null;
    }>;
  }): unknown {
    return {
      id: entry.id,
      reference: entry.reference,
      entryDate: entry.entryDate.toISOString().slice(0, 10),
      status: entry.status,
      description: entry.description,
      postedAt: entry.postedAt?.toISOString() ?? null,
      lines: entry.lines.map((line) => ({
        id: line.id,
        ledgerAccountId: line.ledgerAccountId,
        debit: str(line.debit),
        credit: str(line.credit),
        description: line.description,
      })),
    };
  }

  private mapExpense(expense: {
    id: string;
    outletId: string | null;
    categoryId: string | null;
    amount: Prisma.Decimal;
    date: Date;
    paymentMethod: string;
    description: string | null;
    fileKey: string | null;
    isRecurring: boolean;
  }): unknown {
    return {
      id: expense.id,
      outletId: expense.outletId,
      categoryId: expense.categoryId,
      amount: str(expense.amount),
      date: expense.date.toISOString().slice(0, 10),
      paymentMethod: expense.paymentMethod,
      description: expense.description,
      fileKey: expense.fileKey,
      isRecurring: expense.isRecurring,
    };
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
    if (!outlet) throw notFound('OUTLET_NOT_FOUND', 'Outlet not found');
  }

  private async emit(
    tx: TenantPrismaClient,
    context: TenantContext,
    eventType: string,
    entityId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    await this.events.publishIfAbsent(tx, context.organizationId, {
      type: eventType,
      entityType: eventType.split('.')[0] ?? 'unknown',
      entityId,
      payload,
      idempotencyKey: `${eventType}:${entityId}`,
    });
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType: string,
    reason?: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(reason !== undefined ? { reason } : {}),
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
