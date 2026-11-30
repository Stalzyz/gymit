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
  EmailAccount,
  EmailCampaign,
  EmailTemplate,
  TenantContext,
} from '@gym-saas/types';
import { createTransport } from 'nodemailer';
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

export interface ConnectEmailInput {
  senderEmail: string;
  provider: string;
  secret: Record<string, string>;
  dailyLimit?: number;
}

export interface SendEmailInput {
  recipient: string;
  subject: string;
  htmlContent: string;
  purpose?: ConsentPurposeValue;
  memberId?: string;
  accountId?: string;
}

const accountView = (row: {
  id: string;
  senderEmail: string;
  provider: string;
  status: string;
  dailyLimit: number;
}): EmailAccount => ({
  id: row.id,
  senderEmail: row.senderEmail,
  provider: row.provider as EmailAccount['provider'],
  status: row.status as EmailAccount['status'],
  dailyLimit: row.dailyLimit,
});

const templateView = (row: {
  id: string;
  name: string;
  subject: string;
  htmlContent: string;
  variablesJson: Prisma.JsonValue;
}): EmailTemplate => ({
  id: row.id,
  name: row.name,
  subject: row.subject,
  htmlContent: row.htmlContent,
  variablesJson: Array.isArray(row.variablesJson)
    ? row.variablesJson.filter((value): value is string => typeof value === 'string')
    : [],
});

const campaignView = (row: {
  id: string;
  templateId: string;
  accountId: string | null;
  name: string;
  audienceFilterJson: Prisma.JsonValue;
  scheduledAt: Date | null;
  status: string;
  sentCount: number;
}): EmailCampaign => ({
  id: row.id,
  templateId: row.templateId,
  accountId: row.accountId,
  name: row.name,
  audienceFilterJson:
    typeof row.audienceFilterJson === 'object' && row.audienceFilterJson !== null
      ? (row.audienceFilterJson as Record<string, unknown>)
      : {},
  scheduledAt: row.scheduledAt?.toISOString() ?? null,
  status: row.status as EmailCampaign['status'],
  sentCount: row.sentCount,
});

