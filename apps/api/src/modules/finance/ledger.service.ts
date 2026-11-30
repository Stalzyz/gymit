import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { TenantContext } from '@gym-saas/types';

/** Webhook processing has a system actor; it still needs a tenant + currency. */
export type FinanceActor = Pick<
  TenantContext,
  'organizationId' | 'userId' | 'requestId' | 'currency'
>;
import { randomUUID } from 'node:crypto';
import type { TenantPrismaClient } from '../../platform/database/tenant-transaction';

export const LEDGER_CODES = {
  CASH: 'CASH',
  BANK: 'BANK',
  GATEWAY_CLEARING: 'GATEWAY_CLEARING',
  REVENUE: 'REVENUE',
  REFUNDS: 'REFUNDS',
  OPERATING_EXPENSE: 'OPERATING_EXPENSE',
} as const;

export interface JournalLineInput {
  accountCode?: string;
  ledgerAccountId?: string;
  debit?: string;
  credit?: string;
  description?: string;
}

export interface JournalPostInput {
  reference: string;
  entryDate: Date;
  description?: string;
  lines: JournalLineInput[];
}

const decimal = (value: string | undefined): Prisma.Decimal => new Prisma.Decimal(value ?? '0');

/**
 * The single posting path for gym finance. It creates a balanced DRAFT entry,
 * adds its lines, then posts it; the database trigger re-checks balance and makes
 * a POSTED entry immutable. Corrections are explicit reversing entries only.
 */
@Injectable()
export class LedgerService {
  async ensureChart(tx: TenantPrismaClient, organizationId: string): Promise<void> {
    const accounts: Array<{
      accountCode: string;
      name: string;
      accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
    }> = [
      { accountCode: LEDGER_CODES.CASH, name: 'Cash', accountType: 'ASSET' },
      { accountCode: LEDGER_CODES.BANK, name: 'Bank', accountType: 'ASSET' },
      {
        accountCode: LEDGER_CODES.GATEWAY_CLEARING,
        name: 'Payment Gateway Clearing',
        accountType: 'ASSET',
      },
      { accountCode: LEDGER_CODES.REVENUE, name: 'Gym Revenue', accountType: 'REVENUE' },
      { accountCode: LEDGER_CODES.REFUNDS, name: 'Refunds and Returns', accountType: 'ASSET' },
      {
        accountCode: LEDGER_CODES.OPERATING_EXPENSE,
        name: 'Operating Expenses',
        accountType: 'EXPENSE',
      },
    ];

    for (const account of accounts) {
      await tx.ledgerAccount.upsert({
        where: {
          organizationId_accountCode: { organizationId, accountCode: account.accountCode },
        },
        create: { id: randomUUID(), organizationId, ...account, isSystem: true },
        update: {},
      });
    }
  }

  async post(tx: TenantPrismaClient, context: FinanceActor, input: JournalPostInput): Promise<string | null> {
    const existing = await tx.journalEntry.findFirst({
      where: { organizationId: context.organizationId, reference: input.reference },
      select: { id: true },
    });
    if (existing) return null;

    const totalDebit = input.lines.reduce((sum, line) => sum.plus(decimal(line.debit)), new Prisma.Decimal(0));
    const totalCredit = input.lines.reduce(
      (sum, line) => sum.plus(decimal(line.credit)),
      new Prisma.Decimal(0),
    );
    if (totalDebit.isZero() || !totalDebit.equals(totalCredit)) {
      throw new Error('journal entry must balance before posting');
    }

    await this.ensureChart(tx, context.organizationId);
    const codes = [
      ...new Set(input.lines.map((line) => line.accountCode).filter((code): code is string => !!code)),
    ];
    const accounts = codes.length
      ? await tx.ledgerAccount.findMany({
          where: { organizationId: context.organizationId, accountCode: { in: codes } },
          select: { id: true, accountCode: true },
        })
      : [];
    const byCode = new Map(accounts.map((account) => [account.accountCode, account.id]));
    if (codes.some((code) => !byCode.has(code))) {
      throw new Error('ledger account is not configured for this organization');
    }

    const entry = await tx.journalEntry.create({
      data: {
        id: randomUUID(),
        organizationId: context.organizationId,
        reference: input.reference,
        entryDate: input.entryDate,
        status: 'DRAFT',
        ...(input.description !== undefined ? { description: input.description } : {}),
        createdBy: context.userId,
      },
    });

    await tx.journalLine.createMany({
      data: input.lines.map((line) => ({
        id: randomUUID(),
        organizationId: context.organizationId,
        journalEntryId: entry.id,
        ledgerAccountId: line.ledgerAccountId ?? byCode.get(line.accountCode ?? '') ?? '',
        debit: decimal(line.debit),
        credit: decimal(line.credit),
        ...(line.description !== undefined ? { description: line.description } : {}),
      })),
    });

    await tx.journalEntry.update({
      where: { id: entry.id },
      data: { status: 'POSTED' },
    });
    return entry.id;
  }

  /** Corrections never mutate an existing POSTED entry. */
  async reverse(
    tx: TenantPrismaClient,
    context: FinanceActor,
    entryId: string,
  ): Promise<string | null> {
    const original = await tx.journalEntry.findFirst({
      where: { id: entryId, organizationId: context.organizationId, status: 'POSTED' },
      include: { lines: { include: { ledgerAccount: true } } },
    });
    if (!original) return null;

    return this.post(tx, context, {
      reference: `reverse:${original.reference ?? original.id}`,
      entryDate: new Date(),
      description: `Reversal of ${original.reference ?? original.id}`,
      lines: original.lines.map((line) => ({
        accountCode: line.ledgerAccount.accountCode,
        debit: line.credit.toString(),
        credit: line.debit.toString(),
      })),
    });
  }
}
