import { Injectable } from '@nestjs/common';
import type {
  CommunicationChannelValue,
  ConsentPurposeValue,
  TenantContext,
} from '@gym-saas/types';
import { PrismaService } from '../database/prisma.service';
import { withTenantTransaction, type TenantPrismaClient } from '../database/tenant-transaction';

export const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface SendPolicyInput {
  channel: CommunicationChannelValue;
  recipient: string;
  purpose: ConsentPurposeValue;
  memberId?: string;
  /** Session messages may only be sent inside the 24 h service window. */
  sessionMessage?: boolean;
}

export type SendPolicyResult =
  | { allowed: true; memberId: string | null }
  | { allowed: false; code: string; message: string };

const normalize = (channel: CommunicationChannelValue, recipient: string): string =>
  channel === 'EMAIL' ? recipient.trim().toLowerCase() : recipient.trim();

/**
 * The single consent/suppression/window gate for every outbound message.
 * It queries tenant tables through the RLS transaction only and never imports
 * a business module, so automation can call it with a resolved recipient.
 */
@Injectable()
export class MessagingPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async authorize(tenant: TenantContext, input: SendPolicyInput): Promise<SendPolicyResult> {
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) =>
      this.authorizeIn(tx, tenant, input),
    );
  }

  /** Same check inside an existing tenant transaction (used by send paths). */
  async authorizeIn(
    tx: TenantPrismaClient,
    tenant: TenantContext,
    input: SendPolicyInput,
  ): Promise<SendPolicyResult> {
    const recipient = normalize(input.channel, input.recipient);
    const suppression = await tx.suppressionList.findFirst({
      where: {
        organizationId: tenant.organizationId,
        channel: input.channel,
        recipient: { equals: recipient, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (suppression) {
      return {
        allowed: false,
        code: 'RECIPIENT_SUPPRESSED',
        message: 'Recipient is on the suppression list',
      };
    }

    const member = await this.resolveMember(tx, tenant.organizationId, input);
    if (input.purpose === 'MARKETING') {
      if (!member) {
        return {
          allowed: false,
          code: 'CONSENT_REQUIRED',
          message: 'Marketing messages require a member with recorded opt-in',
        };
      }
      const consent = await tx.communicationConsent.findUnique({
        where: {
          organizationId_memberId_channel_purpose: {
            organizationId: tenant.organizationId,
            memberId: member.id,
            channel: input.channel,
            purpose: input.purpose,
          },
        },
        select: { status: true },
      });
      if (consent?.status !== 'OPT_IN') {
        return {
          allowed: false,
          code: 'CONSENT_REQUIRED',
          message: 'Marketing messages require recorded opt-in for this channel',
        };
      }
    }

    if (input.channel === 'WHATSAPP' && input.sessionMessage) {
      const conversation = await tx.whatsAppConversation.findFirst({
        where: { organizationId: tenant.organizationId, contact: recipient },
        select: { lastMessageAt: true },
      });
      const lastInbound = await tx.whatsAppConversationMessage.findFirst({
        where: {
          organizationId: tenant.organizationId,
          direction: 'INBOUND',
          conversation: { contact: recipient },
        },
        orderBy: { occurredAt: 'desc' },
        select: { occurredAt: true },
      });
      const windowAnchor = lastInbound?.occurredAt ?? conversation?.lastMessageAt ?? null;
      if (!windowAnchor || Date.now() - windowAnchor.getTime() > WHATSAPP_WINDOW_MS) {
        return {
          allowed: false,
          code: 'WHATSAPP_WINDOW_CLOSED',
          message: 'Session messages require an inbound message within the last 24 hours',
        };
      }
    }

    return { allowed: true, memberId: member?.id ?? null };
  }

  /**
   * Deliberately minimal audience contract: explicit member ids only. Broader
   * segment filters belong to the Phase 5 automation builder, not to Phase 4.
   */
  async resolveAudience(
    tenant: TenantContext,
    channel: CommunicationChannelValue,
    filter: Record<string, unknown>,
  ): Promise<Array<{ memberId: string; recipient: string }>> {
    const rawIds = filter.memberIds;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 1000) {
      return [];
    }
    const memberIds = rawIds.filter((id): id is string => typeof id === 'string');
    return withTenantTransaction(this.prisma, this.identity(tenant), async (tx) => {
      const members = await tx.member.findMany({
        where: { organizationId: tenant.organizationId, id: { in: memberIds }, deletedAt: null },
        select: { id: true, phone: true, email: true },
      });
      return members
        .map((member) => ({
          memberId: member.id,
          recipient: channel === 'WHATSAPP' ? member.phone : (member.email ?? ''),
        }))
        .filter((entry) => entry.recipient.length > 0);
    });
  }

  private async resolveMember(
    tx: TenantPrismaClient,
    organizationId: string,
    input: SendPolicyInput,
  ): Promise<{ id: string } | null> {
    if (input.memberId) {
      return tx.member.findFirst({
        where: { id: input.memberId, organizationId, deletedAt: null },
        select: { id: true },
      });
    }
    const recipient = normalize(input.channel, input.recipient);
    if (input.channel === 'WHATSAPP') {
      return tx.member.findFirst({
        where: { organizationId, phone: recipient, deletedAt: null },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
      });
    }
    return tx.member.findFirst({
      where: { organizationId, email: { equals: recipient, mode: 'insensitive' }, deletedAt: null },
      select: { id: true },
      orderBy: { createdAt: 'desc' },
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
