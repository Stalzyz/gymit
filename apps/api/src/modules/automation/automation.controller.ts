import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AutomationGraph } from '@gym-saas/types';
import {
  RequireEntitlement,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  CreateScheduleDto, CreateWorkflowDto, DuplicateWorkflowDto, GraphDto,
  ListExecutionsDto, PublishEventDto, SetWebhookSecretDto, StartRetryDto,
  TestWorkflowDto, UpdateScheduleDto, UpdateWorkflowDto,
} from './automation.dto';
import { AutomationService } from './automation.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for automation writes',
    });
  }
  return key;
};

const expectedVersion = (request: Request): number => {
  const value = request.header('if-match');
  if (!value) {
    throw new BadRequestException({
      code: 'IF_MATCH_REQUIRED',
      message: 'If-Match header is required for workflow updates',
    });
  }
  const version = Number(value.replace(/^"|"$/g, ''));
  if (!Number.isInteger(version) || version < 1) {
    throw new BadRequestException({ code: 'INVALID_IF_MATCH', message: 'Invalid If-Match version' });
  }
  return version;
};

@Controller('automation')
@RequireEntitlement('automation')
export class AutomationController {
  constructor(private readonly automation: AutomationService) {}

  @Get('workflows')
  @RequirePermissions('automation.view')
  workflows(@Req() request: Request) {
    return this.automation.listWorkflows(requireTenant(request));
  }

  @Post('workflows')
  @RequirePermissions('automation.manage')
  createWorkflow(@Req() request: Request, @Body() body: CreateWorkflowDto) {
    idempotencyKey(request);
    return this.automation.createWorkflow(requireTenant(request), body);
  }

  @Get('workflows/:id')
  @RequirePermissions('automation.view')
  workflow(@Req() request: Request, @Param('id') id: string) {
    return this.automation.getWorkflow(requireTenant(request), id);
  }

  @Patch('workflows/:id')
  @RequirePermissions('automation.manage')
  updateWorkflow(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: UpdateWorkflowDto,
  ) {
    return this.automation.updateWorkflow(
      requireTenant(request), id, expectedVersion(request), body,
    );
  }

  @Post('workflows/:id/validate')
  @HttpCode(200)
  @RequirePermissions('automation.view')
  validate(@Body() body: GraphDto) {
    return this.automation.validateGraph(body.graph as AutomationGraph);
  }

  @Post('workflows/:id/test')
  @RequirePermissions('automation.manage')
  test(@Req() request: Request, @Param('id') id: string, @Body() body: TestWorkflowDto) {
    idempotencyKey(request);
    return this.automation.testWorkflow(requireTenant(request), id, body);
  }

  @Post('workflows/:id/publish')
  @RequirePermissions('automation.manage')
  publish(@Req() request: Request, @Param('id') id: string) {
    idempotencyKey(request);
    return this.automation.publishWorkflow(requireTenant(request), id);
  }

  @Post('workflows/:id/pause')
  @RequirePermissions('automation.manage')
  pause(@Req() request: Request, @Param('id') id: string) {
    idempotencyKey(request);
    return this.automation.pauseWorkflow(requireTenant(request), id);
  }

  @Post('workflows/:id/duplicate')
  @RequirePermissions('automation.manage')
  duplicate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: DuplicateWorkflowDto,
  ) {
    idempotencyKey(request);
    return this.automation.duplicateWorkflow(requireTenant(request), id, body.name);
  }

  @Post('workflows/:id/webhook-secret')
  @RequirePermissions('automation.manage')
  webhookSecret(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: SetWebhookSecretDto,
  ) {
    idempotencyKey(request);
    return this.automation.setWebhookSecret(
      requireTenant(request), id, body.nodeId, body.secret,
    );
  }

  @Get('workflows/:id/schedules')
  @RequirePermissions('automation.view')
  schedules(@Req() request: Request, @Param('id') id: string) {
    return this.automation.listSchedules(requireTenant(request), id);
  }

  @Post('workflows/:id/schedules')
  @RequirePermissions('automation.manage')
  createSchedule(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: CreateScheduleDto,
  ) {
    idempotencyKey(request);
    return this.automation.createSchedule(requireTenant(request), id, body);
  }

  @Patch('schedules/:id')
  @RequirePermissions('automation.manage')
  updateSchedule(@Req() request: Request, @Param('id') id: string, @Body() body: UpdateScheduleDto) {
    return this.automation.updateSchedule(requireTenant(request), id, body);
  }

  @Delete('schedules/:id')
  @RequirePermissions('automation.manage')
  deleteSchedule(@Req() request: Request, @Param('id') id: string) {
    return this.automation.deleteSchedule(requireTenant(request), id);
  }

  @Get('executions')
  @RequirePermissions('automation.view')
  executions(@Req() request: Request, @Query() query: ListExecutionsDto) {
    return this.automation.listExecutions(requireTenant(request), query);
  }

  @Get('executions/:id')
  @RequirePermissions('automation.view')
  execution(@Req() request: Request, @Param('id') id: string) {
    return this.automation.getExecution(requireTenant(request), id);
  }

  @Post('executions/:id/cancel')
  @RequirePermissions('automation.manage')
  cancel(@Req() request: Request, @Param('id') id: string) {
    idempotencyKey(request);
    return this.automation.cancelExecution(requireTenant(request), id);
  }

  @Post('executions/:id/retry')
  @RequirePermissions('automation.manage')
  retry(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: StartRetryDto,
  ) {
    idempotencyKey(request);
    return this.automation.retryExecution(requireTenant(request), id, body.nodeId);
  }

  @Get('triggers')
  @RequirePermissions('automation.view')
  triggers() {
    return this.automation.triggers();
  }

  @Get('actions')
  @RequirePermissions('automation.view')
  actions() {
    return this.automation.actions();
  }

  @Get('templates')
  @RequirePermissions('automation.view')
  templates() {
    return this.automation.templates();
  }

  @Post('events')
  @RequirePermissions('automation.manage')
  publishEvent(@Req() request: Request, @Body() body: PublishEventDto) {
    idempotencyKey(request);
    return this.automation.publishEvent(requireTenant(request), {
      eventId: body.eventId,
      type: body.type,
      version: body.version ?? 1,
      occurredAt: body.occurredAt,
      entity: body.entity as { type: string; id: string },
      ...(body.outletId ? { outletId: body.outletId } : {}),
      payload: body.payload ?? {},
      idempotencyKey: idempotencyKey(request),
    });
  }
}
