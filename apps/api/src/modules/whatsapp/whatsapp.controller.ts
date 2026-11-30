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
  AssignConversationDto,
  ConnectWhatsAppDto,
  ConversationReplyDto,
  CreateWhatsAppCampaignDto,
  ListCampaignsDto,
  ListWhatsAppMessagesDto,
  ScheduleCampaignDto,
  SendWhatsAppDto,
  SyncTemplatesDto,
} from './whatsapp.dto';
import { WhatsAppService } from './whatsapp.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for WhatsApp sends',
    });
  }
  return key;
};

@Controller('integrations/whatsapp')
@RequireEntitlement('whatsapp')
export class WhatsAppIntegrationsController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  @Get()
  @RequirePermissions('whatsapp.manage')
  list(@Req() request: Request): Promise<unknown> {
    return this.whatsapp.list(requireTenant(request));
  }

  @Post('connect')
  @RequirePermissions('whatsapp.manage')
  connect(@Req() request: Request, @Body() dto: ConnectWhatsAppDto): Promise<unknown> {
    return this.whatsapp.connect(requireTenant(request), dto);
  }

  @Post(':id/test')
  @RequirePermissions('whatsapp.manage')
  test(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.whatsapp.testConnection(requireTenant(request), id);
  }

  @Post(':id/disconnect')
  @RequirePermissions('whatsapp.manage')
  disconnect(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.whatsapp.disconnect(requireTenant(request), id);
  }
}

@Controller('whatsapp')
@RequireEntitlement('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  @Get('templates')
  @RequirePermissions('whatsapp.manage')
  templates(@Req() request: Request, @Query('accountId') accountId?: string): Promise<unknown> {
    return this.whatsapp.listTemplates(requireTenant(request), accountId);
  }

  @Post('templates/sync')
  @RequirePermissions('whatsapp.manage')
  syncTemplates(@Req() request: Request, @Body() dto: SyncTemplatesDto): Promise<unknown> {
    return this.whatsapp.syncTemplates(requireTenant(request), dto.accountId, dto.templates);
  }

  @Get('messages')
  @RequirePermissions('whatsapp.manage')
  messages(@Req() request: Request, @Query() query: ListWhatsAppMessagesDto): Promise<unknown> {
    return this.whatsapp.listMessages(requireTenant(request), query);
  }

  @Post('messages')
  @RequirePermissions('whatsapp.manage')
  send(
    @Req() request: Request,
    @Body() dto: SendWhatsAppDto,
  ): Promise<unknown> {
    return this.whatsapp.send(requireTenant(request), dto, idempotencyKey(request));
  }

  @Get('conversations')
  @RequirePermissions('whatsapp.manage')
  conversations(@Req() request: Request, @Query('status') status?: string): Promise<unknown> {
    return this.whatsapp.listConversations(requireTenant(request), status);
  }

  @Patch('conversations/:id')
  @RequirePermissions('whatsapp.manage')
  assign(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AssignConversationDto,
  ): Promise<unknown> {
    return this.whatsapp.assignConversation(requireTenant(request), id, dto.assignedUserId ?? null);
  }

  @Get('conversations/:id/messages')
  @RequirePermissions('whatsapp.manage')
  conversationMessages(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.whatsapp.conversationMessages(requireTenant(request), id);
  }

  @Post('conversations/:id/messages')
  @RequirePermissions('whatsapp.manage')
  reply(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: ConversationReplyDto,
  ): Promise<unknown> {
    return this.whatsapp.reply(requireTenant(request), id, dto.content);
  }

  @Get('campaigns')
  @RequirePermissions('whatsapp.manage')
  campaigns(@Req() request: Request, @Query() query: ListCampaignsDto): Promise<unknown> {
    return this.whatsapp.listCampaigns(requireTenant(request), query.status);
  }

  @Post('campaigns')
  @RequirePermissions('whatsapp.manage')
  createCampaign(@Req() request: Request, @Body() dto: CreateWhatsAppCampaignDto): Promise<unknown> {
    return this.whatsapp.createCampaign(requireTenant(request), dto);
  }

  @Post('campaigns/:id/schedule')
  @RequirePermissions('whatsapp.manage')
  scheduleCampaign(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: ScheduleCampaignDto,
  ): Promise<unknown> {
    return this.whatsapp.scheduleCampaign(requireTenant(request), id, dto.scheduledAt);
  }

  @Post('campaigns/:id/send')
  @RequirePermissions('whatsapp.manage')
  sendCampaign(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<unknown> {
    return this.whatsapp.sendCampaign(requireTenant(request), id, idempotencyKey(request));
  }
}
