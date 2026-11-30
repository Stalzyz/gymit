import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ConsentPurposeValue,
  TenantContext,
  WhatsAppAccount,
  WhatsAppCampaign,
  WhatsAppConversation,
  WhatsAppMessage,
  WhatsAppTemplate,
} from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { AppConfigService } from '../../platform/config/config.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { CryptoService } from '../../platform/crypto/crypto.service';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import {
  MessagingPolicyService,
  type SendPolicyResult,
} from '../../platform/messaging/messaging-policy.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import {
  LiveWhatsAppGateway,
  MockWhatsAppGateway,
  type WhatsAppGateway,
} from './whatsapp.gateway';

export interface ConnectWhatsAppInput {
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  businessId?: string;
  displayPhone: string;
}

export interface SendWhatsAppInput {
  recipient: string;
  templateName?: string;
  templateVariables?: Record<string, string>;
  sessionText?: string;
  accountId?: string;
  /** Explicit purpose from the unified notification service; templates derive their own. */
  purpose?: ConsentPurposeValue;
  memberId?: string;
}

export interface TemplateSyncItem {
  metaTemplateId: string;
  name: string;
  category: string;
  status: string;
  language?: string;
  componentsJson?: Record<string, unknown>;
}

const accountView = (row: {
  id: string;
  wabaId: string;
  phoneNumberId: string;
  businessId: string | null;
  displayPhone: string;
  status: string;
  webhookStatus: string;
}): WhatsAppAccount => ({
  id: row.id,
  wabaId: row.wabaId,
  phoneNumberId: row.phoneNumberId,
  businessId: row.businessId,
  displayPhone: row.displayPhone,
  status: row.status as WhatsAppAccount['status'],
  webhookStatus: row.webhookStatus as WhatsAppAccount['webhookStatus'],
});

const messageView = (row: {
  id: string;
  recipient: string;
  messageType: string;
  status: string;
  providerMessageId: string | null;
  templateId: string | null;
  conversationId: string | null;
  cost: Prisma.Decimal | null;
  sentAt: Date | null;
}): WhatsAppMessage => ({
  id: row.id,
  recipient: row.recipient,
  messageType: row.messageType as WhatsAppMessage['messageType'],
  status: row.status as WhatsAppMessage['status'],
  providerMessageId: row.providerMessageId,
  templateId: row.templateId,
  conversationId: row.conversationId,
  cost: row.cost?.toString() ?? null,
  sentAt: row.sentAt?.toISOString() ?? null,
});

const templateView = (row: {
  id: string;
  metaTemplateId: string;
  name: string;
  category: string;
  status: string;
  language: string;
  componentsJson: Prisma.JsonValue | null;
}): WhatsAppTemplate => ({
  id: row.id,
  metaTemplateId: row.metaTemplateId,
  name: row.name,
  category: row.category as WhatsAppTemplate['category'],
  status: row.status as WhatsAppTemplate['status'],
  language: row.language,
  componentsJson:
    row.componentsJson && typeof row.componentsJson === 'object' && !Array.isArray(row.componentsJson)
      ? (row.componentsJson as Record<string, unknown>)
      : null,
});

const conversationView = (row: {
  id: string;
  contact: string;
  assignedUserId: string | null;
  status: string;
  lastMessageAt: Date | null;
}): WhatsAppConversation => ({
  id: row.id,
  contact: row.contact,
  assignedUserId: row.assignedUserId,
  status: row.status as WhatsAppConversation['status'],
  lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
});

const campaignView = (row: {
  id: string;
  accountId: string;
  templateId: string;
  name: string;
  audienceFilterJson: Prisma.JsonValue;
  scheduledAt: Date | null;
  status: string;
  sentCount: number;
}): WhatsAppCampaign => ({
  id: row.id,
  accountId: row.accountId,
  templateId: row.templateId,
  name: row.name,
  audienceFilterJson:
    typeof row.audienceFilterJson === 'object' && row.audienceFilterJson !== null
      ? (row.audienceFilterJson as Record<string, unknown>)
      : {},
  scheduledAt: row.scheduledAt?.toISOString() ?? null,
  status: row.status as WhatsAppCampaign['status'],
  sentCount: row.sentCount,
});

