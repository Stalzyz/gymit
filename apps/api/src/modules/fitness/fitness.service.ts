import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ClassBookingView,
  ExerciseView,
  FitnessClassView,
  MemberMeasurementView,
  PlanAssignmentView,
  TenantContext,
  TrainerAssignmentView,
  TrainerAvailabilityView,
  TrainerCandidateView,
  TrainerSessionView,
  TrainerView,
} from '@gym-saas/types';
import { AuditService } from '../../platform/audit/audit.service';
import { PrismaService } from '../../platform/database/prisma.service';
import {
  withTenantTransaction,
  type TenantPrismaClient,
} from '../../platform/database/tenant-transaction';
import { OutboxPublisherService } from '../../platform/events/outbox-publisher.service';
import { IdempotencyService } from '../../platform/idempotency/idempotency.service';
import { TenantContextService } from '../../platform/tenant/tenant-context.service';
import {
  addMinutes,
  isTrainerRole,
  mapAvailability,
  mapBooking,
  mapClass,
  mapDietPlan,
  mapExercise,
  mapMeasurement,
  mapPlanAssignment,
  mapSession,
  mapTrainer,
  mapTrainerAssignment,
  mapWorkoutPlan,
  parseDateOnly,
  type TrainerRow,
} from './fitness-mapping';
import type {
  AssignPlanDto,
  BookClassDto,
  CreateAvailabilityDto,
  CreateClassDto,
  CreateDietPlanDto,
  CreateExerciseDto,
  CreateMeasurementDto,
  CreateTrainerAssignmentDto,
  CreateTrainerDto,
  CreateTrainerSessionDto,
  CreateWorkoutPlanDto,
  DietMealsDto,
  ListClassesQueryDto,
  ListSessionsQueryDto,
  ListTrainersQueryDto,
  UpdateTrainerDto,
  WorkoutPlanItemsDto,
} from './fitness.dto';

const trainerInclude = {
  staffProfile: { include: { organizationUser: { include: { user: true } } } },
} as const;

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });
const conflict = (code: string, message: string): ConflictException =>
  new ConflictException({ code, message });

const uniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

