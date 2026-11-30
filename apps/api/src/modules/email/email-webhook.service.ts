import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EmailWebhookEvent } from '@gym-saas/validation';
import { AppConfigService } from '../../platform/config/config.service';
import { PlatformPrismaService } from '../../platform/database/platform-prisma.service';
import { EmailService } from './email.service';

@Injectable()
export class EmailWebhookService {
  constructor(
    private readonly config: AppConfigService,
    private readonly platform: PlatformPrismaService,
    private readonly email: EmailService,
  ) {}

  async handle(rawBody: Buffer, signature: string | undefined, event: EmailWebhookEvent) {
    const secret = this.config.values.EMAIL_WEBHOOK_SECRET;
    if (!secret) {
      throw new ServiceUnavailableException({
        code: 'EMAIL_WEBHOOK_SECRET_MISSING',
        message: 'Email webhook secret is not configured',
      });
    }
    const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    const left = Buffer.from(expected);
    const right = Buffer.from(signature ?? '');
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Email webhook signature verification failed',
      });
    }

    // Tenant identity is resolved from a stored provider message id, never from
    // a payload field. Unknown ids get an identical empty response.
    const stored = await this.platform.emailEvent.findFirst({
      where: { providerMessageId: event.messageId },
      select: { organizationId: true },
    });
    if (!stored) return { success: true, recorded: false, suppressed: false };
    return {
      success: true,
      ...(await this.email.recordProviderEvent(stored.organizationId, event)),
    };
  }
}
