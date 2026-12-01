import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MemberStatus as PrismaMemberStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { TenantContext } from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import {
  HEALTH_QUESTIONNAIRE_FIELDS,
  HEALTH_QUESTIONNAIRE_VERSION,
} from '../member-portal/health-questionnaire';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import type {
  AssignMemberTagDto,
  CreateMemberDocumentDto,
  CreateMemberDto,
  CreateMemberNoteDto,
  CreateMemberTagDto,
  ListMembersQueryDto,
  UpdateMemberDto,
  UpsertMemberProfileDto,
} from './members.dto';

const notFound = (): NotFoundException =>
  new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member not found' });

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantContextService,
    private readonly audit: AuditService,
  ) {}

  async list(context: TenantContext, query: ListMembersQueryDto): Promise<unknown> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    if (query.outletId !== undefined) this.tenants.assertOutletAccess(context, query.outletId);

    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const outletFilters: Prisma.MemberWhereInput[] = [];
      if (query.outletId !== undefined) outletFilters.push({ outletId: query.outletId });
      if (context.allowedOutletIds !== 'ALL') {
        outletFilters.push({ outletId: { in: context.allowedOutletIds } });
      }

      const where: Prisma.MemberWhereInput = {
        organizationId: context.organizationId,
        deletedAt: null,
        ...(outletFilters.length > 0 ? { AND: outletFilters } : {}),
        ...(query.status !== undefined
          ? { status: query.status as PrismaMemberStatus }
          : {}),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' } },
                { memberCode: { contains: query.search, mode: 'insensitive' } },
                { phone: { contains: query.search } },
                { email: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        tx.member.findMany({
          where,
          skip: (page - 1) * limit,
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
        tx.member.count({ where }),
      ]);
      return { items, total };
    });

    return {
      data: result.items.map((item) => this.mapMember(item)),
      meta: { page, limit, total: result.total, totalPages: Math.ceil(result.total / limit) },
    };
  }

  async create(context: TenantContext, dto: CreateMemberDto): Promise<unknown> {
    const outletId = this.resolveNewMemberOutlet(context, dto.outletId);
    const member = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.member.findFirst({
        where: {
          organizationId: context.organizationId,
          memberCode: dto.memberCode,
        },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'MEMBER_CODE_EXISTS',
          message: 'Member code is already used in this organization',
        });
      }
      return tx.member.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberCode: dto.memberCode,
          name: dto.name,
          phone: dto.phone,
          ...(outletId !== undefined ? { outletId } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.dob !== undefined ? { dob: new Date(dto.dob) } : {}),
        },
      });
    });
    await this.writeAudit(context, 'member.created', member.id);
    return this.mapMember(member);
  }

  async get(context: TenantContext, id: string): Promise<unknown> {
    const member = await this.findMember(context, id);
    return this.mapMember(member);
  }

  async update(context: TenantContext, id: string, dto: UpdateMemberDto): Promise<unknown> {
    const existing = await this.findMember(context, id);
    const outletId = dto.outletId ?? existing.outletId ?? undefined;
    if (dto.outletId !== undefined) this.tenants.assertOutletAccess(context, dto.outletId);
    this.assertScopedOutlet(context, existing);

    const member = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.memberCode !== undefined && dto.memberCode !== existing.memberCode) {
        const conflict = await tx.member.findFirst({
          where: {
            organizationId: context.organizationId,
            memberCode: dto.memberCode,
            id: { not: id },
          },
          select: { id: true },
        });
        if (conflict) {
          throw new ConflictException({
            code: 'MEMBER_CODE_EXISTS',
            message: 'Member code is already used in this organization',
          });
        }
      }
      return tx.member.update({
        where: { id },
        data: {
          ...(dto.memberCode !== undefined ? { memberCode: dto.memberCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.dob !== undefined ? { dob: new Date(dto.dob) } : {}),
          ...(dto.outletId !== undefined ? { outletId } : {}),
          ...(dto.status !== undefined
            ? { status: dto.status as PrismaMemberStatus }
            : {}),
        },
      });
    });
    await this.writeAudit(context, 'member.updated', id);
    return this.mapMember(member);
  }

  async delete(context: TenantContext, id: string): Promise<{ success: true }> {
    const existing = await this.findMember(context, id);
    this.assertScopedOutlet(context, existing);
    await withTenantTransaction(this.prisma, context, async (tx) => {
      await tx.member.update({
        where: { id },
        data: { deletedAt: new Date(), status: PrismaMemberStatus.INACTIVE },
      });
    });
    await this.writeAudit(context, 'member.deleted', id);
    return { success: true };
  }

  async history(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findMember(context, id);
    return withTenantTransaction(this.prisma, context, (tx) =>
      tx.auditLog.findMany({
        where: {
          organizationId: context.organizationId,
          targetType: 'member',
          targetId: id,
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          actorId: true,
          reason: true,
          createdAt: true,
        },
      }),
    );
  }

  async getProfile(context: TenantContext, id: string): Promise<unknown> {
    await this.findMember(context, id);
    const profile = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberProfile.findUnique({
        where: { organizationId_memberId: { organizationId: context.organizationId, memberId: id } },
      }),
    );
    if (!profile) {
      throw new NotFoundException({
        code: 'MEMBER_PROFILE_NOT_FOUND',
        message: 'Member profile not found',
      });
    }
    return profile;
  }

  async upsertProfile(
    context: TenantContext,
    id: string,
    dto: UpsertMemberProfileDto,
  ): Promise<unknown> {
    await this.findMember(context, id);
    const profile = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberProfile.upsert({
        where: {
          organizationId_memberId: { organizationId: context.organizationId, memberId: id },
        },
        create: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: id,
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.emergencyContactName !== undefined
            ? { emergencyContactName: dto.emergencyContactName }
            : {}),
          ...(dto.emergencyContactPhone !== undefined
            ? { emergencyContactPhone: dto.emergencyContactPhone }
            : {}),
          ...(dto.medicalNotes !== undefined ? { medicalNotes: dto.medicalNotes } : {}),
          ...(dto.goals !== undefined ? { goals: dto.goals } : {}),
        },
        update: {
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.emergencyContactName !== undefined
            ? { emergencyContactName: dto.emergencyContactName }
            : {}),
          ...(dto.emergencyContactPhone !== undefined
            ? { emergencyContactPhone: dto.emergencyContactPhone }
            : {}),
          ...(dto.medicalNotes !== undefined ? { medicalNotes: dto.medicalNotes } : {}),
          ...(dto.goals !== undefined ? { goals: dto.goals } : {}),
        },
      }),
    );
    await this.writeAudit(context, 'member.profile_updated', id);
    return profile;
  }

  async listNotes(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findMember(context, id);
    return withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberNote.findMany({
        where: { organizationId: context.organizationId, memberId: id },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      }),
    );
  }

  async createNote(
    context: TenantContext,
    id: string,
    dto: CreateMemberNoteDto,
  ): Promise<unknown> {
    await this.findMember(context, id);
    const note = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberNote.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: id,
          userId: context.userId,
          note: dto.note,
          isPinned: dto.isPinned ?? false,
        },
      }),
    );
    await this.writeAudit(context, 'member.note_added', id);
    return note;
  }

  async listTags(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findMember(context, id);
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const assignments = await tx.memberTagAssignment.findMany({
        where: { organizationId: context.organizationId, memberId: id },
        include: { tag: { select: { id: true, name: true } } },
      });
      return assignments.map((assignment) => assignment.tag);
    });
  }

  async createTag(context: TenantContext, dto: CreateMemberTagDto): Promise<unknown> {
    const tag = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.memberTag.findFirst({
        where: { organizationId: context.organizationId, name: dto.name },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException({
          code: 'MEMBER_TAG_EXISTS',
          message: 'Tag already exists in this organization',
        });
      }
      return tx.memberTag.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          name: dto.name,
        },
      });
    });
    await this.writeAudit(context, 'member_tag.created', tag.id, 'member_tag');
    return tag;
  }

  async assignTag(
    context: TenantContext,
    id: string,
    dto: AssignMemberTagDto,
  ): Promise<{ success: true }> {
    await this.findMember(context, id);
    await withTenantTransaction(this.prisma, context, async (tx) => {
      const tag = await tx.memberTag.findFirst({
        where: { id: dto.tagId, organizationId: context.organizationId },
        select: { id: true },
      });
      if (!tag) throw new NotFoundException({ code: 'MEMBER_TAG_NOT_FOUND', message: 'Tag not found' });
      await tx.memberTagAssignment.upsert({
        where: {
          organizationId_memberId_tagId: {
            organizationId: context.organizationId,
            memberId: id,
            tagId: dto.tagId,
          },
        },
        create: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: id,
          tagId: dto.tagId,
        },
        update: {},
      });
    });
    await this.writeAudit(context, 'member.tag_assigned', id);
    return { success: true };
  }

  async createDocument(
    context: TenantContext,
    id: string,
    dto: CreateMemberDocumentDto,
  ): Promise<unknown> {
    await this.findMember(context, id);
    const document = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberDocument.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: id,
          fileKey: dto.fileKey,
          documentType: dto.documentType,
        },
      }),
    );
    await this.writeAudit(context, 'member.document_added', id);
    return document;
  }

  async listDocuments(context: TenantContext, id: string): Promise<unknown[]> {
    await this.findMember(context, id);
    return withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberDocument.findMany({
        where: { organizationId: context.organizationId, memberId: id },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  async getHealthQuestionnaire(context: TenantContext, id: string): Promise<unknown> {
    await this.findMember(context, id);
    const submission = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberHealthQuestionnaire.findFirst({
        where: { organizationId: context.organizationId, memberId: id },
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          memberId: true,
          version: true,
          answers: true,
          riskFlag: true,
          consentedAt: true,
          submittedAt: true,
          reviewedAt: true,
          reviewedBy: true,
        },
      }),
    );
    return {
      version: HEALTH_QUESTIONNAIRE_VERSION,
      fields: HEALTH_QUESTIONNAIRE_FIELDS,
      submission: submission
        ? {
            ...submission,
            consentedAt: submission.consentedAt.toISOString(),
            submittedAt: submission.submittedAt.toISOString(),
            reviewedAt: submission.reviewedAt?.toISOString() ?? null,
          }
        : null,
    };
  }

  private resolveNewMemberOutlet(context: TenantContext, requested?: string): string | undefined {
    if (requested !== undefined) {
      this.tenants.assertOutletAccess(context, requested);
      return requested;
    }
    if (context.allowedOutletIds === 'ALL') return undefined;
    if (context.outletId) return context.outletId;
    throw new BadRequestException({
      code: 'OUTLET_REQUIRED',
      message: 'Select an outlet before creating a member',
    });
  }

  private assertScopedOutlet(
    context: TenantContext,
    member: { outletId: string | null },
  ): void {
    if (context.allowedOutletIds === 'ALL') return;
    if (!member.outletId || !context.allowedOutletIds.includes(member.outletId)) throw notFound();
  }

  private async findMember(context: TenantContext, id: string) {
    const member = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.member.findFirst({
        where: { id, organizationId: context.organizationId, deletedAt: null },
      }),
    );
    if (!member) throw notFound();
    this.assertScopedOutlet(context, member);
    return member;
  }

  private mapMember(member: {
    id: string;
    organizationId: string;
    outletId: string | null;
    memberCode: string;
    name: string;
    phone: string;
    email: string | null;
    gender: string | null;
    dob: Date | null;
    status: string;
    joinedAt: Date;
    createdAt: Date;
  }): Record<string, unknown> {
    return {
      id: member.id,
      organizationId: member.organizationId,
      outletId: member.outletId,
      memberCode: member.memberCode,
      name: member.name,
      phone: member.phone,
      email: member.email,
      gender: member.gender,
      dob: member.dob?.toISOString().slice(0, 10) ?? null,
      status: member.status,
      joinedAt: member.joinedAt.toISOString().slice(0, 10),
      createdAt: member.createdAt.toISOString(),
    };
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetId: string,
    targetType = 'member',
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      ...(context.requestId !== 'unknown' ? { requestId: context.requestId } : {}),
    });
  }
}
