import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type { CreateOutletDto, UpdateOutletDto } from './outlets.dto';

@Injectable()
export class OutletsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
  ) {}

  list(context: TenantContext, outletId?: string): Promise<unknown[]> {
    // The active outlet header validates scope but does not filter management
    // lists; callers use the explicit `outletId` query filter when they need one.
    this.tenants.assertOutletAccess(context, outletId);
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const outlets = await tx.outlet.findMany({
        where: {
          organizationId: context.organizationId,
          deletedAt: null,
          ...(outletId !== undefined ? { id: outletId } : {}),
        },
        orderBy: { name: 'asc' },
      });
      return outlets.filter(
        (outlet) =>
          context.allowedOutletIds === 'ALL' || context.allowedOutletIds.includes(outlet.id),
      );
    });
  }

  async create(context: TenantContext, dto: CreateOutletDto): Promise<unknown> {
    return withTenantTransaction(this.prisma, context, (tx) =>
      tx.outlet.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          name: dto.name,
          code: dto.code,
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          status: 'ACTIVE',
        },
      }),
    );
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    const outlet = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.outlet.findFirst({
        where: { id, organizationId: context.organizationId, deletedAt: null },
      }),
    );
    if (!outlet) throw new NotFoundException('Outlet not found');
    this.tenants.assertOutletAccess(context, outlet.id);
    return outlet;
  }

  async update(context: TenantContext, id: string, dto: UpdateOutletDto): Promise<unknown> {
    await this.get(context, id);
    return withTenantTransaction(this.prisma, context, (tx) =>
      tx.outlet.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      }),
    );
  }
}
