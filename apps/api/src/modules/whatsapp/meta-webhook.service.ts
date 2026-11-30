import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MetaWebhookEvent } from '@gym-saas/validation';
import { AppConfigService } from '../../platform/config/config.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { PlatformPrismaService } from '../../platform/database/platform-prisma.service';
import { withTenantTransaction, type TenantPrismaClient } from '../../platform/database/tenant-transaction';

const STATUS_MAP: Record<string, 'SENT' | 'DELIVERED' | 'READ' | 'FAILED'> = {
  sent: 'SENT',
  delivered: 'DELIVERED',
  read: 'READ',
  failed: 'FAILED',
};

const safeEqual = (expected: string, actual: string): boolean => {
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Meta webhooks: HMAC over the exact raw bytes, tenant resolution from the
 * stored phone number id only, and an org-scoped event claim before any state
 * change. Unknown phone numbers are acknowledged without an existence leak.
 */
@Injectable()
export class MetaWebhookService {
  constructor(
    private readonly config: AppConfigService,
    private readonly platform: PlatformPrismaService,
    private readonly prisma: PrismaService,
  ) {}

  verifySetup(mode: string | undefined, challenge: string | undefined, token: string | undefined): string {
    const expected = this.config.values.META_WEBHOOK_VERIFY_TOKEN;
    if (!expected || mode !== 'subscribe' || !challenge || !token || !safeEqual(expected, token)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_VERIFY_TOKEN',
        message: 'Meta webhook verification failed',
      });
    }
    return challenge;
  }

  async handle(
    rawBody: Buffer,
    signature: string | undefined,
    payload: MetaWebhookEvent,
  ): Promise<{ success: true; processed: number; duplicates: number; ignored: number }> {
    const secret = this.config.values.META_APP_SECRET;
    if (!secret) {
      throw new ServiceUnavailableException({
        code: 'META_WEBHOOK_SECRET_MISSING',
        message: 'Meta webhook secret is not configured',
      });
    }
    const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    if (!signature || !safeEqual(expected, signature)) {
      throw new UnauthorizedException({
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Meta webhook signature verification failed',
      });
    }

    let processed = 0;
    let duplicates = 0;
    let ignored = 0;
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const phoneNumberId =
          change.value?.phone_number_id ?? change.value?.metadata?.phone_number_id;
        if (!phoneNumberId) {
          ignored += 1;
          continue;
        }
        const account = await this.platform.whatsAppAccount.findUnique({
          where: { phoneNumberId },
          select: { id: true, organizationId: true },
        });
        if (!account) {
          ignored += 1;
          continue;
        }
        const messages = change.value?.messages ?? [];
        const statuses = change.value?.statuses ?? [];
        for (const message of messages) {
          const result = await this.apply(account.organizationId, account.id, `message:${message.id}`, async (tx) => {
            const contact = message.from;
            const occurredAt = parseMetaTimestamp(message.timestamp);
            await tx.whatsAppConversation.upsert({
              where: {
                organizationId_accountId_contact: {
                  organizationId: account.organizationId,
                  accountId: account.id,
                  contact,
                },
              },
              create: {
                organizationId: account.organizationId,
                accountId: account.id,
                contact,
                lastMessageAt: occurredAt,
              },
              update: { lastMessageAt: occurredAt, status: 'ACTIVE' },
            });
            const conversation = await tx.whatsAppConversation.findUnique({
              where: {
                organizationId_accountId_contact: {
                  organizationId: account.organizationId,
                  accountId: account.id,
                  contact,
                },
              },
              select: { id: true },
            });
            await tx.whatsAppConversationMessage.create({
              data: {
                organizationId: account.organizationId,
                conversationId: conversation!.id,
                direction: 'INBOUND',
                content: message.text?.body ?? '',
                providerMessageId: message.id,
                occurredAt,
              },
            });
          });
          if (result) processed += 1;
          else duplicates += 1;
        }
        for (const status of statuses) {
          const mapped = STATUS_MAP[status.status.toLowerCase()];
          if (!mapped) {
            ignored += 1;
            continue;
          }
          const result = await this.apply(
            account.organizationId,
            account.id,
            `status:${status.id}:${status.status}`,
            async (tx) => {
              await tx.whatsAppMessage.updateMany({
                where: {
                  organizationId: account.organizationId,
                  accountId: account.id,
                  providerMessageId: status.id,
                },
                data: { status: mapped },
              });
            },
          );
          if (result) processed += 1;
          else duplicates += 1;
        }
      }
    }
    return { success: true, processed, duplicates, ignored };
  }

  /** Returns true only when this delivery claimed the event for the first time. */
  private async apply(
    organizationId: string,
    accountId: string,
    eventKey: string,
    mutate: (tx: TenantPrismaClient) => Promise<void>,
  ): Promise<boolean> {
    return withTenantTransaction(
      this.prisma,
      { organizationId, userId: 'webhook' },
      async (tx) => {
        const claims = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO "whatsapp_webhook_events"
            ("id", "organizationId", "accountId", "eventKey", "payload", "createdAt")
          VALUES
            (gen_random_uuid()::uuid, ${organizationId}::uuid, ${accountId}::uuid,
             ${eventKey}, '{}'::jsonb, now())
          ON CONFLICT ("organizationId", "accountId", "eventKey") DO NOTHING
          RETURNING "id"
        `;
        if (claims.length === 0) return false;
        await mutate(tx);
        await tx.whatsAppWebhookEvent.update({
          where: {
            organizationId_accountId_eventKey: { organizationId, accountId, eventKey },
          },
          data: { processedAt: new Date() },
        });
        return true;
      },
    );
  }
}

const parseMetaTimestamp = (value: string | undefined): Date => {
  if (!value) return new Date();
  const seconds = Number(value);
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date();
};
