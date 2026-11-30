import type {
  ClassBooking,
  ClassSchedule,
  DietMeal,
  DietPlan,
  Exercise,
  MemberDietAssignment,
  MemberMeasurement,
  MemberWorkoutAssignment,
  OrganizationUser,
  Prisma,
  StaffProfile,
  Trainer,
  TrainerAssignment,
  TrainerAvailability,
  TrainerSession,
  User,
  WorkoutPlan,
  WorkoutPlanItem,
} from '@prisma/client';
import type {
  ClassBookingStatus,
  ClassBookingView,
  DietMealView,
  DietPlanView,
  ExerciseView,
  FitnessClassView,
  MealType,
  MemberMeasurementView,
  PlanAssignmentStatus,
  PlanAssignmentView,
  TrainerAssignmentView,
  TrainerAvailabilityView,
  TrainerSessionView,
  TrainerView,
  WorkoutPlanItemView,
  WorkoutPlanView,
} from '@gym-saas/types';

export type TrainerRow = Trainer & {
  staffProfile: StaffProfile & { organizationUser: OrganizationUser & { user: User } };
};

const stringArray = (value: Prisma.JsonValue): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

export const mapTrainer = (row: TrainerRow): TrainerView => ({
  id: row.id,
  organizationId: row.organizationId,
  staffProfileId: row.staffProfileId,
  organizationUserId: row.staffProfile.organizationUserId,
  outletId: row.staffProfile.outletId,
  name: row.staffProfile.organizationUser.user.name,
  email: row.staffProfile.organizationUser.user.email,
  specialization: row.specialization,
  bio: row.bio,
  certifications: stringArray(row.certifications),
  status: row.status,
  createdAt: row.createdAt.toISOString(),
});

export const mapAvailability = (row: TrainerAvailability): TrainerAvailabilityView => ({
  id: row.id,
  organizationId: row.organizationId,
  trainerId: row.trainerId,
  dayOfWeek: row.dayOfWeek,
  startTime: row.startTime,
  endTime: row.endTime,
});

export const mapTrainerAssignment = (row: TrainerAssignment): TrainerAssignmentView => ({
  id: row.id,
  organizationId: row.organizationId,
  trainerId: row.trainerId,
  memberId: row.memberId,
  assignedAt: row.assignedAt.toISOString(),
  endsAt: row.endsAt?.toISOString() ?? null,
  status: row.status as PlanAssignmentStatus,
});

export const mapSession = (row: TrainerSession): TrainerSessionView => ({
  id: row.id,
  organizationId: row.organizationId,
  trainerId: row.trainerId,
  memberId: row.memberId,
  outletId: row.outletId,
  title: row.title,
  scheduledAt: row.scheduledAt.toISOString(),
  durationMinutes: row.durationMinutes,
  status: row.status,
  createdBy: row.createdBy,
});

export const mapExercise = (row: Exercise): ExerciseView => ({
  id: row.id,
  organizationId: row.organizationId,
  name: row.name,
  muscleGroup: row.muscleGroup,
  equipment: row.equipment,
  description: row.description,
  isActive: row.isActive,
});

export const mapWorkoutPlanItem = (row: WorkoutPlanItem): WorkoutPlanItemView => ({
  id: row.id,
  organizationId: row.organizationId,
  planId: row.planId,
  exerciseId: row.exerciseId,
  dayIndex: row.dayIndex,
  sets: row.sets,
  reps: row.reps,
  restSeconds: row.restSeconds,
  notes: row.notes,
});

export const mapWorkoutPlan = (
  row: WorkoutPlan & { items?: WorkoutPlanItem[] },
): WorkoutPlanView => ({
  id: row.id,
  organizationId: row.organizationId,
  name: row.name,
  description: row.description,
  items: (row.items ?? []).map(mapWorkoutPlanItem),
});

export const mapDietMeal = (row: DietMeal): DietMealView => ({
  id: row.id,
  organizationId: row.organizationId,
  planId: row.planId,
  mealType: row.mealType as MealType,
  foods: stringArray(row.foodsJson),
  notes: row.notes,
});

export const mapDietPlan = (row: DietPlan & { meals?: DietMeal[] }): DietPlanView => ({
  id: row.id,
  organizationId: row.organizationId,
  name: row.name,
  description: row.description,
  meals: (row.meals ?? []).map(mapDietMeal),
});

export const mapPlanAssignment = (
  row: MemberWorkoutAssignment | MemberDietAssignment,
  kind: 'WORKOUT' | 'DIET',
): PlanAssignmentView => ({
  id: row.id,
  organizationId: row.organizationId,
  memberId: row.memberId,
  planId: row.planId,
  kind,
  status: row.status as PlanAssignmentStatus,
  startDate: row.startDate.toISOString().slice(0, 10),
  endDate: row.endDate?.toISOString().slice(0, 10) ?? null,
  assignedAt: row.assignedAt.toISOString(),
});

export const mapMeasurement = (row: MemberMeasurement): MemberMeasurementView => ({
  id: row.id,
  organizationId: row.organizationId,
  memberId: row.memberId,
  measuredAt: row.measuredAt.toISOString(),
  weightKg: row.weightKg?.toString() ?? null,
  bodyFatPct: row.bodyFatPct?.toString() ?? null,
  bmi: row.bmi?.toString() ?? null,
  notes: row.notes,
});

export const mapClass = (
  row: ClassSchedule & { _count?: { bookings: number; waitlists: number } },
): FitnessClassView => ({
  id: row.id,
  organizationId: row.organizationId,
  outletId: row.outletId,
  trainerId: row.trainerId,
  title: row.title,
  capacity: row.capacity,
  startAt: row.startAt.toISOString(),
  endAt: row.endAt.toISOString(),
  recurrenceRule: row.recurrenceRule,
  status: row.status,
  bookedCount: row._count?.bookings ?? 0,
  waitlistedCount: row._count?.waitlists ?? 0,
});

export const mapBooking = (
  row: ClassBooking & { waitlistPosition?: number | null },
): ClassBookingView => ({
  id: row.id,
  organizationId: row.organizationId,
  scheduleId: row.scheduleId,
  memberId: row.memberId,
  status: row.status as ClassBookingStatus,
  bookedAt: row.bookedAt.toISOString(),
  waitlistPosition: row.waitlistPosition ?? null,
});

export const parseDateOnly = (value: string): Date => {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('INVALID_DATE');
  }
  return date;
};

export const addMinutes = (value: string, minutes: number): Date =>
  new Date(new Date(value).getTime() + minutes * 60_000);

/** Role keys on the request context are the seeded role display names (e.g. "Trainer"). */
export const isTrainerRole = (roleKeys: readonly string[]): boolean =>
  roleKeys.some((role) => role.trim().toLowerCase() === 'trainer');
