import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { AuditService } from '../audit/audit.service';
import type { PlatformIdentity } from '../access-control/request.types';
import type { UpdatePlatformOrganizationDto } from './platform.dto';
import { slugify } from '../auth/auth.tokens';
import { RolesService } from '../../modules/roles/roles.service';

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly platformPrisma: PlatformPrismaService,
    private readonly audit: AuditService,
    private readonly roles: RolesService,
  ) {}

  async createOrganization(name: string, identity: PlatformIdentity, requestId?: string): Promise<unknown> {
    const id = randomUUID();
    const slug = `${slugify(name)}-${randomBytes(4).toString('hex')}`;
    const organization = await this.platformPrisma.$transaction(async (tx) => {
      const created = await tx.organization.create({
        data: { id, name, slug, status: 'TRIAL' },
      });
      await tx.organizationSettings.create({
        data: { organizationId: id, settingsJson: {} },
      });
      await tx.outlet.create({
        data: { id: randomUUID(), organizationId: id, name: 'Main', code: 'MAIN', status: 'ACTIVE' },
      });
      await this.roles.seedSystemRoles(tx as never, id);
      return created;
    });
    await this.audit.write({
      organizationId: id,
      actorType: 'PLATFORM',
      actorId: identity.platformUserId,
      action: 'platform.organization.created',
      targetType: 'organization',
      targetId: id,
      reason: 'Organization created from platform console',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return organization;
  }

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

  async updateOrganization(
    id: string,
    dto: UpdatePlatformOrganizationDto,
    identity: PlatformIdentity,
    requestId?: string,
  ): Promise<unknown> {
    const existing = await this.platformPrisma.organization.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundException('Organization not found');
    const { primaryColor, secondaryColor, accentColor, backgroundColor, surfaceColor, textColor, ...organizationData } = dto;
    const updated = await this.platformPrisma.organization.update({ where: { id }, data: organizationData });
    const theme = Object.fromEntries(
      Object.entries({ primaryColor, secondaryColor, accentColor, backgroundColor, surfaceColor, textColor })
        .filter(([, value]) => value !== undefined),
    );
    if (Object.keys(theme).length > 0) {
      const current = await this.platformPrisma.organizationSettings.findUnique({
        where: { organizationId: id },
        select: { settingsJson: true },
      });
      const existingSettings =
        current?.settingsJson && typeof current.settingsJson === 'object' && !Array.isArray(current.settingsJson)
          ? current.settingsJson
          : {};
      await this.platformPrisma.organizationSettings.upsert({
        where: { organizationId: id },
        create: { organizationId: id, settingsJson: { ...existingSettings, theme } },
        update: { settingsJson: { ...existingSettings, theme } },
      });
    }
    await this.audit.write({
      organizationId: id,
      actorType: 'PLATFORM',
      actorId: identity.platformUserId,
      action: 'platform.organization.settings.updated',
      targetType: 'organization',
      targetId: id,
      reason: 'Organization branding/settings updated',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return updated;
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
