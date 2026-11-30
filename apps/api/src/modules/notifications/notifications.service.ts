import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CommunicationConsent,
  ConsentPurposeValue,
  NotificationMessage,
  SendNotificationInput,
  SendResult,
  SuppressionEntry,
  TenantContext,
} from '@gym-saas/types';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import {
  MessagingPolicyService,
  type SendPolicyInput,
} from '../../platform/messaging/messaging-policy.service';
import { EmailService } from '../email/email.service';
import { WhatsAppService } from '../whatsapp/whatsapp.service';

const notificationView = (row: {
  id: string;
  channel: string;
  recipient: string;
  purpose: string;
  status: string;
  providerMessageId: string | null;
  errorCode: string | null;
  memberId: string | null;
  createdAt: Date;
}): NotificationMessage => ({
  id: row.id,
  channel: row.channel as NotificationMessage['channel'],
  recipient: row.recipient,
  purpose: row.purpose as NotificationMessage['purpose'],
  status: row.status as NotificationMessage['status'],
  providerMessageId: row.providerMessageId,
  errorCode: row.errorCode,
  memberId: row.memberId,
  createdAt: row.createdAt.toISOString(),
});

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly policy: MessagingPolicyService,
    private readonly whatsapp: WhatsAppService,
    private readonly email: EmailService,
  ) {}

  async list(
    tenant: TenantContext,
    query: { channel?: string; status?: string; page?: number; limit?: number },
  ): Promise<{ items: NotificationMessage[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const where = {
        organizationId: tenant.organizationId,
        ...(query.channel ? { channel: query.channel as Prisma.EnumCommunicationChannelFilter } : {}),
        ...(query.status ? { status: query.status as Prisma.EnumNotificationStatusFilter } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.notificationMessage.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.notificationMessage.count({ where }),
      ]);
      return { items: rows.map(notificationView), total, page, limit };
    });
  }

  async send(
    tenant: TenantContext,
    input: SendNotificationInput,
    idempotencyKey: string,
  ): Promise<SendResult> {
    if (input.channel === 'EMAIL' && (!input.subject || !input.htmlContent)) {
      throw new BadRequestException({
        code: 'EMAIL_CONTENT_REQUIRED',
        message: 'subject and htmlContent are required for email notifications',
      });
    }
    if (input.channel === 'WHATSAPP' && !input.templateName && !input.sessionText) {
      throw new BadRequestException({
        code: 'WHATSAPP_CONTENT_REQUIRED',
        message: 'templateName or sessionText is required for WhatsApp notifications',
      });
    }

    const created = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const claim = await this.idempotency.claim(
        tx,
        tenant.organizationId,
        'notifications.send',
        idempotencyKey,
      );
      if (claim.duplicate) {
        const stored = claim.responseJson as {
          id?: string;
          status?: string;
          purpose?: ConsentPurposeValue;
          errorCode?: string | null;
        } | null;
        if (!stored?.id) throw new BadRequestException('Idempotency key was already used');
        return {
          duplicate: true as const,
          id: stored.id,
          status: stored.status as NotificationMessage['status'],
          purpose: stored.purpose ?? (input.purpose as ConsentPurposeValue),
          errorCode: stored.errorCode ?? null,
        };
      }

      // The approved Meta category is authoritative for template sends; a
      // caller cannot declare a marketing template as utility to skip consent.
      let effectivePurpose = input.purpose as ConsentPurposeValue;
      if (input.channel === 'WHATSAPP' && input.templateName) {
        const template = await tx.whatsAppTemplate.findFirst({
          where: {
            organizationId: tenant.organizationId,
            name: input.templateName,
            status: 'APPROVED',
          },
          select: { category: true },
        });
        if (!template) {
          throw new BadRequestException({
            code: 'WHATSAPP_TEMPLATE_NOT_APPROVED',
            message: 'Template does not exist or is not approved',
          });
        }
        effectivePurpose = template.category as ConsentPurposeValue;
      }

      const policyInput: SendPolicyInput = {
        channel: input.channel,
        recipient: input.recipient,
        purpose: effectivePurpose,
        ...(input.memberId ? { memberId: input.memberId } : {}),
        sessionMessage: input.channel === 'WHATSAPP' && !input.templateName,
      };
      const policy = await this.policy.authorizeIn(tx, tenant, policyInput);
      const row = await tx.notificationMessage.create({
        data: {
          organizationId: tenant.organizationId,
          channel: input.channel,
          recipient: input.recipient,
          purpose: effectivePurpose,
          memberId: input.memberId,
          status: policy.allowed ? 'QUEUED' : policy.code === 'RECIPIENT_SUPPRESSED' ? 'SUPPRESSED' : 'REJECTED',
          errorCode: policy.allowed ? null : policy.code,
        },
      });
      await this.idempotency.complete(tx, tenant.organizationId, 'notifications.send', idempotencyKey, {
        id: row.id,
        status: row.status,
        purpose: effectivePurpose,
        errorCode: row.errorCode,
      });
      return {
        duplicate: false as const,
        id: row.id,
        status: row.status,
        purpose: effectivePurpose,
        allowed: policy.allowed,
        errorCode: policy.allowed ? null : policy.code,
      };
    });

    if (created.duplicate || !created.allowed) {
      return {
        notificationId: created.id,
        status: created.status,
        duplicate: created.duplicate,
        errorCode: created.errorCode,
      };
    }

    let providerMessageId: string | null = null;
    let finalStatus: NotificationMessage['status'] = 'SENT';
    let errorCode: string | null = null;
    try {
      if (input.channel === 'WHATSAPP') {
        const message = await this.whatsapp.send(
          tenant,
          {
            recipient: input.recipient,
            templateName: input.templateName,
            templateVariables: input.templateVariables,
            sessionText: input.sessionText,
            purpose: created.purpose,
            memberId: input.memberId,
          },
          `notification:${created.id}`,
        );
        providerMessageId = message.providerMessageId;
        finalStatus = message.status === 'FAILED' ? 'FAILED' : 'SENT';
      } else {
        const result = await this.email.send(
          tenant,
          {
            recipient: input.recipient,
            subject: input.subject!,
            htmlContent: input.htmlContent!,
            purpose: created.purpose,
            memberId: input.memberId,
          },
          `notification:${created.id}`,
        );
        providerMessageId = result.providerMessageId;
      }
    } catch {
      finalStatus = 'FAILED';
      errorCode = 'PROVIDER_ERROR';
    }

    const updated = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const row = await tx.notificationMessage.update({
        where: { id: created.id },
        data: { status: finalStatus, providerMessageId, errorCode },
      });
      await this.idempotency.complete(tx, tenant.organizationId, 'notifications.send', idempotencyKey, {
        id: row.id,
        status: row.status,
        errorCode: row.errorCode,
      });
      return row;
    });
    return {
      notificationId: updated.id,
      status: updated.status as SendResult['status'],
      duplicate: false,
      errorCode: updated.errorCode,
    };
  }

  async consents(tenant: TenantContext, memberId?: string): Promise<CommunicationConsent[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.communicationConsent.findMany({
        where: { organizationId: tenant.organizationId, ...(memberId ? { memberId } : {}) },
        orderBy: { recordedAt: 'desc' },
      });
      return rows.map((row) => ({
        id: row.id,
        memberId: row.memberId,
        channel: row.channel,
        purpose: row.purpose,
        status: row.status,
        source: row.source,
        recordedAt: row.recordedAt.toISOString(),
      }));
    });
  }

  async setConsent(
    tenant: TenantContext,
    input: {
      memberId: string;
      channel: string;
      purpose: string;
      status: string;
      source: string;
    },
  ): Promise<CommunicationConsent> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const member = await tx.member.findFirst({
        where: { id: input.memberId, organizationId: tenant.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!member) throw new BadRequestException('Member not found');
      return tx.communicationConsent.upsert({
        where: {
          organizationId_memberId_channel_purpose: {
            organizationId: tenant.organizationId,
            memberId: input.memberId,
            channel: input.channel as 'WHATSAPP' | 'EMAIL',
            purpose: input.purpose as 'MARKETING' | 'UTILITY' | 'AUTHENTICATION',
          },
        },
        create: {
          organizationId: tenant.organizationId,
          memberId: input.memberId,
          channel: input.channel as 'WHATSAPP' | 'EMAIL',
          purpose: input.purpose as 'MARKETING' | 'UTILITY' | 'AUTHENTICATION',
          status: input.status as 'OPT_IN' | 'OPT_OUT',
          source: input.source,
          recordedAt: new Date(),
        },
        update: {
          status: input.status as 'OPT_IN' | 'OPT_OUT',
          source: input.source,
          recordedAt: new Date(),
        },
      });
    });
    return {
      id: row.id,
      memberId: row.memberId,
      channel: row.channel,
      purpose: row.purpose,
      status: row.status,
      source: row.source,
      recordedAt: row.recordedAt.toISOString(),
    };
  }

  async suppressions(tenant: TenantContext): Promise<SuppressionEntry[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.suppressionList.findMany({
        where: { organizationId: tenant.organizationId },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map((row) => ({
        id: row.id,
        channel: row.channel,
        recipient: row.recipient,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      }));
    });
  }

  async suppress(
    tenant: TenantContext,
    input: { channel: string; recipient: string; reason: string },
  ): Promise<SuppressionEntry> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      tx.suppressionList.upsert({
        where: {
          organizationId_channel_recipient: {
            organizationId: tenant.organizationId,
            channel: input.channel as 'WHATSAPP' | 'EMAIL',
            recipient: input.channel === 'EMAIL' ? input.recipient.toLowerCase() : input.recipient,
          },
        },
        create: {
          organizationId: tenant.organizationId,
          channel: input.channel as 'WHATSAPP' | 'EMAIL',
          recipient: input.channel === 'EMAIL' ? input.recipient.toLowerCase() : input.recipient,
          reason: input.reason,
        },
        update: { reason: input.reason },
      }),
    );
    return {
      id: row.id,
      channel: row.channel,
      recipient: row.recipient,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async unsuppress(tenant: TenantContext, id: string): Promise<SuppressionEntry> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const existing = await tx.suppressionList.findFirst({
        where: { id, organizationId: tenant.organizationId },
      });
      if (!existing) throw new BadRequestException('Suppression not found');
      return tx.suppressionList.delete({ where: { id } });
    });
    return {
      id: row.id,
      channel: row.channel,
      recipient: row.recipient,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private identity(tenant: TenantContext): {
    organizationId: string;
    userId: string;
    isPlatformAdmin?: boolean;
  } {
    return {
      organizationId: tenant.organizationId,
      userId: tenant.userId,
      ...(tenant.isPlatformAdmin ? { isPlatformAdmin: true } : {}),
    };
  }
}
