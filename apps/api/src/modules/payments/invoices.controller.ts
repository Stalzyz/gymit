import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  CreateInvoiceDto,
  CreditNoteDto,
  InvoiceQueryDto,
} from './invoices.dto';
import { InvoicesService } from './invoices.service';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  @RequirePermissions('payments.view')
  list(@Req() request: Request, @Query() query: InvoiceQueryDto): Promise<unknown> {
    return this.invoices.list(requireTenant(request), query);
  }

  @Post()
  @RequirePermissions('payments.create')
  create(@Req() request: Request, @Body() dto: CreateInvoiceDto): Promise<unknown> {
    return this.invoices.create(requireTenant(request), dto);
  }

  @Get('by-number/:number')
  @RequirePermissions('payments.view')
  getByNumber(@Req() request: Request, @Param('number') number: string): Promise<unknown> {
    return this.invoices.getByNumber(requireTenant(request), number);
  }

  @Get(':id')
  @RequirePermissions('payments.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.invoices.get(requireTenant(request), id);
  }

  @Get(':id/pdf')
  @RequirePermissions('payments.view')
  async pdf(
    @Req() request: Request,
    @Param('id') id: string,
    @Res() response: Response,
  ): Promise<void> {
    const buffer = await this.invoices.pdf(requireTenant(request), id);
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Content-Disposition', `inline; filename="invoice-${id}.pdf"`);
    response.setHeader('Content-Length', String(buffer.length));
    response.send(buffer);
  }

  @Post(':id/issue')
  @RequirePermissions('payments.create')
  issue(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.invoices.issue(requireTenant(request), id);
  }

  @Post(':id/credit-notes')
  @RequirePermissions('payments.create')
  creditNote(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreditNoteDto,
  ): Promise<unknown> {
    return this.invoices.addCreditNote(requireTenant(request), id, dto);
  }
}
