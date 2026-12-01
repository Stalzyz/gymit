import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import type {
  MemberAuthIdentity,
} from '../../platform/access-control/request.types';
import type {
  MemberDeviceView,
  MemberNotificationView,
  MemberReferralView,
  MemberSupportView,
  TenantContext,
} from '@gym-saas/types';
import { AppConfigService } from '../../platform/config/config.service';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import { withTenantTransaction } from '../../platform/database/tenant-transaction';
import { tokenHash } from '../../platform/auth/auth.tokens';
import { QrService } from '../attendance/qr.service';
import { AttendanceService } from '../attendance/attendance.service';
import { MembershipsService } from '../memberships/memberships.service';
import { PaymentsService } from '../payments/payments.service';
import { InvoicesService } from '../payments/invoices.service';
import { FitnessService } from '../fitness/fitness.service';
import type {
  CreateMemberReferralDto,
  CreateMemberSupportDto,
  MemberPageQueryDto,
  MemberRenewalDto,
  RegisterMemberDeviceDto,
  UpdateMemberProfileDto,
  SubmitHealthQuestionnaireDto,
  SubmitClassFeedbackDto,
} from './member-portal.dto';
import {
  HEALTH_QUESTIONNAIRE_FIELDS,
  HEALTH_QUESTIONNAIRE_VERSION,
  validateHealthQuestionnaireAnswers,
} from './health-questionnaire';

const notFound = (): NotFoundException =>
  new NotFoundException({ code: 'MEMBER_RESOURCE_NOT_FOUND', message: 'Resource not found' });

