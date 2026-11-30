import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TenantPrismaClient } from '../database/tenant-transaction';

export interface PublishDomainEventInput {
  id?: string;
  type: string;
  version?: number;
  entityType: string;
  entityId: string;
  outletId?: string | null;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  occurredAt?: Date;
}

/**
 * The single supported way to write to the domain_event outbox. Callers must
 * pass the active tenant transaction, so the business change and its event
 * commit atomically. Automation and notifications are the only subscribers.
 */
@Injectable()
export class OutboxPublisherService {
  async publish(
    tx: TenantPrismaClient,
    organizationId: string,
    input: PublishDomainEventInput,
  ): Promise<string> {
    const id = input.id ?? randomUUID();
    await tx.domainEvent.create({
      data: {
        id,
        organizationId,
        eventType: input.type,
        schemaVersion: input.version ?? 1,
        entityType: input.entityType,
        entityId: input.entityId,
        ...(input.outletId ? { outletId: input.outletId } : {}),
        payload: input.payload as Prisma.InputJsonValue,
        idempotencyKey: input.idempotencyKey,
        ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
      },
    });
    return id;
  }

  /** Idempotent variant for existing business services that used createMany. */
  async publishIfAbsent(
    tx: TenantPrismaClient,
    organizationId: string,
    input: PublishDomainEventInput,
  ): Promise<void> {
    await tx.domainEvent.createMany({
      data: [{
        id: input.id ?? randomUUID(),
        organizationId,
        eventType: input.type,
        schemaVersion: input.version ?? 1,
        entityType: input.entityType,
        entityId: input.entityId,
        ...(input.outletId ? { outletId: input.outletId } : {}),
        payload: input.payload as Prisma.InputJsonValue,
        idempotencyKey: input.idempotencyKey,
        ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
      }],
      skipDuplicates: true,
    });
  }
}
