import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  AssignLeadDto,
  CompleteFollowUpDto,
  ConvertEnquiryDto,
  CreateEnquiryDto,
  CreateFollowUpDto,
  CreateLeadActivityDto,
  CreateLeadSourceDto,
  CreateTaskDto,
  CreateTrialDto,
  ListEnquiriesQueryDto,
  ListTasksQueryDto,
  ListTrialsQueryDto,
  UpdateEnquiryDto,
  UpdateTaskDto,
  UpdateTrialDto,
} from './crm.dto';
import { CrmService } from './crm.service';

@Controller('lead-sources')
export class LeadSourcesController {
  constructor(private readonly crm: CrmService) {}

  @Get()
  @RequirePermissions('enquiries.view')
  list(@Req() request: Request): Promise<unknown[]> {
    return this.crm.listSources(requireTenant(request));
  }

  @Post()
  @RequirePermissions('enquiries.manage')
  create(@Req() request: Request, @Body() dto: CreateLeadSourceDto): Promise<unknown> {
    return this.crm.createSource(requireTenant(request), dto);
  }
}

@Controller('enquiries')
export class EnquiriesController {
  constructor(private readonly crm: CrmService) {}

  @Get()
  @RequirePermissions('enquiries.view')
  list(@Req() request: Request, @Query() query: ListEnquiriesQueryDto): Promise<unknown> {
    return this.crm.listEnquiries(requireTenant(request), query);
  }

  @Post()
  @RequirePermissions('enquiries.manage')
  create(@Req() request: Request, @Body() dto: CreateEnquiryDto): Promise<unknown> {
    return this.crm.createEnquiry(requireTenant(request), dto);
  }

  @Get(':id')
  @RequirePermissions('enquiries.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.crm.getEnquiry(requireTenant(request), id);
  }

  @Patch(':id')
  @RequirePermissions('enquiries.manage')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateEnquiryDto,
  ): Promise<unknown> {
    return this.crm.updateEnquiry(requireTenant(request), id, dto);
  }

  @Post(':id/assign')
  @RequirePermissions('crm.assign')
  assign(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AssignLeadDto,
  ): Promise<unknown> {
    return this.crm.assign(requireTenant(request), id, dto);
  }

  @Get(':id/activities')
  @RequirePermissions('enquiries.view')
  listActivities(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.crm.listActivities(requireTenant(request), id);
  }

  @Post(':id/activities')
  @RequirePermissions('enquiries.manage')
  createActivity(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateLeadActivityDto,
  ): Promise<unknown> {
    return this.crm.createActivity(requireTenant(request), id, dto);
  }

  @Get(':id/follow-ups')
  @RequirePermissions('enquiries.view')
  listFollowUps(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.crm.listFollowUps(requireTenant(request), id);
  }

  @Post(':id/follow-ups')
  @RequirePermissions('enquiries.manage')
  createFollowUp(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateFollowUpDto,
  ): Promise<unknown> {
    return this.crm.createFollowUp(requireTenant(request), id, dto);
  }

  @Post(':id/follow-ups/:followUpId/complete')
  @RequirePermissions('enquiries.manage')
  completeFollowUp(
    @Req() request: Request,
    @Param('id') id: string,
    @Param('followUpId') followUpId: string,
    @Body() dto: CompleteFollowUpDto,
  ): Promise<unknown> {
    return this.crm.completeFollowUp(requireTenant(request), id, followUpId, dto);
  }

  @Post(':id/convert')
  @RequirePermissions('enquiries.manage')
  convert(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: ConvertEnquiryDto,
  ): Promise<unknown> {
    return this.crm.convert(requireTenant(request), id, dto);
  }
}

@Controller('crm')
export class CrmDashboardController {
  constructor(private readonly crm: CrmService) {}

  @Get('pipeline')
  @RequirePermissions('enquiries.view')
  pipeline(@Req() request: Request): Promise<unknown[]> {
    return this.crm.pipeline(requireTenant(request));
  }

  @Get('tasks')
  @RequirePermissions('enquiries.view')
  listTasks(@Req() request: Request, @Query() query: ListTasksQueryDto): Promise<unknown[]> {
    return this.crm.listTasks(requireTenant(request), query);
  }

  @Post('tasks')
  @RequirePermissions('enquiries.manage')
  createTask(@Req() request: Request, @Body() dto: CreateTaskDto): Promise<unknown> {
    return this.crm.createTask(requireTenant(request), dto);
  }

  @Patch('tasks/:id')
  @RequirePermissions('enquiries.manage')
  updateTask(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTaskDto,
  ): Promise<unknown> {
    return this.crm.updateTask(requireTenant(request), id, dto);
  }
}

@Controller('trials')
export class TrialsController {
  constructor(private readonly crm: CrmService) {}

  @Get()
  @RequirePermissions('enquiries.view')
  list(@Req() request: Request, @Query() query: ListTrialsQueryDto): Promise<unknown[]> {
    return this.crm.listTrials(requireTenant(request), query);
  }

  @Post()
  @RequirePermissions('enquiries.manage')
  create(@Req() request: Request, @Body() dto: CreateTrialDto): Promise<unknown> {
    return this.crm.createTrial(requireTenant(request), dto);
  }

  @Patch(':id')
  @RequirePermissions('enquiries.manage')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTrialDto,
  ): Promise<unknown> {
    return this.crm.updateTrial(requireTenant(request), id, dto);
  }
}
