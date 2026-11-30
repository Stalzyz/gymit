import { BadRequestException, Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { metaWebhookSchema } from '@gym-saas/validation';
import type { Request } from 'express';
import { Public } from '../../platform/access-control/access-control.decorators';
import { RawResponse } from '../../platform/http/raw-response.decorator';
import { MetaWebhookService } from './meta-webhook.service';

@Controller('webhooks/meta')
export class MetaWebhookController {
  constructor(private readonly webhooks: MetaWebhookService) {}

  @Get('whatsapp')
  @Public()
  @RawResponse()
  verify(
    @Query()
    query: {
      'hub.mode'?: string;
      'hub.challenge'?: string;
      'hub.verify_token'?: string;
      hub?: { mode?: string; challenge?: string; verify_token?: string };
    },
  ): string {
    return this.webhooks.verifySetup(
      query['hub.mode'] ?? query.hub?.mode,
      query['hub.challenge'] ?? query.hub?.challenge,
      query['hub.verify_token'] ?? query.hub?.verify_token,
    );
  }

  @Post('whatsapp')
  @Public()
  handle(
    @Req() request: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ): Promise<unknown> {
    const parsed = metaWebhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'INVALID_WEBHOOK_PAYLOAD',
        message: 'Meta webhook payload is malformed',
      });
    }
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.webhooks.handle(
      rawBody,
      request.header('x-hub-signature-256') ?? undefined,
      parsed.data,
    );
  }
}
