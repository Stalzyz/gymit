import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TenantPrismaClient } from '../database/tenant-transaction';

export interface IdempotencyClaim {
  duplicate: boolean;
  responseJson: unknown | null;
}

/**
 * Org-scoped idempotency under RLS. The claim, the business state change and
 * the stored response all live in the same tenant transaction, so concurrent
 * replays cannot produce two state changes.
 */
@Injectable()
export class IdempotencyService {
  async claim(
    tx: TenantPrismaClient,
    organizationId: string,
    scope: string,
    key: string,
    ttlMs = 24 * 60 * 60 * 1000,
  ): Promise<IdempotencyClaim> {
    await tx.$executeRaw`
      DELETE FROM "idempotency_keys"
      WHERE "organizationId" = ${organizationId}::uuid
        AND "scope" = ${scope} AND "key" = ${key}
        AND "expiresAt" <= now()
    `;
    const inserted = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "idempotency_keys"
        ("id", "organizationId", "scope", "key", "expiresAt", "createdAt")
      VALUES
        (${randomUUID()}::uuid, ${organizationId}::uuid, ${scope}, ${key},
         ${new Date(Date.now() + ttlMs)}::timestamptz, now())
      ON CONFLICT ("organizationId", "scope", "key") DO NOTHING
      RETURNING "id"
    `;
    if (inserted.length > 0) return { duplicate: false, responseJson: null };

    const existing = await tx.idempotencyKey.findUnique({
      where: {
        organizationId_scope_key: { organizationId, scope, key },
      },
      select: { responseJson: true },
    });
    return { duplicate: true, responseJson: existing?.responseJson ?? null };
  }

  async complete(
    tx: TenantPrismaClient,
    organizationId: string,
    scope: string,
    key: string,
    responseJson: unknown,
  ): Promise<void> {
    await tx.idempotencyKey.update({
      where: { organizationId_scope_key: { organizationId, scope, key } },
      data: { responseJson: responseJson as Prisma.InputJsonValue },
    });
  }
}
