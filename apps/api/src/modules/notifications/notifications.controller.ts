import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import type { SendNotificationInput } from '@gym-saas/types';
import {
  ListNotificationsDto,
  SendNotificationDto,
  SetConsentDto,
  SuppressDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for notification sends',
    });
  }
  return key;
};

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @RequirePermissions('notifications.view')
  list(@Req() request: Request, @Query() query: ListNotificationsDto): Promise<unknown> {
    return this.notifications.list(requireTenant(request), query);
  }

  @Post('send')
  @RequirePermissions('whatsapp.manage', 'email.manage')
  send(@Req() request: Request, @Body() dto: SendNotificationDto): Promise<unknown> {
    return this.notifications.send(
      requireTenant(request),
      dto as SendNotificationInput,
      idempotencyKey(request),
    );
  }

  @Get('consents')
  @RequirePermissions('notifications.view')
  consents(@Req() request: Request, @Query('memberId') memberId?: string): Promise<unknown> {
    return this.notifications.consents(requireTenant(request), memberId);
  }

  @Post('consents')
  @RequirePermissions('whatsapp.manage', 'email.manage')
  setConsent(@Req() request: Request, @Body() dto: SetConsentDto): Promise<unknown> {
    return this.notifications.setConsent(requireTenant(request), dto);
  }

  @Get('suppressions')
  @RequirePermissions('notifications.view')
  suppressions(@Req() request: Request): Promise<unknown> {
    return this.notifications.suppressions(requireTenant(request));
  }

  @Post('suppressions')
  @RequirePermissions('whatsapp.manage', 'email.manage')
  suppress(@Req() request: Request, @Body() dto: SuppressDto): Promise<unknown> {
    return this.notifications.suppress(requireTenant(request), dto);
  }

  @Delete('suppressions/:id')
  @RequirePermissions('whatsapp.manage', 'email.manage')
  unsuppress(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.notifications.unsuppress(requireTenant(request), id);
  }
}
