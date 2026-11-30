import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  CreateExpenseCategoryDto,
  CreateExpenseDto,
  FinanceRangeQueryDto,
  FinanceReportQueryDto,
  ReverseJournalEntryDto,
  UpdateExpenseDto,
} from './finance.dto';
import { FinanceService } from './finance.service';

@Controller()
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('finance/overview')
  @RequirePermissions('finance.view')
  overview(@Req() request: Request): Promise<unknown> {
    return this.finance.overview(requireTenant(request));
  }

  @Get('finance/ledger')
  @RequirePermissions('finance.view')
  ledger(@Req() request: Request, @Query() query: FinanceRangeQueryDto): Promise<unknown> {
    return this.finance.ledger(requireTenant(request), query);
  }

  @Get('finance/journal-entries')
  @RequirePermissions('finance.view')
  journalEntries(@Req() request: Request): Promise<unknown> {
    return this.finance.journalEntries(requireTenant(request));
  }

  @Post('finance/journal-entries/:id/reverse')
  @RequirePermissions('finance.view')
  reverse(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: ReverseJournalEntryDto,
  ): Promise<unknown> {
    return this.finance.reverseJournalEntry(requireTenant(request), id, dto.reason);
  }

  @Get('finance/reports')
  @RequirePermissions('finance.view')
  reports(@Req() request: Request, @Query() query: FinanceReportQueryDto): Promise<unknown> {
    return this.finance.reports(requireTenant(request), query);
  }

  @Get('expense-categories')
  @RequirePermissions('finance.view')
  categories(@Req() request: Request): Promise<unknown> {
    return this.finance.categories(requireTenant(request));
  }

  @Post('expense-categories')
  @RequirePermissions('expenses.manage')
  createCategory(@Req() request: Request, @Body() dto: CreateExpenseCategoryDto): Promise<unknown> {
    return this.finance.createCategory(requireTenant(request), dto);
  }

  @Get('expenses')
  @RequirePermissions('finance.view')
  expenses(@Req() request: Request, @Query() query: FinanceRangeQueryDto): Promise<unknown> {
    return this.finance.expenses(requireTenant(request), query);
  }

  @Post('expenses')
  @RequirePermissions('expenses.manage')
  createExpense(@Req() request: Request, @Body() dto: CreateExpenseDto): Promise<unknown> {
    return this.finance.createExpense(requireTenant(request), dto);
  }

  @Patch('expenses/:id')
  @RequirePermissions('expenses.manage')
  updateExpense(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateExpenseDto,
  ): Promise<unknown> {
    return this.finance.updateExpense(requireTenant(request), id, dto);
  }
}
