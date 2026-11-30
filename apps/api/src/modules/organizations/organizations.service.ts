import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { slugify } from '../../platform/auth/auth.tokens';
import { TenantContextService, type MembershipSummary } from '../../platform/tenant/tenant-context.service';
import { AuditService } from '../../platform/audit/audit.service';
import { RolesService } from '../roles/roles.service';
import type { CreateOrganizationDto, UpdateOrganizationDto } from './organizations.dto';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly roles: RolesService,
    private readonly audit: AuditService,
  ) {}

  listForUser(userId: string): Promise<MembershipSummary[]> {
    return this.tenants.listMemberships(userId);
  }

  /** Called only after the global user row has been committed. */
  async provision(userId: string, dto: CreateOrganizationDto): Promise<MembershipSummary> {
    const organizationId = randomUUID();
    const slug = `${slugify(dto.name)}-${randomBytes(4).toString('hex')}`;

    await withTenantTransaction(this.prisma, { organizationId, userId }, async (tx) => {
      await tx.organization.create({
        data: {
          id: organizationId,
          name: dto.name,
          slug,
          status: 'TRIAL',
        },
      });
      const membership = await tx.organizationUser.create({
        data: {
          id: randomUUID(),
          organizationId,
          userId,
          status: 'ACTIVE',
          title: 'Owner',
        },
      });
      await tx.organizationSettings.create({
        data: { organizationId, settingsJson: {} },
      });
      // A real primary outlet, not demo data: every gym needs one for operations.
      await tx.outlet.create({
        data: { id: randomUUID(), organizationId, name: 'Main', code: 'MAIN', status: 'ACTIVE' },
      });
      const roleIds = await this.roles.seedSystemRoles(tx, organizationId);
      const ownerRoleId = roleIds.GYM_OWNER;
      if (!ownerRoleId) throw new Error('Owner role was not seeded');
      await tx.organizationUserRole.create({
        data: { organizationId, organizationUserId: membership.id, roleId: ownerRoleId },
      });
    });

    await this.audit.write({
      organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'organization.created',
      targetType: 'organization',
      targetId: organizationId,
      reason: 'Organization provisioned during registration',
    });

    return {
      organizationId,
      organizationName: dto.name,
      slug,
      status: 'TRIAL',
    };
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    // The organizations SELECT policy also admits any org the user belongs to;
    // endpoint access must still follow the explicitly selected tenant.
    if (id !== context.organizationId) throw new NotFoundException('Organization not found');
    const organization = await withTenantTransaction(this.prisma, context, async (tx) =>
      tx.organization.findFirst({
        where: { id },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          timezone: true,
          currency: true,
          stateCode: true,
          logoUrl: true,
          settings: { select: { settingsJson: true } },
        },
      }),
    );
    if (!organization) throw new NotFoundException('Organization not found');
    return organization;
  }

  async update(context: TenantContext, id: string, dto: UpdateOrganizationDto): Promise<unknown> {
    if (id !== context.organizationId) throw new NotFoundException('Organization not found');
    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.organization.findFirst({
        where: { id },
        select: { id: true },
      });
      if (!existing) throw new NotFoundException('Organization not found');
      const updated = await tx.organization.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.stateCode !== undefined ? { stateCode: dto.stateCode } : {}),
          ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
        },
      });
      const current = await tx.organizationSettings.findUnique({
        where: { organizationId: id },
        select: { settingsJson: true },
      });
      const theme = Object.fromEntries(
        Object.entries({
          primaryColor: dto.primaryColor,
          secondaryColor: dto.secondaryColor,
          accentColor: dto.accentColor,
          backgroundColor: dto.backgroundColor,
          surfaceColor: dto.surfaceColor,
          textColor: dto.textColor,
        }).filter(([, value]) => value !== undefined),
      );
      if (Object.keys(theme).length > 0) {
        const existingSettings =
          current?.settingsJson && typeof current.settingsJson === 'object' && !Array.isArray(current.settingsJson)
            ? current.settingsJson
            : {};
        await tx.organizationSettings.upsert({
          where: { organizationId: id },
          create: { organizationId: id, settingsJson: { ...existingSettings, theme } },
          update: { settingsJson: { ...existingSettings, theme } },
        });
      }
      return updated;
    });
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action: 'organization.updated',
      targetType: 'organization',
      targetId: id,
      reason: 'Organization settings changed',
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
    return updated;
  }
}