@Injectable()
export class EmailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly policy: MessagingPolicyService,
  ) {}

  async list(tenant: TenantContext): Promise<EmailAccount[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.emailAccount.findMany({ orderBy: { createdAt: 'asc' } });
      return rows.map(accountView);
    });
  }

  async connect(tenant: TenantContext, input: ConnectEmailInput): Promise<EmailAccount> {
    const sealed = this.crypto.seal(JSON.stringify(input.secret));
    const created = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const account = await tx.emailAccount.create({
        data: {
          organizationId: tenant.organizationId,
          senderEmail: input.senderEmail.toLowerCase(),
          provider: input.provider as 'RESEND' | 'SMTP' | 'SES',
          dailyLimit: input.dailyLimit ?? 1000,
        },
      });
      await tx.emailCredential.create({
        data: {
          organizationId: tenant.organizationId,
          accountId: account.id,
          encryptedSecret: sealed.ciphertext,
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
      action: 'email.connected',
      targetType: 'email_account',
      targetId: created.id,
      requestId: tenant.requestId,
    });
    return accountView(created);
  }

  async testConnection(tenant: TenantContext, accountId: string): Promise<{ ok: boolean }> {
    const account = await this.resolveAccount(tenant, accountId);
    this.assertImplemented(account.provider);
    const transport = this.transport(account.secret);
    await transport.verify();
    return { ok: true };
  }

  async disconnect(tenant: TenantContext, accountId: string): Promise<EmailAccount> {
    const updated = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const account = await tx.emailAccount.findFirst({
        where: { id: accountId, organizationId: tenant.organizationId },
      });
      if (!account) throw new NotFoundException('Email account not found');
      await tx.emailCredential.deleteMany({
        where: { organizationId: tenant.organizationId, accountId },
      });
      return tx.emailAccount.update({ where: { id: accountId }, data: { status: 'DISCONNECTED' } });
    });
    return accountView(updated);
  }

  async createTemplate(
    tenant: TenantContext,
    input: { name: string; subject: string; htmlContent: string; variablesJson?: string[] },
  ): Promise<EmailTemplate> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      try {
        return await tx.emailTemplate.create({
          data: {
            organizationId: tenant.organizationId,
            name: input.name,
            subject: input.subject,
            htmlContent: input.htmlContent,
            variablesJson: (input.variablesJson ?? []) as Prisma.InputJsonValue,
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException({
            code: 'EMAIL_TEMPLATE_EXISTS',
            message: 'A template with that name already exists',
          });
        }
        throw error;
      }
    });
    return templateView(row);
  }

  async updateTemplate(
    tenant: TenantContext,
    id: string,
    input: Partial<{ name: string; subject: string; htmlContent: string; variablesJson: string[] }>,
  ): Promise<EmailTemplate> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const existing = await tx.emailTemplate.findFirst({
        where: { id, organizationId: tenant.organizationId },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Email template not found');
      return tx.emailTemplate.update({
        where: { id },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.subject !== undefined ? { subject: input.subject } : {}),
          ...(input.htmlContent !== undefined ? { htmlContent: input.htmlContent } : {}),
          ...(input.variablesJson !== undefined
            ? { variablesJson: input.variablesJson as Prisma.InputJsonValue }
            : {}),
        },
      });
    });
    return templateView(row);
  }

  async listTemplates(tenant: TenantContext): Promise<EmailTemplate[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.emailTemplate.findMany({
        where: { organizationId: tenant.organizationId },
        orderBy: { name: 'asc' },
      });
      return rows.map(templateView);
    });
  }

  /** Shared send path for direct sends, campaigns and the notification service. */
  async send(
    tenant: TenantContext,
    input: SendEmailInput,
    idempotencyKey: string,
  ): Promise<{ id: string; status: string; providerMessageId: string | null; duplicate: boolean }> {
    const prepared = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const claim = await this.idempotency.claim(tx, tenant.organizationId, 'email.send', idempotencyKey);
      if (claim.duplicate) {
        const stored = claim.responseJson as { id?: string; providerMessageId?: string | null } | null;
        if (stored?.id) {
          return {
            duplicate: true as const,
            id: stored.id,
            providerMessageId: stored.providerMessageId ?? null,
          };
        }
        throw new ConflictException('Idempotency key was already used');
      }
      const accountRow = await tx.emailAccount.findFirst({
        where: {
          organizationId: tenant.organizationId,
          ...(input.accountId ? { id: input.accountId } : {}),
          status: 'ACTIVE',
        },
        orderBy: { createdAt: 'asc' },
        include: { credential: true },
      });
      if (!accountRow?.credential) throw new NotFoundException('No active email account is connected');
      const credential = this.crypto.open({
        ciphertext: accountRow.credential.encryptedSecret,
        encryptedDek: accountRow.credential.encryptedDek,
        nonce: accountRow.credential.nonce,
        authTag: accountRow.credential.authTag,
        keyVersion: accountRow.credential.keyVersion,
      });
      const policy: SendPolicyResult = await this.policy.authorizeIn(tx, tenant, {
        channel: 'EMAIL',
        recipient: input.recipient,
        purpose: input.purpose ?? 'UTILITY',
        ...(input.memberId ? { memberId: input.memberId } : {}),
      });
      if (!policy.allowed) {
        throw new ForbiddenException({ code: policy.code, message: policy.message });
      }
      await this.idempotency.complete(tx, tenant.organizationId, 'email.send', idempotencyKey, {
        id: accountRow.id,
      });
      return {
        duplicate: false as const,
        id: accountRow.id,
        senderEmail: accountRow.senderEmail,
        provider: accountRow.provider,
        secret: credential,
        recipient: input.recipient,
        subject: input.subject,
        htmlContent: input.htmlContent,
      };
    });
    if (prepared.duplicate) {
      return {
        id: prepared.id,
        status: 'SENT',
        providerMessageId: prepared.providerMessageId,
        duplicate: true,
      };
    }
    this.assertImplemented(prepared.provider);
    const transport = this.transport(JSON.parse(prepared.secret) as Record<string, string>);
    const info = await transport.sendMail({
      from: prepared.senderEmail,
      to: prepared.recipient,
      subject: prepared.subject,
      html: prepared.htmlContent,
    });
    const providerMessageId = typeof info.messageId === 'string' ? info.messageId : null;
    await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      await tx.emailEvent.create({
        data: {
          organizationId: tenant.organizationId,
          recipient: prepared.recipient.toLowerCase(),
          type: 'SENT',
          providerMessageId,
          occurredAt: new Date(),
        },
      });
      await this.idempotency.complete(tx, tenant.organizationId, 'email.send', idempotencyKey, {
        id: prepared.id,
        providerMessageId,
      });
    });
    return { id: prepared.id, status: 'SENT', providerMessageId, duplicate: false };
  }

  async createCampaign(
    tenant: TenantContext,
    input: {
      templateId: string;
      accountId?: string;
      name: string;
      audienceFilterJson: Record<string, unknown>;
      scheduledAt?: string;
    },
  ): Promise<EmailCampaign> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const template = await tx.emailTemplate.findFirst({
        where: { id: input.templateId, organizationId: tenant.organizationId },
        select: { id: true },
      });
      if (!template) throw new NotFoundException('Email template not found');
      if (input.accountId) {
        const account = await tx.emailAccount.findFirst({
          where: { id: input.accountId, organizationId: tenant.organizationId, status: 'ACTIVE' },
          select: { id: true },
        });
        if (!account) throw new NotFoundException('Email account not found');
      }
      return tx.emailCampaign.create({
        data: {
          organizationId: tenant.organizationId,
          templateId: input.templateId,
          accountId: input.accountId,
          name: input.name,
          audienceFilterJson: input.audienceFilterJson as Prisma.InputJsonValue,
          scheduledAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
          status: input.scheduledAt ? 'SCHEDULED' : 'DRAFT',
        },
      });
    });
    return campaignView(row);
  }

  async listCampaigns(tenant: TenantContext): Promise<EmailCampaign[]> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.emailCampaign.findMany({
        where: { organizationId: tenant.organizationId },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(campaignView);
    });
  }

  async scheduleCampaign(
    tenant: TenantContext,
    id: string,
    scheduledAt: string,
  ): Promise<EmailCampaign> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const campaign = await tx.emailCampaign.findFirst({
        where: { id, organizationId: tenant.organizationId, status: { in: ['DRAFT', 'SCHEDULED'] } },
      });
      if (!campaign) throw new NotFoundException('Campaign cannot be scheduled');
      return tx.emailCampaign.update({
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
  ): Promise<EmailCampaign> {
    const claimed = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const claim = await this.idempotency.claim(
        tx,
        tenant.organizationId,
        'email.campaign.send',
        idempotencyKey,
      );
      if (claim.duplicate) {
        const stored = claim.responseJson as { id?: string } | null;
        if (!stored?.id) throw new ConflictException('Idempotency key was already used');
        return { duplicate: true as const, id: stored.id };
      }
      const campaign = await tx.emailCampaign.findFirst({
        where: { id, organizationId: tenant.organizationId, status: { in: ['DRAFT', 'SCHEDULED'] } },
        include: { template: { select: { subject: true, htmlContent: true } } },
      });
      if (!campaign) throw new NotFoundException('Campaign cannot be sent');
      await tx.emailCampaign.update({ where: { id }, data: { status: 'SENDING' } });
      await this.idempotency.complete(tx, tenant.organizationId, 'email.campaign.send', idempotencyKey, {
        id,
      });
      return {
        duplicate: false as const,
        id,
        subject: campaign.template.subject,
        htmlContent: campaign.template.htmlContent,
        accountId: campaign.accountId ?? undefined,
        audienceFilterJson: campaign.audienceFilterJson,
      };
    });
    if (claimed.duplicate) return this.requireCampaign(tenant, claimed.id);

    const audience = await this.policy.resolveAudience(
      tenant,
      'EMAIL',
      claimed.audienceFilterJson as Record<string, unknown>,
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
            subject: claimed.subject,
            htmlContent: claimed.htmlContent,
            purpose: 'MARKETING',
            memberId: entry.memberId,
            ...(claimed.accountId ? { accountId: claimed.accountId } : {}),
          },
          `campaign:${id}:${entry.memberId}`,
        );
        sent += 1;
      } catch {
        // Suppressed and non-opted-in recipients are skipped, not retried.
      }
    }
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      tx.emailCampaign.update({ where: { id }, data: { status: 'SENT', sentCount: sent } }),
    );
    return campaignView(row);
  }

  async listEvents(
    tenant: TenantContext,
    query: { campaignId?: string; type?: string },
  ): Promise<Array<{ id: string; type: string; recipient: string; occurredAt: string }>> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const rows = await tx.emailEvent.findMany({
        where: {
          organizationId: tenant.organizationId,
          ...(query.campaignId ? { campaignId: query.campaignId } : {}),
          ...(query.type ? { type: query.type as Prisma.EnumEmailEventTypeFilter } : {}),
        },
        orderBy: { occurredAt: 'desc' },
        take: 200,
      });
      return rows.map((row) => ({
        id: row.id,
        type: row.type,
        recipient: row.recipient,
        occurredAt: row.occurredAt.toISOString(),
      }));
    });
  }

  /** Signed provider webhook: tenant identity comes from a stored message id. */
  async recordProviderEvent(
    organizationId: string,
    input: { messageId: string; type: string; recipient?: string; occurredAt?: string },
  ): Promise<{ recorded: boolean; suppressed: boolean }> {
    return withTenantTransaction(
      this.prisma,
      { organizationId, userId: 'webhook' },
      async (tx) => {
        const stored = await tx.emailEvent.findFirst({
          where: { organizationId, providerMessageId: input.messageId },
          select: { id: true, campaignId: true, recipient: true },
        });
        if (!stored) return { recorded: false, suppressed: false };
        try {
          await tx.emailEvent.create({
            data: {
              organizationId,
              campaignId: stored.campaignId,
              recipient: stored.recipient,
              type: input.type as
                | 'SENT'
                | 'DELIVERED'
                | 'BOUNCE'
                | 'COMPLAINT'
                | 'OPEN'
                | 'CLICK'
                | 'UNSUBSCRIBE',
              providerMessageId: input.messageId,
              providerEventId: input.messageId,
              occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
            },
          });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            return { recorded: false, suppressed: false };
          }
          throw error;
        }
        if (['BOUNCE', 'COMPLAINT', 'UNSUBSCRIBE'].includes(input.type)) {
          await tx.suppressionList.upsert({
            where: {
              organizationId_channel_recipient: {
                organizationId,
                channel: 'EMAIL',
                recipient: stored.recipient,
              },
            },
            create: {
              organizationId,
              channel: 'EMAIL',
              recipient: stored.recipient,
              reason: input.type,
            },
            update: { reason: input.type },
          });
          return { recorded: true, suppressed: true };
        }
        return { recorded: true, suppressed: false };
      },
    );
  }

  private async resolveAccount(
    tenant: TenantContext,
    accountId: string,
  ): Promise<{ provider: string; secret: Record<string, string> }> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const account = await tx.emailAccount.findFirst({
        where: { id: accountId, organizationId: tenant.organizationId, status: 'ACTIVE' },
        include: { credential: true },
      });
      if (!account?.credential) throw new NotFoundException('Email account not found');
      return { account, credential: account.credential };
    });
    return {
      provider: row.account.provider,
      secret: JSON.parse(
        this.crypto.open({
          ciphertext: row.credential.encryptedSecret,
          encryptedDek: row.credential.encryptedDek,
          nonce: row.credential.nonce,
          authTag: row.credential.authTag,
          keyVersion: row.credential.keyVersion,
        }),
      ) as Record<string, string>,
    };
  }

  private async requireCampaign(tenant: TenantContext, id: string): Promise<EmailCampaign> {
    const row = await withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      tx.emailCampaign.findFirst({ where: { id, organizationId: tenant.organizationId } }),
    );
    if (!row) throw new NotFoundException('Campaign not found');
    return campaignView(row);
  }

  private assertImplemented(provider: string): void {
    if (provider !== 'SMTP') {
      throw new ServiceUnavailableException({
        code: 'EMAIL_PROVIDER_NOT_IMPLEMENTED',
        message: 'Only SMTP is implemented in Phase 4',
      });
    }
  }

  private transport(secret: Record<string, string>) {
    if (secret.url) return createTransport(secret.url);
    return createTransport({
      host: secret.host ?? 'localhost',
      port: secret.port ? Number(secret.port) : 1025,
      secure: secret.secure === 'true',
      ...(secret.user ? { auth: { user: secret.user, pass: secret.password ?? '' } } : {}),
    });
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
