import { BadRequestException, Body, Controller, Param, Post, Req } from '@nestjs/common';
import { emailWebhookSchema } from '@gym-saas/validation';
import type { Request } from 'express';
import { Public } from '../../platform/access-control/access-control.decorators';
import { EmailWebhookService } from './email-webhook.service';

@Controller('webhooks/email')
export class EmailWebhookController {
  constructor(private readonly webhooks: EmailWebhookService) {}

  @Post(':provider')
  @Public()
  handle(
    @Req() request: Request & { rawBody?: Buffer },
    @Param('provider') _provider: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    const parsed = emailWebhookSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'INVALID_WEBHOOK_PAYLOAD',
        message: 'Email webhook payload is malformed',
      });
    }
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(body));
    return this.webhooks.handle(
      rawBody,
      request.header('x-webhook-signature-256') ?? undefined,
      parsed.data,
    );
  }
}