@Injectable()
export class FitnessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tenants: TenantContextService,
    private readonly idempotency: IdempotencyService,
    private readonly outbox: OutboxPublisherService,
  ) {}

  // --- Trainers -------------------------------------------------------------

  async listTrainers(
    context: TenantContext,
    query: ListTrainersQueryDto,
  ): Promise<TrainerView[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.trainer.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.status ? { status: query.status as 'ACTIVE' | 'INACTIVE' } : {}),
          ...(query.outletId
            ? { staffProfile: { outletId: query.outletId } }
            : this.trainerOutletFilter(context)),
        },
        include: trainerInclude,
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map((row) => mapTrainer(row as TrainerRow));
  }

  /**
   * Staff picker data for trainer creation. Only active memberships in the
   * caller's tenant are returned, and no credentials or role permissions leak.
   */
  async listTrainerCandidates(context: TenantContext): Promise<TrainerCandidateView[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.organizationUser.findMany({
        where: { organizationId: context.organizationId, status: 'ACTIVE' },
        select: {
          id: true,
          userId: true,
          user: { select: { name: true, email: true } },
          roleAssignments: { select: { role: { select: { name: true } } } },
          staffProfiles: {
            where: { organizationId: context.organizationId },
            select: { outletId: true, trainer: { select: { id: true } } },
          },
        },
      }),
    );

    return rows
      .map((row) => ({
        organizationUserId: row.id,
        userId: row.userId,
        name: row.user.name,
        email: row.user.email,
        roleNames: row.roleAssignments.map((assignment) => assignment.role.name),
        trainerOutletIds: row.staffProfiles.flatMap((profile) =>
          profile.trainer ? [profile.outletId] : [],
        ),
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  async createTrainer(context: TenantContext, dto: CreateTrainerDto): Promise<TrainerView> {
    this.tenants.assertOutletAccess(context, dto.outletId);
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const orgUser = await tx.organizationUser.findFirst({
          where: { id: dto.organizationUserId, organizationId: context.organizationId },
        });
        if (!orgUser) throw notFound('ORGANIZATION_USER_NOT_FOUND', 'Organization user not found');

        const staffProfile = await tx.staffProfile.create({
          data: {
            organizationId: context.organizationId,
            organizationUserId: dto.organizationUserId,
            outletId: dto.outletId,
            staffType: 'TRAINER',
          },
        });
        const trainer = await tx.trainer.create({
          data: {
            organizationId: context.organizationId,
            staffProfileId: staffProfile.id,
            specialization: dto.specialization ?? null,
            bio: dto.bio ?? null,
            certifications: (dto.certifications ?? []) as Prisma.InputJsonValue,
          },
          include: trainerInclude,
        });
        return mapTrainer(trainer as TrainerRow);
      });
      await this.writeAudit(context, 'fitness.trainer.create', 'trainer', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('TRAINER_ALREADY_EXISTS', 'This user is already a trainer at this outlet');
      }
      throw error;
    }
  }

  async getTrainer(context: TenantContext, id: string): Promise<TrainerView> {
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      this.findTrainer(tx, context, id),
    );
    return mapTrainer(row);
  }

  async updateTrainer(context: TenantContext, id: string, dto: UpdateTrainerDto): Promise<TrainerView> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findTrainer(tx, context, id);
      const updated = await tx.trainer.update({
        where: { id_organizationId: { id, organizationId: context.organizationId } },
        data: {
          ...(dto.status ? { status: dto.status as 'ACTIVE' | 'INACTIVE' } : {}),
          ...(dto.specialization !== undefined ? { specialization: dto.specialization } : {}),
          ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
          ...(dto.certifications !== undefined
            ? { certifications: dto.certifications as Prisma.InputJsonValue }
            : {}),
        },
        include: trainerInclude,
      });
      return mapTrainer(updated as TrainerRow);
    });
    await this.writeAudit(context, 'fitness.trainer.update', 'trainer', id);
    return result;
  }

  async listAvailability(
    context: TenantContext,
    trainerId: string,
  ): Promise<TrainerAvailabilityView[]> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findTrainer(tx, context, trainerId);
      const rows = await tx.trainerAvailability.findMany({
        where: { organizationId: context.organizationId, trainerId },
        orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
      });
      return rows.map(mapAvailability);
    });
  }

  async createAvailability(
    context: TenantContext,
    trainerId: string,
    dto: CreateAvailabilityDto,
  ): Promise<TrainerAvailabilityView> {
    if (dto.endTime <= dto.startTime) {
      throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'endTime must follow startTime' });
    }
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const trainer = await this.findTrainer(tx, context, trainerId);
        this.tenants.assertOutletAccess(context, trainer.staffProfile.outletId);
        const row = await tx.trainerAvailability.create({
          data: {
            organizationId: context.organizationId,
            trainerId,
            dayOfWeek: dto.dayOfWeek,
            startTime: dto.startTime,
            endTime: dto.endTime,
          },
        });
        return mapAvailability(row);
      });
      await this.writeAudit(context, 'fitness.availability.create', 'trainer_availability', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('AVAILABILITY_SLOT_EXISTS', 'That availability slot already exists');
      }
      throw error;
    }
  }

  async deleteAvailability(context: TenantContext, id: string): Promise<{ deleted: true }> {
    await withTenantTransaction(this.prisma, context, async (tx) => {
      const row = await tx.trainerAvailability.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!row) throw notFound('AVAILABILITY_NOT_FOUND', 'Availability slot not found');
      const trainer = await this.findTrainer(tx, context, row.trainerId);
      this.tenants.assertOutletAccess(context, trainer.staffProfile.outletId);
      await tx.trainerAvailability.delete({
        where: { id_organizationId: { id, organizationId: context.organizationId } },
      });
    });
    await this.writeAudit(context, 'fitness.availability.delete', 'trainer_availability', id);
    return { deleted: true };
  }

  async listTrainerAssignments(
    context: TenantContext,
    trainerId: string,
  ): Promise<TrainerAssignmentView[]> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findTrainer(tx, context, trainerId);
      const rows = await tx.trainerAssignment.findMany({
        where: { organizationId: context.organizationId, trainerId, status: 'ACTIVE' },
        orderBy: { assignedAt: 'desc' },
      });
      return rows.map(mapTrainerAssignment);
    });
  }

  async createTrainerAssignment(
    context: TenantContext,
    trainerId: string,
    dto: CreateTrainerAssignmentDto,
  ): Promise<TrainerAssignmentView> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findTrainer(tx, context, trainerId);
      await this.ensureMember(tx, context, dto.memberId);
      const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
      if (endsAt && Number.isNaN(endsAt.getTime())) {
        throw new BadRequestException({ code: 'INVALID_DATE', message: 'endsAt is invalid' });
      }
      const row = await tx.trainerAssignment.upsert({
        where: {
          organizationId_trainerId_memberId: {
            organizationId: context.organizationId,
            trainerId,
            memberId: dto.memberId,
          },
        },
        create: {
          organizationId: context.organizationId,
          trainerId,
          memberId: dto.memberId,
          endsAt,
          status: 'ACTIVE',
        },
        update: { endsAt, status: 'ACTIVE' },
      });
      return mapTrainerAssignment(row);
    });
    await this.writeAudit(context, 'fitness.trainer_assignment.create', 'trainer_assignment', result.id);
    return result;
  }

  async deleteTrainerAssignment(context: TenantContext, id: string): Promise<{ deleted: true }> {
    await withTenantTransaction(this.prisma, context, async (tx) => {
      const row = await tx.trainerAssignment.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!row) throw notFound('TRAINER_ASSIGNMENT_NOT_FOUND', 'Trainer assignment not found');
      await tx.trainerAssignment.update({
        where: { id_organizationId: { id, organizationId: context.organizationId } },
        data: { status: 'CANCELLED' },
      });
    });
    await this.writeAudit(context, 'fitness.trainer_assignment.delete', 'trainer_assignment', id);
    return { deleted: true };
  }

  // --- Trainer sessions -----------------------------------------------------

  async listSessions(
    context: TenantContext,
    query: ListSessionsQueryDto,
  ): Promise<TrainerSessionView[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.trainerSession.findMany({
        where: {
          organizationId: context.organizationId,
          ...(query.trainerId ? { trainerId: query.trainerId } : {}),
          ...(query.memberId ? { memberId: query.memberId } : {}),
          ...(query.from || query.to
            ? {
                scheduledAt: {
                  ...(query.from ? { gte: new Date(query.from) } : {}),
                  ...(query.to ? { lte: new Date(query.to) } : {}),
                },
              }
            : {}),
          ...this.sessionOutletFilter(context),
        },
        orderBy: { scheduledAt: 'asc' },
      }),
    );
    return rows.map(mapSession);
  }

  async createSession(
    context: TenantContext,
    dto: CreateTrainerSessionDto,
    idempotencyKey: string,
  ): Promise<TrainerSessionView & { duplicate?: boolean }> {
    this.tenants.assertOutletAccess(context, dto.outletId);
    const start = new Date(dto.scheduledAt);
    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException({ code: 'INVALID_DATE', message: 'scheduledAt is invalid' });
    }
    const end = addMinutes(dto.scheduledAt, dto.durationMinutes);

    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const claim = await this.idempotency.claim(tx, context.organizationId, 'fitness.session.create', idempotencyKey);
        if (claim.duplicate && claim.responseJson) {
          return { ...(claim.responseJson as TrainerSessionView), duplicate: true };
        }

        // Serialize all session writes for this trainer, then check overlaps under the lock.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "trainers"
          WHERE "organizationId" = ${context.organizationId}::uuid AND "id" = ${dto.trainerId ?? ''}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw notFound('TRAINER_NOT_FOUND', 'Trainer not found');
        const trainerId = locked[0]!.id;
        const trainer = await this.findTrainer(tx, context, trainerId);
        this.tenants.assertOutletAccess(context, trainer.staffProfile.outletId);

        const conflicts = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "trainer_sessions"
          WHERE "organizationId" = ${context.organizationId}::uuid
            AND "trainerId" = ${trainerId}::uuid
            AND "status" = 'SCHEDULED'
            AND "scheduledAt" < ${end.toISOString()}::timestamptz
            AND "scheduledAt" + (CAST("durationMinutes" AS text) || ' minutes')::interval > ${start.toISOString()}::timestamptz
        `;
        if (conflicts.length > 0) {
          throw conflict('TRAINER_SESSION_CONFLICT', 'Trainer already has an overlapping session');
        }

        if (dto.memberId) await this.assertMemberAccess(tx, context, dto.memberId);
        const row = await tx.trainerSession.create({
          data: {
            organizationId: context.organizationId,
            trainerId,
            memberId: dto.memberId ?? null,
            outletId: dto.outletId,
            title: dto.title,
            scheduledAt: start,
            durationMinutes: dto.durationMinutes,
            status: 'SCHEDULED',
            createdBy: context.userId,
          },
        });
        const response = mapSession(row);
        await this.idempotency.complete(tx, context.organizationId, 'fitness.session.create', idempotencyKey, response);
        return response;
      });
      await this.writeAudit(context, 'fitness.session.create', 'trainer_session', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('SESSION_IDEMPOTENCY_CONFLICT', 'Session request was already processed');
      }
      throw error;
    }
  }

  async setSessionStatus(
    context: TenantContext,
    id: string,
    status: 'COMPLETED' | 'CANCELLED',
  ): Promise<TrainerSessionView> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const row = await tx.trainerSession.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!row) throw notFound('SESSION_NOT_FOUND', 'Trainer session not found');
      this.tenants.assertOutletAccess(context, row.outletId);
      if (row.memberId) await this.assertMemberAccess(tx, context, row.memberId);
      const updated = await tx.trainerSession.update({
        where: { id_organizationId: { id, organizationId: context.organizationId } },
        data: { status },
      });
      return mapSession(updated);
    });
    await this.writeAudit(context, `fitness.session.${status.toLowerCase()}`, 'trainer_session', id);
    return result;
  }

  // --- Exercise library and plans ------------------------------------------

  async listExercises(context: TenantContext): Promise<ExerciseView[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.exercise.findMany({
        where: { organizationId: context.organizationId, isActive: true },
        orderBy: { name: 'asc' },
      }),
    );
    return rows.map(mapExercise);
  }

  async createExercise(context: TenantContext, dto: CreateExerciseDto): Promise<ExerciseView> {
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const row = await tx.exercise.create({
          data: {
            organizationId: context.organizationId,
            name: dto.name,
            muscleGroup: dto.muscleGroup ?? null,
            equipment: dto.equipment ?? null,
            description: dto.description ?? null,
          },
        });
        return mapExercise(row);
      });
      await this.writeAudit(context, 'fitness.exercise.create', 'exercise', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) throw conflict('EXERCISE_EXISTS', 'Exercise already exists');
      throw error;
    }
  }

  async listWorkoutPlans(context: TenantContext) {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.workoutPlan.findMany({
        where: { organizationId: context.organizationId },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map(mapWorkoutPlan);
  }

  async getWorkoutPlan(context: TenantContext, id: string) {
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.workoutPlan.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { items: { orderBy: { dayIndex: 'asc' } } },
      }),
    );
    if (!row) throw notFound('WORKOUT_PLAN_NOT_FOUND', 'Workout plan not found');
    return mapWorkoutPlan(row);
  }

  async createWorkoutPlan(context: TenantContext, dto: CreateWorkoutPlanDto) {
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const row = await tx.workoutPlan.create({
          data: {
            organizationId: context.organizationId,
            name: dto.name,
            description: dto.description ?? null,
          },
        });
        return mapWorkoutPlan(row);
      });
      await this.writeAudit(context, 'fitness.workout_plan.create', 'workout_plan', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) throw conflict('WORKOUT_PLAN_EXISTS', 'Workout plan already exists');
      throw error;
    }
  }

  async replaceWorkoutItems(context: TenantContext, id: string, dto: WorkoutPlanItemsDto) {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const plan = await tx.workoutPlan.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!plan) throw notFound('WORKOUT_PLAN_NOT_FOUND', 'Workout plan not found');
      const exerciseIds = [...new Set(dto.items.map((item) => item.exerciseId))];
      const count = await tx.exercise.count({
        where: { organizationId: context.organizationId, id: { in: exerciseIds }, isActive: true },
      });
      if (count !== exerciseIds.length) {
        throw notFound('EXERCISE_NOT_FOUND', 'One or more exercises were not found');
      }
      await tx.workoutPlanItem.deleteMany({
        where: { organizationId: context.organizationId, planId: id },
      });
      await tx.workoutPlanItem.createMany({
        data: dto.items.map((item) => ({
          organizationId: context.organizationId,
          planId: id,
          exerciseId: item.exerciseId,
          dayIndex: item.dayIndex,
          sets: item.sets ?? null,
          reps: item.reps ?? null,
          restSeconds: item.restSeconds ?? null,
          notes: item.notes ?? null,
        })),
      });
      return this.getWorkoutPlanInside(tx, context, id);
    });
    await this.writeAudit(context, 'fitness.workout_plan.items', 'workout_plan', id);
    return result;
  }

  async assignWorkoutPlan(context: TenantContext, id: string, dto: AssignPlanDto): Promise<PlanAssignmentView> {
    return this.assignPlan(context, id, dto, 'WORKOUT');
  }

  async listDietPlans(context: TenantContext) {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.dietPlan.findMany({
        where: { organizationId: context.organizationId },
        include: { meals: true },
        orderBy: { createdAt: 'desc' },
      }),
    );
    return rows.map(mapDietPlan);
  }

  async getDietPlan(context: TenantContext, id: string) {
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.dietPlan.findFirst({
        where: { id, organizationId: context.organizationId },
        include: { meals: true },
      }),
    );
    if (!row) throw notFound('DIET_PLAN_NOT_FOUND', 'Diet plan not found');
    return mapDietPlan(row);
  }

  async createDietPlan(context: TenantContext, dto: CreateDietPlanDto) {
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const row = await tx.dietPlan.create({
          data: {
            organizationId: context.organizationId,
            name: dto.name,
            description: dto.description ?? null,
          },
        });
        return mapDietPlan(row);
      });
      await this.writeAudit(context, 'fitness.diet_plan.create', 'diet_plan', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) throw conflict('DIET_PLAN_EXISTS', 'Diet plan already exists');
      throw error;
    }
  }

  async replaceDietMeals(context: TenantContext, id: string, dto: DietMealsDto) {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const plan = await tx.dietPlan.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!plan) throw notFound('DIET_PLAN_NOT_FOUND', 'Diet plan not found');
      await tx.dietMeal.deleteMany({ where: { organizationId: context.organizationId, planId: id } });
      await tx.dietMeal.createMany({
        data: dto.meals.map((meal) => ({
          organizationId: context.organizationId,
          planId: id,
          mealType: meal.mealType as 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK',
          foodsJson: meal.foods as Prisma.InputJsonValue,
          notes: meal.notes ?? null,
        })),
      });
      const meals = await tx.dietMeal.findMany({ where: { organizationId: context.organizationId, planId: id } });
      return mapDietPlan({ ...plan, meals });
    });
    await this.writeAudit(context, 'fitness.diet_plan.meals', 'diet_plan', id);
    return result;
  }

  async assignDietPlan(context: TenantContext, id: string, dto: AssignPlanDto): Promise<PlanAssignmentView> {
    return this.assignPlan(context, id, dto, 'DIET');
  }

  // --- Member-scoped fitness data ------------------------------------------

  async getMember(context: TenantContext, memberId: string) {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      const member = await this.ensureMember(tx, context, memberId);
      await this.assertMemberAccess(tx, context, memberId);
      return { id: member.id, memberCode: member.memberCode, name: member.name, status: member.status };
    });
  }

  async listMeasurements(context: TenantContext, memberId: string): Promise<MemberMeasurementView[]> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.ensureMember(tx, context, memberId);
      await this.assertMemberAccess(tx, context, memberId);
      const rows = await tx.memberMeasurement.findMany({
        where: { organizationId: context.organizationId, memberId },
        orderBy: { measuredAt: 'desc' },
      });
      return rows.map(mapMeasurement);
    });
  }

  async createMeasurement(
    context: TenantContext,
    memberId: string,
    dto: CreateMeasurementDto,
  ): Promise<MemberMeasurementView> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.ensureMember(tx, context, memberId);
      await this.assertMemberAccess(tx, context, memberId);
      const row = await tx.memberMeasurement.create({
        data: {
          organizationId: context.organizationId,
          memberId,
          measuredAt: new Date(dto.measuredAt),
          weightKg: dto.weightKg ?? null,
          bodyFatPct: dto.bodyFatPct ?? null,
          bmi: dto.bmi ?? null,
          notes: dto.notes ?? null,
        },
      });
      return mapMeasurement(row);
    });
    await this.writeAudit(context, 'fitness.measurement.create', 'member_measurement', result.id);
    return result;
  }

  async listMemberPlans(context: TenantContext, memberId: string): Promise<{
    workout: PlanAssignmentView[];
    diet: PlanAssignmentView[];
  }> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.ensureMember(tx, context, memberId);
      await this.assertMemberAccess(tx, context, memberId);
      const [workout, diet] = await Promise.all([
        tx.memberWorkoutAssignment.findMany({
          where: { organizationId: context.organizationId, memberId },
          orderBy: { assignedAt: 'desc' },
        }),
        tx.memberDietAssignment.findMany({
          where: { organizationId: context.organizationId, memberId },
          orderBy: { assignedAt: 'desc' },
        }),
      ]);
      return {
        workout: workout.map((row) => mapPlanAssignment(row, 'WORKOUT')),
        diet: diet.map((row) => mapPlanAssignment(row, 'DIET')),
      };
    });
  }

  // --- Classes and bookings -------------------------------------------------

  async listClasses(context: TenantContext, query: ListClassesQueryDto): Promise<FitnessClassView[]> {
    const rows = await withTenantTransaction(this.prisma, context, (tx) =>
      tx.classSchedule.findMany({
        where: {
          organizationId: context.organizationId,
          status: 'ACTIVE',
          ...(query.from || query.to
            ? {
                startAt: {
                  ...(query.from ? { gte: new Date(query.from) } : {}),
                  ...(query.to ? { lte: new Date(query.to) } : {}),
                },
              }
            : {}),
          ...this.classOutletFilter(context),
        },
        orderBy: { startAt: 'asc' },
      }),
    );
    return withTenantTransaction(this.prisma, context, async (tx) =>
      Promise.all(
        rows.map(async (row) =>
          mapClass({ ...row, _count: await this.classCounts(tx, context.organizationId, row.id) }),
        ),
      ),
    );
  }

  async getClass(context: TenantContext, id: string): Promise<FitnessClassView> {
    const row = await withTenantTransaction(this.prisma, context, (tx) =>
      this.findClass(tx, context, id),
    );
    return mapClass({
      ...row,
      _count: await withTenantTransaction(this.prisma, context, (tx) =>
        this.classCounts(tx, context.organizationId, id),
      ),
    });
  }

  async createClass(context: TenantContext, dto: CreateClassDto): Promise<FitnessClassView> {
    this.tenants.assertOutletAccess(context, dto.outletId);
    if (new Date(dto.endAt) <= new Date(dto.startAt)) {
      throw new BadRequestException({ code: 'INVALID_TIME_RANGE', message: 'endAt must follow startAt' });
    }
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      if (dto.trainerId) await this.findTrainer(tx, context, dto.trainerId);
      const row = await tx.classSchedule.create({
        data: {
          organizationId: context.organizationId,
          outletId: dto.outletId,
          trainerId: dto.trainerId ?? null,
          title: dto.title,
          capacity: dto.capacity,
          startAt: new Date(dto.startAt),
          endAt: new Date(dto.endAt),
          recurrenceRule: dto.recurrenceRule ?? null,
        },
      });
      return mapClass({ ...row, _count: { bookings: 0, waitlists: 0 } });
    });
    await this.writeAudit(context, 'fitness.class.create', 'class_schedule', result.id);
    return result;
  }

  async listBookings(context: TenantContext, scheduleId: string): Promise<ClassBookingView[]> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findClass(tx, context, scheduleId);
      const [bookings, waitlists] = await Promise.all([
        tx.classBooking.findMany({
          where: { organizationId: context.organizationId, scheduleId },
          orderBy: { bookedAt: 'asc' },
        }),
        tx.classWaitlist.findMany({
          where: { organizationId: context.organizationId, scheduleId, status: 'ACTIVE' },
          orderBy: { position: 'asc' },
        }),
      ]);
      const positions = new Map(waitlists.map((row) => [row.memberId, row.position]));
      return bookings.map((booking) =>
        mapBooking({ ...booking, waitlistPosition: positions.get(booking.memberId) ?? null }),
      );
    });
  }

  async listWaitlist(context: TenantContext, scheduleId: string): Promise<ClassBookingView[]> {
    return withTenantTransaction(this.prisma, context, async (tx) => {
      await this.findClass(tx, context, scheduleId);
      const rows = await tx.classWaitlist.findMany({
        where: { organizationId: context.organizationId, scheduleId, status: 'ACTIVE' },
        orderBy: { position: 'asc' },
      });
      const bookings = await tx.classBooking.findMany({
        where: {
          organizationId: context.organizationId,
          scheduleId,
          memberId: { in: rows.map((row) => row.memberId) },
        },
      });
      const byMember = new Map(bookings.map((booking) => [booking.memberId, booking]));
      return rows.flatMap((row) => {
        const booking = byMember.get(row.memberId);
        return booking ? [mapBooking({ ...booking, waitlistPosition: row.position })] : [];
      });
    });
  }

  async bookClass(
    context: TenantContext,
    scheduleId: string,
    dto: BookClassDto,
    idempotencyKey: string,
  ): Promise<ClassBookingView & { duplicate?: boolean }> {
    try {
      const result = await withTenantTransaction(this.prisma, context, async (tx) => {
        const claim = await this.idempotency.claim(tx, context.organizationId, 'fitness.class.booking', idempotencyKey);
        if (claim.duplicate && claim.responseJson) {
          return { ...(claim.responseJson as ClassBookingView), duplicate: true };
        }

        // Row lock makes the capacity decision serial and race-free.
        const locked = await tx.$queryRaw<Array<{ id: string; capacity: number }>>`
          SELECT "id", "capacity" FROM "class_schedules"
          WHERE "organizationId" = ${context.organizationId}::uuid AND "id" = ${scheduleId}::uuid
          FOR UPDATE
        `;
        if (locked.length === 0) throw notFound('CLASS_NOT_FOUND', 'Class schedule not found');
        const schedule = await this.findClass(tx, context, scheduleId);
        this.tenants.assertOutletAccess(context, schedule.outletId);
        if (schedule.status !== 'ACTIVE') throw conflict('CLASS_CANCELLED', 'Class is cancelled');
        await this.ensureMember(tx, context, dto.memberId);

        const existing = await tx.classBooking.findUnique({
          where: {
            organizationId_scheduleId_memberId: {
              organizationId: context.organizationId,
              scheduleId,
              memberId: dto.memberId,
            },
          },
        });
        if (existing) {
          const waitlist = await tx.classWaitlist.findFirst({
            where: { organizationId: context.organizationId, scheduleId, memberId: dto.memberId, status: 'ACTIVE' },
          });
          const response = mapBooking({ ...existing, waitlistPosition: waitlist?.position ?? null });
          await this.idempotency.complete(tx, context.organizationId, 'fitness.class.booking', idempotencyKey, response);
          return { ...response, duplicate: true };
        }

        const bookedCount = await tx.classBooking.count({
          where: { organizationId: context.organizationId, scheduleId, status: 'BOOKED' },
        });
        const status = bookedCount < locked[0]!.capacity ? 'BOOKED' : 'WAITLISTED';
        let waitlistPosition: number | null = null;
        if (status === 'WAITLISTED') {
          const waiting = await tx.classWaitlist.count({
            where: { organizationId: context.organizationId, scheduleId, status: 'ACTIVE' },
          });
          waitlistPosition = waiting + 1;
          await tx.classWaitlist.create({
            data: {
              organizationId: context.organizationId,
              scheduleId,
              memberId: dto.memberId,
              position: waitlistPosition,
            },
          });
        }
        const booking = await tx.classBooking.create({
          data: {
            organizationId: context.organizationId,
            scheduleId,
            memberId: dto.memberId,
            status,
          },
        });
        const response = mapBooking({ ...booking, waitlistPosition });
        await this.outbox.publish(tx, context.organizationId, {
          type: 'class.booking_created',
          entityType: 'class_booking',
          entityId: booking.id,
          outletId: schedule.outletId,
          payload: { scheduleId, memberId: dto.memberId, status, waitlistPosition },
          idempotencyKey: `fitness:booking:${booking.id}`,
        });
        await this.idempotency.complete(tx, context.organizationId, 'fitness.class.booking', idempotencyKey, response);
        return response;
      });
      await this.writeAudit(context, 'fitness.class.booking', 'class_booking', result.id);
      return result;
    } catch (error) {
      if (uniqueViolation(error)) {
        throw conflict('BOOKING_CONFLICT', 'Booking could not be created');
      }
      throw error;
    }
  }

  async cancelBooking(
    context: TenantContext,
    id: string,
  ): Promise<{ deleted: true; promoted: ClassBookingView | null }> {
    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      const booking = await tx.classBooking.findFirst({
        where: { id, organizationId: context.organizationId },
      });
      if (!booking) throw notFound('BOOKING_NOT_FOUND', 'Class booking not found');
      const schedule = await this.findClass(tx, context, booking.scheduleId);
      this.tenants.assertOutletAccess(context, schedule.outletId);

      // Serialize cancellation and promotion with new bookings on this schedule.
      await tx.$queryRaw`
        SELECT "id" FROM "class_schedules"
        WHERE "organizationId" = ${context.organizationId}::uuid AND "id" = ${schedule.id}::uuid
        FOR UPDATE
      `;
      await tx.classBooking.delete({
        where: { id_organizationId: { id, organizationId: context.organizationId } },
      });
      if (booking.status === 'WAITLISTED') {
        await tx.classWaitlist.deleteMany({
          where: {
            organizationId: context.organizationId,
            scheduleId: schedule.id,
            memberId: booking.memberId,
          },
        });
        return { deleted: true as const, promoted: null };
      }

      const next = await tx.classWaitlist.findFirst({
        where: { organizationId: context.organizationId, scheduleId: schedule.id, status: 'ACTIVE' },
        orderBy: { position: 'asc' },
      });
      if (!next) return { deleted: true as const, promoted: null };
      const waitingBooking = await tx.classBooking.findUnique({
        where: {
          organizationId_scheduleId_memberId: {
            organizationId: context.organizationId,
            scheduleId: schedule.id,
            memberId: next.memberId,
          },
        },
      });
      if (!waitingBooking) return { deleted: true as const, promoted: null };
      const promotedBooking = await tx.classBooking.update({
        where: { id_organizationId: { id: waitingBooking.id, organizationId: context.organizationId } },
        data: { status: 'BOOKED' },
      });
      await tx.classWaitlist.update({
        where: { id_organizationId: { id: next.id, organizationId: context.organizationId } },
        data: { status: 'PROMOTED' },
      });
      return { deleted: true as const, promoted: mapBooking({ ...promotedBooking, waitlistPosition: next.position }) };
    });
    await this.writeAudit(context, 'fitness.class.booking.cancel', 'class_booking', id);
    return result;
  }

  // --- Internal helpers -----------------------------------------------------

  private trainerOutletFilter(context: TenantContext): Record<string, unknown> {
    return context.allowedOutletIds === 'ALL'
      ? {}
      : { staffProfile: { outletId: { in: context.allowedOutletIds } } };
  }

  private sessionOutletFilter(context: TenantContext): Record<string, unknown> {
    return context.allowedOutletIds === 'ALL'
      ? {}
      : { outletId: { in: context.allowedOutletIds } };
  }

  private classOutletFilter(context: TenantContext): Record<string, unknown> {
    return context.allowedOutletIds === 'ALL'
      ? {}
      : { outletId: { in: context.allowedOutletIds } };
  }

  private async classCounts(
    tx: TenantPrismaClient,
    organizationId: string,
    scheduleId: string,
  ): Promise<{ bookings: number; waitlists: number }> {
    const [bookings, waitlists] = await Promise.all([
      tx.classBooking.count({
        where: { organizationId, scheduleId, status: { in: ['BOOKED', 'ATTENDED'] } },
      }),
      tx.classWaitlist.count({ where: { organizationId, scheduleId, status: 'ACTIVE' } }),
    ]);
    return { bookings, waitlists };
  }

  private async findTrainer(tx: TenantPrismaClient, context: TenantContext, id: string): Promise<TrainerRow> {
    const row = await tx.trainer.findFirst({
      where: { id, organizationId: context.organizationId },
      include: trainerInclude,
    });
    if (!row) throw notFound('TRAINER_NOT_FOUND', 'Trainer not found');
    const trainer = row as TrainerRow;
    this.tenants.assertOutletAccess(context, trainer.staffProfile.outletId);
    return trainer;
  }

  private async findClass(
    tx: TenantPrismaClient,
    context: TenantContext,
    id: string,
  ) {
    const row = await tx.classSchedule.findFirst({
      where: { id, organizationId: context.organizationId },
      include: { _count: { select: { bookings: true, waitlists: true } } },
    });
    if (!row) throw notFound('CLASS_NOT_FOUND', 'Class schedule not found');
    this.tenants.assertOutletAccess(context, row.outletId);
    return row;
  }

  private async getWorkoutPlanInside(
    tx: TenantPrismaClient,
    context: TenantContext,
    id: string,
  ) {
    const row = await tx.workoutPlan.findFirst({
      where: { id, organizationId: context.organizationId },
      include: { items: { orderBy: { dayIndex: 'asc' } } },
    });
    if (!row) throw notFound('WORKOUT_PLAN_NOT_FOUND', 'Workout plan not found');
    return mapWorkoutPlan(row);
  }

  private async ensureMember(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
  ) {
    const member = await tx.member.findFirst({
      where: { id: memberId, organizationId: context.organizationId },
    });
    if (!member) throw notFound('MEMBER_NOT_FOUND', 'Member not found');
    this.tenants.assertOutletAccess(context, member.outletId);
    return member;
  }

  /**
   * Trainers only ever see members explicitly assigned to them. This is a
   * service-level authorization check, never a UI-only filter.
   */
  private async assertMemberAccess(
    tx: TenantPrismaClient,
    context: TenantContext,
    memberId: string,
  ): Promise<void> {
    if (!isTrainerRole(context.roleKeys)) return;
    const trainer = await tx.trainer.findFirst({
      where: {
        organizationId: context.organizationId,
        status: 'ACTIVE',
        staffProfile: { organizationUser: { userId: context.userId } },
      },
    });
    if (!trainer) {
      throw new ForbiddenException({
        code: 'TRAINER_PROFILE_REQUIRED',
        message: 'No active trainer profile is linked to this user',
      });
    }
    const assignment = await tx.trainerAssignment.findFirst({
      where: {
        organizationId: context.organizationId,
        trainerId: trainer.id,
        memberId,
        status: 'ACTIVE',
        OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
      },
    });
    if (!assignment) {
      throw new ForbiddenException({
        code: 'MEMBER_NOT_ASSIGNED',
        message: 'Member is not assigned to this trainer',
      });
    }
  }

  private async assignPlan(
    context: TenantContext,
    planId: string,
    dto: AssignPlanDto,
    kind: 'WORKOUT' | 'DIET',
  ): Promise<PlanAssignmentView> {
    let startDate: Date;
    try {
      startDate = parseDateOnly(dto.startDate);
    } catch {
      throw new BadRequestException({ code: 'INVALID_DATE', message: 'startDate is invalid' });
    }
    let endDate: Date | null = null;
    if (dto.endDate) {
      try {
        endDate = parseDateOnly(dto.endDate);
      } catch {
        throw new BadRequestException({ code: 'INVALID_DATE', message: 'endDate is invalid' });
      }
      if (endDate < startDate) {
        throw new BadRequestException({ code: 'INVALID_DATE_RANGE', message: 'endDate cannot precede startDate' });
      }
    }

    const result = await withTenantTransaction(this.prisma, context, async (tx) => {
      await this.ensureMember(tx, context, dto.memberId);
      await this.assertMemberAccess(tx, context, dto.memberId);
      if (kind === 'WORKOUT') {
        const plan = await tx.workoutPlan.findFirst({
          where: { id: planId, organizationId: context.organizationId },
        });
        if (!plan) throw notFound('WORKOUT_PLAN_NOT_FOUND', 'Workout plan not found');
        const row = await tx.memberWorkoutAssignment.upsert({
          where: {
            organizationId_memberId_planId: {
              organizationId: context.organizationId,
              memberId: dto.memberId,
              planId,
            },
          },
          create: {
            organizationId: context.organizationId,
            memberId: dto.memberId,
            planId,
            assignedBy: context.userId,
            startDate,
            endDate,
          },
          update: { assignedBy: context.userId, startDate, endDate, status: 'ACTIVE' },
        });
        return mapPlanAssignment(row, 'WORKOUT');
      }
      const plan = await tx.dietPlan.findFirst({
        where: { id: planId, organizationId: context.organizationId },
      });
      if (!plan) throw notFound('DIET_PLAN_NOT_FOUND', 'Diet plan not found');
      const row = await tx.memberDietAssignment.upsert({
        where: {
          organizationId_memberId_planId: {
            organizationId: context.organizationId,
            memberId: dto.memberId,
            planId,
          },
        },
        create: {
          organizationId: context.organizationId,
          memberId: dto.memberId,
          planId,
          assignedBy: context.userId,
          startDate,
          endDate,
        },
        update: { assignedBy: context.userId, startDate, endDate, status: 'ACTIVE' },
      });
      return mapPlanAssignment(row, 'DIET');
    });
    await this.writeAudit(context, `fitness.${kind.toLowerCase()}_plan.assign`, kind === 'WORKOUT' ? 'workout_plan' : 'diet_plan', planId);
    return result;
  }

  private async writeAudit(
    context: TenantContext,
    action: string,
    targetType: string,
    targetId: string,
  ): Promise<void> {
    await this.audit.write({
      organizationId: context.organizationId,
      actorType: 'USER',
      actorId: context.userId,
      action,
      targetType,
      targetId,
      requestId: context.requestId,
    });
  }
}