@Injectable()
export class MemberPortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly qrService: QrService,
    private readonly attendanceService: AttendanceService,
    private readonly memberships: MembershipsService,
    private readonly paymentsService: PaymentsService,
    private readonly invoicesService: InvoicesService,
    private readonly fitness: FitnessService,
  ) {}

  /**
   * Builds the tenant context for a member. There is no OrganizationUser role
   * grant here: it exists only to set RLS GUCs for member-owned reads.
   */
  private async context(identity: MemberAuthIdentity): Promise<TenantContext> {
    const organization = await withTenantTransaction(
      this.prisma,
      { organizationId: identity.organizationId, userId: identity.userId },
      (tx) =>
        tx.organization.findFirst({
          where: { id: identity.organizationId },
          select: {
            id: true,
            slug: true,
            status: true,
            timezone: true,
            currency: true,
          },
        }),
    );
    if (!organization) throw notFound();
    return {
      requestId: 'member-portal',
      userId: identity.userId,
      organizationId: identity.organizationId,
      organizationSlug: organization.slug,
      ...(identity.outletId !== undefined ? { outletId: identity.outletId } : {}),
      allowedOutletIds: identity.outletId ? [identity.outletId] : 'ALL',
      roleKeys: ['MEMBER'],
      permissions: new Set(),
      subscription: { status: organization.status, entitlements: [] },
      isPlatformAdmin: false,
      timezone: organization.timezone,
      currency: organization.currency,
    };
  }

  private async ownMember(identity: MemberAuthIdentity) {
    const context = await this.context(identity);
    const member = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.member.findFirst({
        where: {
          id: identity.memberId,
          organizationId: identity.organizationId,
          userId: identity.userId,
          deletedAt: null,
          status: 'ACTIVE',
        },
        include: { profile: true },
      }),
    );
    if (!member) throw notFound();
    return { context, member };
  }

  async profile(identity: MemberAuthIdentity): Promise<unknown> {
    const { context, member } = await this.ownMember(identity);
    const organization = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.organization.findFirst({
        where: { id: context.organizationId },
        select: { name: true, slug: true, currency: true },
      }),
    );
    if (!organization) throw notFound();
    return mapProfile(member, organization);
  }

  async updateProfile(
    identity: MemberAuthIdentity,
    dto: UpdateMemberProfileDto,
  ): Promise<unknown> {
    const { context, member } = await this.ownMember(identity);
    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      await tx.member.update({
        where: { id: member.id },
        data: {
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.gender !== undefined ? { gender: dto.gender } : {}),
          ...(dto.dob !== undefined ? { dob: dto.dob ? new Date(dto.dob) : null } : {}),
        },
      });
      const hasProfileFields = [
        dto.address,
        dto.emergencyContactName,
        dto.emergencyContactPhone,
        dto.medicalNotes,
        dto.goals,
      ].some((value) => value !== undefined);
      if (hasProfileFields) {
        await tx.memberProfile.upsert({
          where: { organizationId_memberId: {
            organizationId: context.organizationId,
            memberId: member.id,
          } },
          create: {
            id: randomUUID(),
            organizationId: context.organizationId,
            memberId: member.id,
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
        });
      }
      return tx.member.findFirst({
        where: { id: member.id, organizationId: context.organizationId },
        include: { profile: true },
      });
    });
    if (!updated) throw notFound();
    const organization = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.organization.findFirst({
        where: { id: context.organizationId },
        select: { name: true, slug: true, currency: true },
      }),
    );
    if (!organization) throw notFound();
    return mapProfile(updated, organization);
  }

  async healthQuestionnaire(identity: MemberAuthIdentity): Promise<unknown> {
    const { context, member } = await this.ownMember(identity);
    const submission = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberHealthQuestionnaire.findFirst({
        where: { organizationId: context.organizationId, memberId: member.id },
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          version: true,
          answers: true,
          riskFlag: true,
          consentedAt: true,
          submittedAt: true,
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
          }
        : null,
    };
  }

  async submitHealthQuestionnaire(
    identity: MemberAuthIdentity,
    dto: SubmitHealthQuestionnaireDto,
  ): Promise<unknown> {
    const { context, member } = await this.ownMember(identity);
    const validated = validateHealthQuestionnaireAnswers(dto.answers);
    const submission = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberHealthQuestionnaire.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: member.id,
          version: HEALTH_QUESTIONNAIRE_VERSION,
          answers: validated.answers as Prisma.InputJsonObject,
          riskFlag: validated.riskFlag,
          consentedAt: new Date(),
        },
        select: {
          id: true,
          version: true,
          answers: true,
          riskFlag: true,
          consentedAt: true,
          submittedAt: true,
        },
      }),
    );
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: identity.userId,
      action: 'member.health_questionnaire_submitted',
      targetType: 'member_health_questionnaire',
      targetId: submission.id,
      requestId: context.requestId,
    });
    return {
      ...submission,
      consentedAt: submission.consentedAt.toISOString(),
      submittedAt: submission.submittedAt.toISOString(),
    };
  }

  async card(identity: MemberAuthIdentity): Promise<unknown> {
    const [member, membership] = await Promise.all([
      this.profile(identity),
      this.membership(identity),
    ]);
    return { member, membership };
  }

  async qr(identity: MemberAuthIdentity): Promise<{ token: string; expiresAt: string }> {
    await this.ownMember(identity);
    return this.qrService.issue(
      identity.organizationId,
      identity.memberId,
      this.config.values.MEMBER_QR_TTL_SECONDS,
    );
  }

  async membership(identity: MemberAuthIdentity): Promise<unknown> {
    const context = await this.context(identity);
    const items = (await this.memberships.listForMember(context, identity.memberId)) as unknown[];
    return items[0] ?? null;
  }

  async attendance(
    identity: MemberAuthIdentity,
    query: MemberPageQueryDto,
  ): Promise<unknown> {
    const context = await this.context(identity);
    return this.attendanceService.history(context, {
      memberId: identity.memberId,
      ...(query.page !== undefined ? { page: query.page } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
    });
  }

  async payments(identity: MemberAuthIdentity, query: MemberPageQueryDto): Promise<unknown> {
    const context = await this.context(identity);
    return this.paymentsService.list(context, {
      memberId: identity.memberId,
      ...(query.page !== undefined ? { page: query.page } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
    });
  }

  async invoices(identity: MemberAuthIdentity, query: MemberPageQueryDto): Promise<unknown> {
    const context = await this.context(identity);
    return this.invoicesService.list(context, {
      memberId: identity.memberId,
      ...(query.page !== undefined ? { page: query.page } : {}),
      ...(query.limit !== undefined ? { limit: query.limit } : {}),
    });
  }

  async renewalCheckout(
    identity: MemberAuthIdentity,
    dto: MemberRenewalDto,
  ): Promise<unknown> {
    const { context, member } = await this.ownMember(identity);
    const selectedVersionId = dto.planVersionId;
    const version = await withTenantTransaction(this.prisma, context, async (tx) => {
      const current = await tx.memberMembership.findFirst({
        where: { organizationId: context.organizationId, memberId: member.id },
        include: { planVersion: { include: { plan: true } } },
        orderBy: { startDate: 'desc' },
      });
      const targetId = selectedVersionId ?? current?.planVersionId;
      if (!targetId) throw notFound();
      if (selectedVersionId && selectedVersionId !== current?.planVersionId) {
        const alternate = await tx.membershipPlanVersion.findFirst({
          where: { id: selectedVersionId, organizationId: context.organizationId },
          include: { plan: true },
        });
        if (!alternate) throw notFound();
        return alternate;
      }
      if (!current?.planVersion) throw notFound();
      return current.planVersion;
    });

    const amount = version.price.toDecimalPlaces(2).toFixed(2);
    const created = (await this.invoicesService.create(context, {
      memberId: member.id,
      customerName: member.name,
      issue: true,
      items: [
        {
          itemType: 'MEMBERSHIP',
          itemId: version.id,
          description: `Membership renewal — ${version.plan.name}`,
          quantity: '1',
          unitPrice: amount,
          taxRate: '0',
        },
      ],
    })) as { id: string };

    const configured = !!(this.config.values.RAZORPAY_KEY_ID && this.config.values.RAZORPAY_KEY_SECRET);
    if (configured) {
      const checkout = (await this.paymentsService.checkout(context, {
        invoiceId: created.id,
      })) as Record<string, unknown>;
      await this.audit.write({
        organizationId: context.organizationId,
        actorType: 'USER',
        actorId: identity.userId,
        action: 'member.renewal_checkout',
        targetType: 'member',
        targetId: identity.memberId,
        reason: 'Razorpay renewal checkout created from member portal',
      });
      return {
        invoiceId: created.id,
        orderId: String(checkout.orderId),
        keyId: String(checkout.keyId ?? ''),
        amount: String(checkout.amount),
        currency: String(checkout.currency),
        receipt: String(checkout.receipt),
        mode: 'live',
      };
    }

    if (this.config.isProduction) {
      throw new ServiceUnavailableException({
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
        message: 'Razorpay credentials are required for renewal checkout in production',
      });
    }

    // Local-only mock order: the signed Razorpay webhook can still capture it,
    // which lets the Phase 7 smoke exercise the same allocation path as live.
    const orderId = `mock_order_${randomUUID()}`;
    const receipt = `pay_${orderId}`;
    await withTenantTransaction(this.prisma, context, async (tx) => {
      await tx.payment.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: member.id,
          invoiceId: created.id,
          reference: orderId,
          amount: version.price,
          method: 'GATEWAY',
          status: 'PENDING',
          gateway: 'razorpay',
          gatewayOrderId: orderId,
          isReconciled: false,
          createdBy: identity.userId,
        },
      });
    });
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: identity.userId,
      action: 'member.renewal_checkout.mock',
      targetType: 'member',
      targetId: identity.memberId,
      reason: 'Mock renewal checkout created for local development',
    });
    return {
      invoiceId: created.id,
      orderId,
      keyId: 'mock',
      amount,
      currency: context.currency,
      receipt,
      mode: 'mock',
    };
  }

  async workouts(identity: MemberAuthIdentity): Promise<unknown> {
    const context = await this.context(identity);
    const plans = await this.fitness.listMemberPlans(context, identity.memberId);
    return plans.workout;
  }

  async diet(identity: MemberAuthIdentity): Promise<unknown> {
    const context = await this.context(identity);
    const plans = await this.fitness.listMemberPlans(context, identity.memberId);
    return plans.diet;
  }

  async progress(identity: MemberAuthIdentity): Promise<unknown> {
    const context = await this.context(identity);
    return this.fitness.listMeasurements(context, identity.memberId);
  }

  async classes(identity: MemberAuthIdentity): Promise<unknown> {
    const context = await this.context(identity);
    return this.fitness.listClasses(context, {});
  }

  async bookClass(
    identity: MemberAuthIdentity,
    scheduleId: string,
    idempotencyKey: string,
  ): Promise<unknown> {
    const context = await this.context(identity);
    return this.fitness.bookClass(context, scheduleId, { memberId: identity.memberId }, idempotencyKey);
  }

  async submitClassFeedback(
    identity: MemberAuthIdentity,
    scheduleId: string,
    dto: SubmitClassFeedbackDto,
  ): Promise<unknown> {
    const context = await this.context(identity);
    const feedback = await withTenantTransaction(this.prisma, context, async (tx) => {
      const booking = await tx.classBooking.findFirst({
        where: {
          organizationId: context.organizationId,
          scheduleId,
          memberId: identity.memberId,
          status: { in: ['BOOKED', 'ATTENDED'] },
        },
        include: { schedule: true, feedback: true },
      });
      if (!booking || booking.schedule.endAt > new Date()) throw notFound();
      if (booking.feedback) {
        throw new ConflictException({
          code: 'CLASS_FEEDBACK_ALREADY_SUBMITTED',
          message: 'Feedback was already submitted for this class',
        });
      }
      return tx.classFeedback.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          scheduleId,
          bookingId: booking.id,
          memberId: identity.memberId,
          rating: dto.rating,
          comment: dto.comment?.trim() || null,
        },
      });
    });
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: identity.userId,
      action: 'class.feedback_submitted',
      targetType: 'class_feedback',
      targetId: feedback.id,
      requestId: context.requestId,
    });
    return {
      ...feedback,
      createdAt: feedback.createdAt.toISOString(),
      updatedAt: feedback.updatedAt.toISOString(),
    };
  }

  async notifications(
    identity: MemberAuthIdentity,
    query: MemberPageQueryDto,
  ): Promise<unknown> {
    const context = await this.context(identity);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.notificationMessage.findMany({
        where: {
          organizationId: context.organizationId,
          memberId: identity.memberId,
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    );
    const total = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.notificationMessage.count({
        where: { organizationId: context.organizationId, memberId: identity.memberId },
      }),
    );
    return {
      data: rows.map(
        (row): MemberNotificationView => ({
          id: row.id,
          channel: row.channel,
          purpose: row.purpose,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async devices(identity: MemberAuthIdentity): Promise<MemberDeviceView[]> {
    const context = await this.context(identity);
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberDevice.findMany({
        where: {
          organizationId: context.organizationId,
          memberId: identity.memberId,
          status: 'ACTIVE',
        },
        orderBy: { lastSeenAt: 'desc' },
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      status: row.status as MemberDeviceView['status'],
      lastSeenAt: row.lastSeenAt.toISOString(),
    }));
  }

  async registerDevice(
    identity: MemberAuthIdentity,
    dto: RegisterMemberDeviceDto,
  ): Promise<MemberDeviceView> {
    const context = await this.context(identity);
    const hash = tokenHash(dto.token);
    const row = await withTenantTransaction(this.prisma, context, async (tx) => {
      const existing = await tx.memberDevice.findFirst({
        where: {
          organizationId: context.organizationId,
          memberId: identity.memberId,
          tokenHash: hash,
        },
      });
      if (existing) {
        return tx.memberDevice.update({
          where: { id: existing.id },
          data: { status: 'ACTIVE', platform: dto.platform, lastSeenAt: new Date() },
        });
      }
      return tx.memberDevice.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: identity.memberId,
          platform: dto.platform,
          tokenHash: hash,
          status: 'ACTIVE',
        },
      });
    });
    return {
      id: row.id,
      platform: row.platform,
      status: row.status as MemberDeviceView['status'],
      lastSeenAt: row.lastSeenAt.toISOString(),
    };
  }

  async revokeDevice(identity: MemberAuthIdentity, id: string): Promise<{ revoked: true }> {
    const context = await this.context(identity);
    const updated = await withTenantTransaction(this.prisma, context, async (tx) => {
      const device = await tx.memberDevice.findFirst({
        where: {
          id,
          organizationId: context.organizationId,
          memberId: identity.memberId,
        },
        select: { id: true },
      });
      if (!device) return null;
      await tx.memberDevice.update({ where: { id: device.id }, data: { status: 'REVOKED' } });
      return device;
    });
    if (!updated) throw notFound();
    return { revoked: true };
  }

  async support(identity: MemberAuthIdentity, query: MemberPageQueryDto): Promise<unknown> {
    const context = await this.context(identity);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [rows, total] = await withTenantTransaction(this.prisma, context, async (tx) => {
      const where = {
        organizationId: context.organizationId,
        memberId: identity.memberId,
      };
      return Promise.all([
        tx.memberSupportRequest.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.memberSupportRequest.count({ where }),
      ]);
    });
    return {
      data: rows.map(
        (row): MemberSupportView => ({
          id: row.id,
          subject: row.subject,
          message: row.message,
          status: row.status as MemberSupportView['status'],
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        }),
      ),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async createSupport(
    identity: MemberAuthIdentity,
    dto: CreateMemberSupportDto,
  ): Promise<MemberSupportView> {
    const context = await this.context(identity);
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.memberSupportRequest.create({
        data: {
          id: randomUUID(),
          organizationId: context.organizationId,
          memberId: identity.memberId,
          subject: dto.subject,
          message: dto.message,
        },
      }),
    );
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: identity.userId,
      action: 'member.support.created',
      targetType: 'member_support_request',
      targetId: row.id,
    });
    return {
      id: row.id,
      subject: row.subject,
      message: row.message,
      status: row.status as MemberSupportView['status'],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async referrals(identity: MemberAuthIdentity, query: MemberPageQueryDto): Promise<unknown> {
    const context = await this.context(identity);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = {
      organizationId: context.organizationId,
      memberId: identity.memberId,
    };
    const [rows, total] = await withTenantTransaction(this.prisma, context, async (tx) =>
      Promise.all([
        tx.memberReferral.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * limit,
          take: limit,
        }),
        tx.memberReferral.count({ where }),
      ]),
    );
    return {
      data: rows.map(
        (row): MemberReferralView => ({
          id: row.id,
          code: row.code,
          invitedEmail: row.invitedEmail,
          status: row.status as MemberReferralView['status'],
          convertedMemberId: row.convertedMemberId,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async createReferral(
    identity: MemberAuthIdentity,
    dto: CreateMemberReferralDto,
  ): Promise<MemberReferralView> {
    const context = await this.context(identity);
    const code = randomUUID().replace(/-/g, '').slice(0, 16);
    const row = await withTenantTransaction(this.prisma, context, async (tx) => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const candidate = attempt === 0 ? code : randomUUID().replace(/-/g, '').slice(0, 16);
        const conflict = await tx.memberReferral.findFirst({
          where: { organizationId: context.organizationId, code: candidate },
          select: { id: true },
        });
        if (!conflict) {
          return tx.memberReferral.create({
            data: {
              id: randomUUID(),
              organizationId: context.organizationId,
              memberId: identity.memberId,
              code: candidate,
              ...(dto.invitedEmail !== undefined ? { invitedEmail: dto.invitedEmail } : {}),
            },
          });
        }
      }
      throw new ConflictException({
        code: 'REFERRAL_CODE_COLLISION',
        message: 'Could not allocate a referral code; try again',
      });
    });
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: identity.userId,
      action: 'member.referral.created',
      targetType: 'member_referral',
      targetId: row.id,
    });
    return {
      id: row.id,
      code: row.code,
      invitedEmail: row.invitedEmail,
      status: row.status as MemberReferralView['status'],
      convertedMemberId: row.convertedMemberId,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

type MemberWithProfile = {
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
  profile: {
    address: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    medicalNotes: string | null;
    goals: string | null;
  } | null;
};

const mapProfile = (
  member: MemberWithProfile,
  organization: { name: string; slug: string; currency: string },
) => ({
  id: member.id,
  memberCode: member.memberCode,
  name: member.name,
  phone: member.phone,
  email: member.email,
  gender: member.gender,
  dob: member.dob?.toISOString().slice(0, 10) ?? null,
  status: member.status,
  joinedAt: member.joinedAt.toISOString().slice(0, 10),
  outletId: member.outletId,
  organization: {
    id: member.organizationId,
    name: organization.name,
    slug: organization.slug,
    currency: organization.currency,
  },
  profile: member.profile
    ? {
        address: member.profile.address,
        emergencyContactName: member.profile.emergencyContactName,
        emergencyContactPhone: member.profile.emergencyContactPhone,
        medicalNotes: member.profile.medicalNotes,
        goals: member.profile.goals,
      }
    : null,
});
