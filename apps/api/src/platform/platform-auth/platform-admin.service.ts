import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { PlatformPrismaService } from '../database/platform-prisma.service';
import { PrismaService } from '../database/prisma.service';
import { withTenantTransaction } from '../database/tenant-transaction';
import { AuditService } from '../audit/audit.service';
import type { PlatformIdentity } from '../access-control/request.types';
import type { UpdatePlatformOrganizationDto, UpdatePlatformOwnerDto } from './platform.dto';
import { slugify } from '../auth/auth.tokens';
import { RolesService } from '../../modules/roles/roles.service';
import { PasswordService } from '../auth/password.service';
import { normalizeEmail } from '../auth/auth.tokens';

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly platformPrisma: PlatformPrismaService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly roles: RolesService,
    private readonly passwords: PasswordService,
  ) {}

  async createOrganization(
    input: { name: string; ownerName: string; ownerEmail: string; ownerPassword: string },
    identity: PlatformIdentity,
    requestId?: string,
  ): Promise<unknown> {
    const id = randomUUID();
    const slug = `${slugify(input.name)}-${randomBytes(4).toString('hex')}`;
    const ownerEmail = normalizeEmail(input.ownerEmail);
    const existingOwner = await this.prisma.user.findUnique({
      where: { email: ownerEmail },
      select: { id: true },
    });
    if (existingOwner) throw new ConflictException('That owner email is already registered');

    const ownerId = randomUUID();
    const passwordHash = await this.passwords.hash(input.ownerPassword);
    await this.prisma.user.create({
      data: {
        id: ownerId,
        name: input.ownerName,
        email: ownerEmail,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });

    let createdOrganization: { id: string; name: string; slug: string; status: string };
    try {
      createdOrganization = await withTenantTransaction(
        this.prisma,
        { organizationId: id, userId: ownerId },
        async (tx) => {
          const created = await tx.organization.create({
            data: { id, name: input.name, slug, status: 'TRIAL' },
          });
          await tx.organizationSettings.create({
            data: { organizationId: id, settingsJson: {} },
          });
          await tx.outlet.create({
            data: { id: randomUUID(), organizationId: id, name: 'Main', code: 'MAIN', status: 'ACTIVE' },
          });
          const roleIds = await this.roles.seedSystemRoles(tx, id);
          const ownerRoleId = roleIds.GYM_OWNER;
          if (!ownerRoleId) throw new Error('Owner role was not seeded');
          const membership = await tx.organizationUser.create({
            data: { id: randomUUID(), organizationId: id, userId: ownerId, status: 'ACTIVE', title: 'Owner' },
          });
          await tx.organizationUserRole.create({
            data: { organizationId: id, organizationUserId: membership.id, roleId: ownerRoleId },
          });
          return created;
        },
      );
    } catch (error) {
      await this.prisma.user.delete({ where: { id: ownerId } }).catch(() => undefined);
      throw error;
    }

    const organization = { ...createdOrganization, ownerEmail };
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

  async updateOrganizationOwner(
    id: string,
    dto: UpdatePlatformOwnerDto,
    identity: PlatformIdentity,
    requestId?: string,
  ): Promise<unknown> {
    const organization = await this.platformPrisma.organization.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!organization) throw new NotFoundException('Organization not found');

    const owner = await this.platformPrisma.organizationUser.findFirst({
      where: {
        organizationId: id,
        status: 'ACTIVE',
        roleAssignments: { some: { role: { name: 'Gym Owner' } } },
      },
      orderBy: { joinedAt: 'asc' },
      select: { userId: true },
    });
    if (!owner) throw new NotFoundException('Gym Owner profile not found');

    const ownerName = dto.ownerName.trim();
    const ownerEmail = normalizeEmail(dto.ownerEmail);
    const existingEmailOwner = await this.prisma.user.findUnique({
      where: { email: ownerEmail },
      select: { id: true },
    });
    if (existingEmailOwner && existingEmailOwner.id !== owner.userId) {
      throw new ConflictException('That owner email is already registered');
    }

    const updated = await this.prisma.user.update({
      where: { id: owner.userId },
      data: { name: ownerName, email: ownerEmail },
      select: { id: true, name: true, email: true },
    });
    await this.audit.write({
      organizationId: id,
      actorType: 'PLATFORM',
      actorId: identity.platformUserId,
      action: 'platform.organization.owner.updated',
      targetType: 'user',
      targetId: updated.id,
      reason: 'Gym Owner profile updated from platform console',
      ...(requestId !== undefined ? { requestId } : {}),
    });
    return {
      organizationId: id,
      userId: updated.id,
      ownerName: updated.name,
      ownerEmail: updated.email,
    };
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
