import type { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service';

export type TenantPrismaClient = Prisma.TransactionClient;

export interface TenantTxIdentity {
  organizationId: string;
  userId: string;
  isPlatformAdmin?: boolean;
}

/**
 * The only supported entry point for tenant-owned writes and reads. GUCs are
 * transaction-local (`set_config(..., true)`), so pooled connections cannot leak
 * one request's tenant into the next one — including under PgBouncer.
 */
export async function withTenantTransaction<T>(
  prisma: PrismaService,
  identity: TenantTxIdentity,
  fn: (tx: TenantPrismaClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await setTenantContext(tx, identity);
      return fn(tx);
    },
    { timeout: 10_000, maxWait: 5_000 },
  );
}

/**
 * Auth bootstrap only: sets a verified user id with an empty organization id.
 * `organization_users` RLS then exposes just that user's own memberships, which
 * is what the org switcher needs before any tenant has been selected.
 */
export async function withAuthBootstrap<T>(
  prisma: PrismaService,
  userId: string,
  fn: (tx: TenantPrismaClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', '', true)`;
      await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
      await tx.$executeRaw`SELECT set_config('app.is_platform_admin', 'false', true)`;
      return fn(tx);
    },
    { timeout: 10_000, maxWait: 5_000 },
  );
}

/** Platform-admin audit/system queries. Never call from a tenant-facing handler. */
export async function withPlatformContext<T>(
  prisma: PrismaService,
  fn: (tx: TenantPrismaClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.organization_id', '', true)`;
      await tx.$executeRaw`SELECT set_config('app.user_id', '', true)`;
      await tx.$executeRaw`SELECT set_config('app.is_platform_admin', 'true', true)`;
      return fn(tx);
    },
    { timeout: 10_000, maxWait: 5_000 },
  );
}

async function setTenantContext(tx: TenantPrismaClient, identity: TenantTxIdentity): Promise<void> {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${identity.organizationId}, true)`;
  await tx.$executeRaw`SELECT set_config('app.user_id', ${identity.userId}, true)`;
  await tx.$executeRaw`SELECT set_config('app.is_platform_admin', ${String(identity.isPlatformAdmin ?? false)}, true)`;
}
