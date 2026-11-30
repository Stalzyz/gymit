import { Injectable, NotFoundException } from '@nestjs/common';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { AuditService } from '../audit/audit.service';
import type { PlatformIdentity } from '../access-control/request.types';

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly platformPrisma: PlatformPrismaService,
    private readonly audit: AuditService,
  ) {}

  listOrganizations(): Promise<unknown[]> {
    return this.platformPrisma.organization.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  listAuditLogs(organizationId?: string): Promise<unknown[]> {
    return this.platformPrisma.auditLog.findMany({
      where: organizationId ? { organizationId } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async suspendOrganization(
    id: string,
    reason: string,
    identity: PlatformIdentity,
    requestId?: string,
  ): Promise<unknown> {
    const existing = await this.platformPrisma.organization.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Organization not found');
    const updated = await this.platformPrisma.organization.update({
      where: { id },
      data: { status: 'SUSPENDED' },
    });
    await this.audit.write({
      organizationId: id,
      actorType: 'PLATFORM',
      actorId: identity.platformUserId,
      action: 'platform.organization.suspended',
      targetType: 'organization',
      targetId: id,
      reason,
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return updated;
  }
}