@Injectable()
export class WhatsAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly policy: MessagingPolicyService,
    private readonly mockGateway: MockWhatsAppGateway,
    private readonly liveGateway: LiveWhatsAppGateway,
  ) {}

  get gateway(): WhatsAppGateway {
    return this.config.values.WHATSAPP_PROVIDER_MODE === 'live' ? this.liveGateway : this.mockGateway;
  }

  async list(tenant: TenantContext): Promise<WhatsAppAccount[]> {
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const rows = await tx.whatsAppAccount.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          wabaId: true,
          phoneNumberId: true,
          businessId: true,
          displayPhone: true,
          status: true,
          webhookStatus: true,
        },
      });
      return rows.map(accountView);
    });
  }

  async connect(tenant: TenantContext, input: ConnectWhatsAppInput): Promise<WhatsAppAccount> {
    const sealed = this.crypto.seal(input.accessToken);
    try {
      const created = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
        const account = await tx.whatsAppAccount.create({
          data: {
            organizationId: tenant.organizationId,
            wabaId: input.wabaId,
            phoneNumberId: input.phoneNumberId,
            businessId: input.businessId,
            displayPhone: input.displayPhone,
          },
        });
        await tx.whatsAppCredential.create({
          data: {
            organizationId: tenant.organizationId,
            accountId: account.id,
            encryptedAccessToken: sealed.ciphertext,
            encryptedDek: sealed.encryptedDek,
            nonce: sealed.nonce,
            authTag: sealed.authTag,
            keyVersion: sealed.keyVersion,
          },
        });
        return account;
      });
      await this.audit.write({
        organizationId: tenant.organizationId,
        actorType: 'USER',
        actorId: tenant.userId,
        action: 'whatsapp.connected',
        targetType: 'whatsapp_account',
        targetId: created.id,
        requestId: tenant.requestId,
      });
      return accountView(created);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'WHATSAPP_ACCOUNT_CONFLICT',
          message: 'That WABA or phone number is already connected',
        });
      }
      throw error;
    }
  }

  async testConnection(tenant: TenantContext, accountId: string): Promise<{ ok: boolean }> {
    const credential = await this.resolveCredential(tenant, accountId);
    const ok = await this.gateway.verify({
      phoneNumberId: credential.phoneNumberId,
      accessToken: credential.accessToken,
    });
    if (!ok) {
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_CONNECTION_INVALID',
        message: 'WhatsApp credential verification failed',
      });
    }
    return { ok };
  }

  async disconnect(tenant: TenantContext, accountId: string): Promise<WhatsAppAccount> {
    const updated = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const account = await tx.whatsAppAccount.findFirst({
        where: { id: accountId, organizationId: tenant.organizationId },
      });
      if (!account) throw new NotFoundException('WhatsApp account not found');
      await tx.whatsAppCredential.deleteMany({
        where: { organizationId: tenant.organizationId, accountId },
      });
      return tx.whatsAppAccount.update({
        where: { id: accountId },
        data: { status: 'DISCONNECTED' },
      });
    });
    await this.audit.write({
      organizationId: tenant.organizationId,
      actorType: 'USER',
      actorId: tenant.userId,
      action: 'whatsapp.disconnected',
      targetType: 'whatsapp_account',
      targetId: accountId,
      requestId: tenant.requestId,
    });
    return accountView(updated);
  }

  async syncTemplates(
    tenant: TenantContext,
    accountId: string,
    templates: TemplateSyncItem[],
  ): Promise<WhatsAppTemplate[]> {
    const rows = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const account = await tx.whatsAppAccount.findFirst({
        where: { id: accountId, organizationId: tenant.organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!account) throw new NotFoundException('WhatsApp account not found');
      const synced: Awaited<ReturnType<typeof templateView>>[] = [];
      for (const item of templates) {
        const row = await tx.whatsAppTemplate.upsert({
          where: {
            organizationId_accountId_metaTemplateId: {
              organizationId: tenant.organizationId,
              accountId,
              metaTemplateId: item.metaTemplateId,
            },
          },
          create: {
            organizationId: tenant.organizationId,
            accountId,
            metaTemplateId: item.metaTemplateId,
            name: item.name,
            category: item.category as 'MARKETING' | 'UTILITY' | 'AUTHENTICATION',
            status: item.status as 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED',
            language: item.language ?? 'en',
            componentsJson: (item.componentsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          },
          update: {
            name: item.name,
            category: item.category as 'MARKETING' | 'UTILITY' | 'AUTHENTICATION',
            status: item.status as 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED',
            language: item.language ?? 'en',
            componentsJson: (item.componentsJson ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          },
        });
        synced.push(templateView(row));
      }
      return synced;
    });
    return rows;
  }

  async listTemplates(tenant: TenantContext, accountId?: string): Promise<WhatsAppTemplate[]> {
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const rows = await tx.whatsAppTemplate.findMany({
        where: {
          organizationId: tenant.organizationId,
          ...(accountId ? { accountId } : {}),
        },
        orderBy: { name: 'asc' },
      });
      return rows.map(templateView);
    });
  }

  /** Shared send path for direct sends, inbox replies, campaigns and notifications. */
  async send(
    tenant: TenantContext,
    input: SendWhatsAppInput,
    idempotencyKey: string,
  ): Promise<WhatsAppMessage> {
    const prepared = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const claim = await this.idempotency.claim(tx, tenant.organizationId, 'whatsapp.send', idempotencyKey);
      if (claim.duplicate) {
        const stored = claim.responseJson as { id?: string } | null;
        if (stored?.id) {
          const existing = await tx.whatsAppMessage.findFirst({
            where: { organizationId: tenant.organizationId, id: stored.id },
          });
          if (existing) return { duplicate: true as const, message: messageView(existing) };
        }
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_IN_USE',
          message: 'Idempotency key was already used for a different request',
        });
      }

      const account = await tx.whatsAppAccount.findFirst({
        where: {
          organizationId: tenant.organizationId,
          ...(input.accountId ? { id: input.accountId } : {}),
          status: 'ACTIVE',
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, phoneNumberId: true },
      });
      if (!account) throw new NotFoundException('No active WhatsApp account is connected');
      const credentialRow = await tx.whatsAppCredential.findUnique({
        where: { accountId_organizationId: { accountId: account.id, organizationId: tenant.organizationId } },
      });
      if (!credentialRow) throw new NotFoundException('WhatsApp credentials are not available');

      let template: Awaited<ReturnType<typeof templateView>> | null = null;
      if (input.templateName) {
        const row = await tx.whatsAppTemplate.findFirst({
          where: {
            organizationId: tenant.organizationId,
            accountId: account.id,
            name: input.templateName,
            status: 'APPROVED',
          },
        });
        if (!row) {
          throw new BadRequestException({
            code: 'WHATSAPP_TEMPLATE_NOT_APPROVED',
            message: 'Template does not exist or is not approved',
          });
        }
        template = templateView(row);
      }

      // Meta's approved template category is authoritative: callers may not
      // downgrade a marketing template to utility to bypass consent.
      const purpose: ConsentPurposeValue = template?.category ?? input.purpose ?? 'UTILITY';
      const policy: SendPolicyResult = await this.policy.authorizeIn(tx, tenant, {
        channel: 'WHATSAPP',
        recipient: input.recipient,
        purpose,
        ...(input.memberId ? { memberId: input.memberId } : {}),
        sessionMessage: !input.templateName,
      });
      const rejectionCode = policy.allowed ? null : policy.code;

      const created = await tx.whatsAppMessage.create({
        data: {
          organizationId: tenant.organizationId,
          accountId: account.id,
          recipient: input.recipient.trim(),
          messageType: input.templateName ? 'TEMPLATE' : 'SESSION',
          status: rejectionCode ? 'FAILED' : 'QUEUED',
          templateId: template?.id,
          idempotencyKey,
          ...(rejectionCode ? { errorCode: rejectionCode } : {}),
        },
      });
      await this.idempotency.complete(tx, tenant.organizationId, 'whatsapp.send', idempotencyKey, {
        id: created.id,
      });
      return {
        duplicate: false as const,
        message: messageView(created),
        token: this.crypto.open({
          ciphertext: credentialRow.encryptedAccessToken,
          encryptedDek: credentialRow.encryptedDek,
          nonce: credentialRow.nonce,
          authTag: credentialRow.authTag,
          keyVersion: credentialRow.keyVersion,
        }),
        phoneNumberId: account.phoneNumberId,
        templateLanguage: template?.language,
        rejectionCode,
      };
    });

    if ('duplicate' in prepared && prepared.duplicate) return prepared.message;
    if (prepared.rejectionCode) {
      throw new ForbiddenException({
        code: prepared.rejectionCode,
        message: 'Message blocked by send policy',
      });
    }

    try {
      const result = await this.gateway.send({
        phoneNumberId: prepared.phoneNumberId,
        accessToken: prepared.token,
        recipient: prepared.message.recipient,
        ...(input.templateName
          ? {
              templateName: input.templateName,
              templateVariables: input.templateVariables,
              language: prepared.templateLanguage,
            }
          : { sessionText: input.sessionText }),
      });
      const updated = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
        const row = await tx.whatsAppMessage.update({
          where: { id: prepared.message.id },
          data: {
            status: 'SENT',
            providerMessageId: result.providerMessageId,
            sentAt: new Date(),
            ...(result.cost ? { cost: result.cost } : {}),
          },
        });
        await this.idempotency.complete(tx, tenant.organizationId, 'whatsapp.send', idempotencyKey, {
          id: row.id,
        });
        return row;
      });
      return messageView(updated);
    } catch (error) {
      await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
        await tx.whatsAppMessage.update({
          where: { id: prepared.message.id },
          data: { status: 'FAILED', errorCode: 'WHATSAPP_PROVIDER_ERROR' },
        });
      });
      throw error;
    }
  }

  async listMessages(
    tenant: TenantContext,
    query: { accountId?: string; status?: string; page?: number; limit?: number },
  ): Promise<{ items: WhatsAppMessage[]; total: number; page: number; limit: number }> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const where = {
        organizationId: tenant.organizationId,
        ...(query.accountId ? { accountId: query.accountId } : {}),
        ...(query.status ? { status: query.status as Prisma.EnumMessageStatusFilter } : {}),
      };
      const [rows, total] = await Promise.all([
        tx.whatsAppMessage.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.whatsAppMessage.count({ where }),
      ]);
      return { items: rows.map(messageView), total, page, limit };
    });
  }

  async listConversations(
    tenant: TenantContext,
    status?: string,
  ): Promise<WhatsAppConversation[]> {
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const rows = await tx.whatsAppConversation.findMany({
        where: {
          organizationId: tenant.organizationId,
          ...(status ? { status: status as 'ACTIVE' | 'DISCONNECTED' } : {}),
        },
        orderBy: { lastMessageAt: 'desc' },
      });
      return rows.map(conversationView);
    });
  }

  async assignConversation(
    tenant: TenantContext,
    id: string,
    assignedUserId: string | null,
  ): Promise<WhatsAppConversation> {
    const row = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const existing = await tx.whatsAppConversation.findFirst({
        where: { id, organizationId: tenant.organizationId },
      });
      if (!existing) throw new NotFoundException('Conversation not found');
      if (assignedUserId) {
        const staff = await tx.organizationUser.findFirst({
          where: { userId: assignedUserId, organizationId: tenant.organizationId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!staff) throw new BadRequestException('User is not a member of this organization');
      }
      return tx.whatsAppConversation.update({ where: { id }, data: { assignedUserId } });
    });
    return conversationView(row);
  }

  async conversationMessages(
    tenant: TenantContext,
    id: string,
  ): Promise<
    Array<{
      id: string;
      direction: string;
      content: string;
      providerMessageId: string | null;
      occurredAt: string;
    }>
  > {
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const conversation = await tx.whatsAppConversation.findFirst({
        where: { id, organizationId: tenant.organizationId },
        select: { id: true },
      });
      if (!conversation) throw new NotFoundException('Conversation not found');
      const rows = await tx.whatsAppConversationMessage.findMany({
        where: { organizationId: tenant.organizationId, conversationId: id },
        orderBy: { occurredAt: 'asc' },
      });
      return rows.map((row) => ({
        id: row.id,
        direction: row.direction,
        content: row.content,
        providerMessageId: row.providerMessageId,
        occurredAt: row.occurredAt.toISOString(),
      }));
    });
  }

  async reply(tenant: TenantContext, id: string, content: string): Promise<WhatsAppMessage> {
    const conversation = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const row = await tx.whatsAppConversation.findFirst({
        where: { id, organizationId: tenant.organizationId },
        select: { contact: true, accountId: true },
      });
      if (!row) throw new NotFoundException('Conversation not found');
      return row;
    });
    return this.send(
      tenant,
      { recipient: conversation.contact, sessionText: content, accountId: conversation.accountId },
      `reply:${id}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    );
  }

  async createCampaign(
    tenant: TenantContext,
    input: {
      accountId: string;
      templateId: string;
      name: string;
      audienceFilterJson: Record<string, unknown>;
      scheduledAt?: string;
    },
  ): Promise<WhatsAppCampaign> {
    const row = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const account = await tx.whatsAppAccount.findFirst({
        where: { id: input.accountId, organizationId: tenant.organizationId, status: 'ACTIVE' },
        select: { id: true },
      });
      const template = await tx.whatsAppTemplate.findFirst({
        where: { id: input.templateId, organizationId: tenant.organizationId, status: 'APPROVED' },
        select: { id: true },
      });
      if (!account || !template) throw new NotFoundException('Account or approved template not found');
      return tx.whatsAppCampaign.create({
        data: {
          organizationId: tenant.organizationId,
          accountId: input.accountId,
          templateId: input.templateId,
          name: input.name,
          audienceFilterJson: input.audienceFilterJson as Prisma.InputJsonValue,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
          status: input.scheduledAt ? 'SCHEDULED' : 'DRAFT',
        },
      });
    });
    return campaignView(row);
  }

  async listCampaigns(tenant: TenantContext, status?: string): Promise<WhatsAppCampaign[]> {
    return withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const rows = await tx.whatsAppCampaign.findMany({
        where: {
          organizationId: tenant.organizationId,
          ...(status ? { status: status as Prisma.EnumCampaignStatusFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(campaignView);
    });
  }

  async scheduleCampaign(
    tenant: TenantContext,
    id: string,
    scheduledAt: string,
  ): Promise<WhatsAppCampaign> {
    const row = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const campaign = await tx.whatsAppCampaign.findFirst({
        where: { id, organizationId: tenant.organizationId, status: { in: ['DRAFT', 'SCHEDULED'] } },
      });
      if (!campaign) throw new NotFoundException('Campaign cannot be scheduled');
      return tx.whatsAppCampaign.update({
        where: { id },
        data: { scheduledAt: new Date(scheduledAt), status: 'SCHEDULED' },
      });
    });
    return campaignView(row);
  }

  async sendCampaign(
    tenant: TenantContext,
    id: string,
    idempotencyKey: string,
  ): Promise<WhatsAppCampaign> {
    const claimContext = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const claim = await this.idempotency.claim(
        tx,
        tenant.organizationId,
        'whatsapp.campaign.send',
        idempotencyKey,
      );
      if (claim.duplicate) {
        const stored = claim.responseJson as { id?: string } | null;
        if (!stored?.id) throw new ConflictException('Idempotency key was already used');
        return { duplicate: true as const, id: stored.id };
      }
      const campaign = await tx.whatsAppCampaign.findFirst({
        where: { id, organizationId: tenant.organizationId, status: { in: ['DRAFT', 'SCHEDULED'] } },
        include: { template: { select: { name: true, category: true } } },
      });
      if (!campaign) throw new NotFoundException('Campaign cannot be sent');
      await tx.whatsAppCampaign.update({ where: { id }, data: { status: 'SENDING' } });
      await this.idempotency.complete(tx, tenant.organizationId, 'whatsapp.campaign.send', idempotencyKey, {
        id,
      });
      return {
        duplicate: false as const,
        id,
        accountId: campaign.accountId,
        templateName: campaign.template.name,
        purpose: campaign.template.category as ConsentPurposeValue,
        audienceFilterJson: campaign.audienceFilterJson,
      };
    });
    if (claimContext.duplicate) {
      return this.requireCampaign(tenant, claimContext.id);
    }

    const audience = await this.policy.resolveAudience(
      tenant,
      'WHATSAPP',
      claimContext.audienceFilterJson as Record<string, unknown>,
    );
    if (audience.length === 0) {
      throw new BadRequestException({
        code: 'AUDIENCE_FILTER_REQUIRED',
        message: 'audienceFilterJson.memberIds must contain at least one member id',
      });
    }
    let sent = 0;
    for (const entry of audience) {
      try {
        await this.send(
          tenant,
          {
            recipient: entry.recipient,
            templateName: claimContext.templateName,
            accountId: claimContext.accountId,
            purpose: claimContext.purpose,
            memberId: entry.memberId,
          },
          `campaign:${id}:${entry.memberId}`,
        );
        sent += 1;
      } catch {
        // Policy rejections and provider failures are per-recipient, not campaign-wide.
      }
    }
    const updated = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const row = await tx.whatsAppCampaign.update({
        where: { id },
        data: { status: 'SENT', sentCount: sent },
      });
      return row;
    });
    return campaignView(updated);
  }

  private async requireCampaign(tenant: TenantContext, id: string) {
    const row = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) =>
      tx.whatsAppCampaign.findFirst({ where: { id, organizationId: tenant.organizationId } }),
    );
    if (!row) throw new NotFoundException('Campaign not found');
    return campaignView(row);
  }

  private async resolveCredential(
    tenant: TenantContext,
    accountId: string,
  ): Promise<{ phoneNumberId: string; accessToken: string }> {
    const row = await withTenantTransaction(this.prisma, this.prismaIdentity(tenant), async (tx) => {
      const account = await tx.whatsAppAccount.findFirst({
        where: { id: accountId, organizationId: tenant.organizationId, status: 'ACTIVE' },
        select: { phoneNumberId: true },
      });
      if (!account) throw new NotFoundException('WhatsApp account not found');
      const credential = await tx.whatsAppCredential.findUnique({
        where: { accountId_organizationId: { accountId, organizationId: tenant.organizationId } },
      });
      if (!credential) throw new NotFoundException('WhatsApp credentials are not available');
      return { account, credential };
    });
    return {
      phoneNumberId: row.account.phoneNumberId,
      accessToken: this.crypto.open({
        ciphertext: row.credential.encryptedAccessToken,
        encryptedDek: row.credential.encryptedDek,
        nonce: row.credential.nonce,
        authTag: row.credential.authTag,
        keyVersion: row.credential.keyVersion,
      }),
    };
  }

  private prismaIdentity(tenant: TenantContext): {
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
