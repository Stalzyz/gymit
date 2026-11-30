import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { withPlatformContext, withTenantTransaction } from '../database/tenant-transaction';

export interface AuditEntry {
  organizationId?: string;
  actorType: 'USER' | 'PLATFORM' | 'SYSTEM';
  actorId: string;
  action: string;
  targetType?: string;
  targetId?: string;
  reason?: string;
  requestId?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async write(entry: AuditEntry): Promise<void> {
    const data = {
      ...(entry.organizationId !== undefined ? { organizationId: entry.organizationId } : {}),
      actorType: entry.actorType,
      actorId: entry.actorId,
      action: entry.action,
      ...(entry.targetType !== undefined ? { targetType: entry.targetType } : {}),
      ...(entry.targetId !== undefined ? { targetId: entry.targetId } : {}),
      ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
      ...(entry.requestId !== undefined ? { requestId: entry.requestId } : {}),
    };

    if (entry.organizationId) {
      await withTenantTransaction(
        this.prisma,
        { organizationId: entry.organizationId, userId: entry.actorId },
        (tx) => tx.auditLog.create({ data }),
      );
      return;
    }

    await withPlatformContext(this.prisma, (tx) => tx.auditLog.create({ data }));
  }
}
