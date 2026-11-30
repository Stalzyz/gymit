import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { PERMISSIONS, SYSTEM_ROLES, type KnownPermission } from '@gym-saas/permissions';
import type { PermissionKey, TenantContext } from '@gym-saas/types';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type { CreateRoleDto, UpdateRoleDto, AssignRolesDto } from './roles.dto';

const SYSTEM_ROLE_KEYS = Object.keys(SYSTEM_ROLES) as (keyof typeof SYSTEM_ROLES)[];
const SYSTEM_ROLE_NAMES = new Set(
  SYSTEM_ROLE_KEYS.map((key) => SYSTEM_ROLES[key].name as string),
);
const KNOWN_PERMISSIONS = new Set<string>(PERMISSIONS);

@Injectable()
export class RolesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensurePermissions();
  }

  /** Reference data, not demo data: the canonical permission catalogue. */
  async ensurePermissions(): Promise<void> {
    for (const key of PERMISSIONS) {
      const module = key.split('.')[0] ?? 'general';
      await this.prisma.permission.upsert({
        where: { key },
        create: { key, module },
        update: { module },
      });
    }
  }

  async seedSystemRoles(
    tx: TenantPrismaClient,
    organizationId: string,
  ): Promise<Record<string, string>> {
    const permissions = await tx.permission.findMany({
      where: { key: { in: [...KNOWN_PERMISSIONS] } },
      select: { id: true, key: true },
    });
    const permissionIdByKey = new Map(permissions.map((permission) => [permission.key, permission.id]));
    const roleIds: Record<string, string> = {};

    for (const roleKey of SYSTEM_ROLE_KEYS) {
      const template = SYSTEM_ROLES[roleKey];
      const keys = template.permissions as readonly string[];
      const role = await tx.role.create({
        data: {
          organizationId,
          name: template.name,
          isSystem: true,
          outletScoped: roleKey === 'TRAINER',
          rolePermissions: {
            create: keys.flatMap((key) => {
              const permissionId = permissionIdByKey.get(key);
              return permissionId ? [{ permissionId }] : [];
            }),
          },
        },
      });
      roleIds[roleKey] = role.id;
    }
    return roleIds;
  }

  listPermissions(): readonly KnownPermission[] {
    return PERMISSIONS;
  }

  async listRoles(context: TenantContext): Promise<unknown[]> {
    return withTenantTransaction(this.prisma, context, async (tx) =>
      tx.role.findMany({
        where: { organizationId: context.organizationId },
        include: {
          rolePermissions: { include: { permission: { select: { key: true } } } },
        },
        orderBy: { name: 'asc' },
      }),
    );
  }

  async createRole(context: TenantContext, dto: CreateRoleDto): Promise<unknown> {
    this.assertPermissionKeys(dto.permissionKeys);
    if (SYSTEM_ROLE_NAMES.has(dto.name)) {
      throw new ConflictException('System role names are reserved; clone the role instead');
    }
    const role = await withTenantTransaction(this.prisma, context, async (tx) => {
      const permissionIdByKey = await this.permissionIds(tx, dto.permissionKeys);
      const created = await tx.role.create({
        data: {
          organizationId: context.organizationId,
          name: dto.name,
          outletScoped: dto.outletScoped ?? false,
          rolePermissions: {
            create: dto.permissionKeys.map((key) => ({ permissionId: permissionIdByKey.get(key)! })),
          },
        },
      });
      return created;
    });
    await this.tenantContext.bumpPermissionVersion(context.organizationId);
    return role;
  }

  async updateRole(context: TenantContext, id: string, dto: UpdateRoleDto): Promise<unknown> {
    if (dto.permissionKeys) this.assertPermissionKeys(dto.permissionKeys);
    const role = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.role.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!existing) throw new NotFoundException('Role not found');
      if (existing.isSystem) {
        throw new BadRequestException('System roles are immutable; clone the role instead');
      }

      const permissionIdByKey = dto.permissionKeys
        ? await this.permissionIds(tx, dto.permissionKeys)
        : undefined;
      return tx.role.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.outletScoped !== undefined ? { outletScoped: dto.outletScoped } : {}),
          ...(permissionIdByKey
            ? {
                rolePermissions: {
                  deleteMany: {},
                  create: dto.permissionKeys!.map((key) => ({
                    permissionId: permissionIdByKey.get(key)!,
                  })),
                },
              }
            : {}),
        },
      });
    });
    await this.tenantContext.bumpPermissionVersion(context.organizationId);
    return role;
  }

  async assignRoles(context: TenantContext, dto: AssignRolesDto): Promise<{ assigned: number }> {
    const assigned = await withTenantTransaction(this.prisma, context, async (tx) => {
      const membership = await tx.organizationUser.findFirst({
        where: {
          organizationId: context.organizationId,
          userId: dto.userId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      if (!membership) throw new NotFoundException('User is not an active member of this organization');

      const roles = await tx.role.findMany({
        where: { organizationId: context.organizationId, id: { in: dto.roleIds } },
        select: { id: true },
      });
      if (roles.length !== dto.roleIds.length) throw new NotFoundException('One or more roles not found');

      await tx.organizationUserRole.deleteMany({
        where: { organizationId: context.organizationId, organizationUserId: membership.id },
      });
      await tx.organizationUserRole.createMany({
        data: dto.roleIds.map((roleId) => ({
          organizationId: context.organizationId,
          organizationUserId: membership.id,
          roleId,
        })),
      });
      return dto.roleIds.length;
    });
    await this.tenantContext.bumpPermissionVersion(context.organizationId);
    return { assigned };
  }

  private assertPermissionKeys(keys: readonly string[]): void {
    const unknown = keys.find((key) => !KNOWN_PERMISSIONS.has(key));
    if (unknown) throw new BadRequestException(`Unknown permission: ${unknown}`);
  }

  private async permissionIds(
    tx: TenantPrismaClient,
    keys: readonly string[],
  ): Promise<Map<string, string>> {
    const rows = await tx.permission.findMany({
      where: { key: { in: [...keys] } },
      select: { id: true, key: true },
    });
    const map = new Map(rows.map((row) => [row.key, row.id]));
    if (map.size !== keys.length) throw new BadRequestException('One or more permissions are unknown');
    return map;
  }
}

export type KnownPermissionKey = PermissionKey;
