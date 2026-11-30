import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  RequireEntitlement,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  ConnectEmailDto,
  CreateEmailCampaignDto,
  EmailTemplateDto,
  ListEmailEventsDto,
  ScheduleEmailCampaignDto,
  UpdateEmailTemplateDto,
} from './email.dto';
import { EmailService } from './email.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for email campaign sends',
    });
  }
  return key;
};

@Controller('integrations/email')
@RequireEntitlement('email')
export class EmailIntegrationsController {
  constructor(private readonly email: EmailService) {}

  @Get()
  @RequirePermissions('email.manage')
  list(@Req() request: Request): Promise<unknown> {
    return this.email.list(requireTenant(request));
  }

  @Post('connect')
  @RequirePermissions('email.manage')
  connect(@Req() request: Request, @Body() dto: ConnectEmailDto): Promise<unknown> {
    return this.email.connect(requireTenant(request), dto);
  }

  @Post(':id/test')
  @RequirePermissions('email.manage')
  test(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.email.testConnection(requireTenant(request), id);
  }

  @Post(':id/disconnect')
  @RequirePermissions('email.manage')
  disconnect(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.email.disconnect(requireTenant(request), id);
  }
}

@Controller('email')
@RequireEntitlement('email')
export class EmailController {
  constructor(private readonly email: EmailService) {}

  @Get('templates')
  @RequirePermissions('email.manage')
  templates(@Req() request: Request): Promise<unknown> {
    return this.email.listTemplates(requireTenant(request));
  }

  @Post('templates')
  @RequirePermissions('email.manage')
  createTemplate(@Req() request: Request, @Body() dto: EmailTemplateDto): Promise<unknown> {
    return this.email.createTemplate(requireTenant(request), dto);
  }

  @Patch('templates/:id')
  @RequirePermissions('email.manage')
  updateTemplate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateEmailTemplateDto,
  ): Promise<unknown> {
    return this.email.updateTemplate(requireTenant(request), id, dto);
  }

  @Get('campaigns')
  @RequirePermissions('email.manage')
  campaigns(@Req() request: Request): Promise<unknown> {
    return this.email.listCampaigns(requireTenant(request));
  }

  @Post('campaigns')
  @RequirePermissions('email.manage')
  createCampaign(@Req() request: Request, @Body() dto: CreateEmailCampaignDto): Promise<unknown> {
    return this.email.createCampaign(requireTenant(request), dto);
  }

  @Post('campaigns/:id/schedule')
  @RequirePermissions('email.manage')
  scheduleCampaign(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: ScheduleEmailCampaignDto,
  ): Promise<unknown> {
    return this.email.scheduleCampaign(requireTenant(request), id, dto.scheduledAt);
  }

  @Post('campaigns/:id/send')
  @RequirePermissions('email.manage')
  sendCampaign(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.email.sendCampaign(requireTenant(request), id, idempotencyKey(request));
  }

  @Get('events')
  @RequirePermissions('email.manage')
  events(@Req() request: Request, @Query() query: ListEmailEventsDto): Promise<unknown> {
    return this.email.listEvents(requireTenant(request), query);
  }
}
