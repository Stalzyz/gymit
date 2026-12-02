import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  RequireEntitlement,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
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
import { FitnessService } from './fitness.service';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required',
    });
  }
  return key;
};

@Controller('fitness')
@RequireEntitlement('fitness')
export class FitnessController {
  constructor(private readonly fitness: FitnessService) {}

  // Trainers, availability and assignments
  @Get('trainers')
  @RequirePermissions('trainers.view')
  listTrainers(@Req() request: Request, @Query() query: ListTrainersQueryDto): Promise<unknown> {
    return this.fitness.listTrainers(requireTenant(request), query);
  }

  @Get('trainers/candidates')
  @RequirePermissions('trainers.manage')
  listTrainerCandidates(@Req() request: Request): Promise<unknown> {
    return this.fitness.listTrainerCandidates(requireTenant(request));
  }

  @Post('trainers')
  @RequirePermissions('trainers.manage')
  createTrainer(@Req() request: Request, @Body() dto: CreateTrainerDto): Promise<unknown> {
    return this.fitness.createTrainer(requireTenant(request), dto);
  }

  @Get('trainers/:id')
  @RequirePermissions('trainers.view')
  getTrainer(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.getTrainer(requireTenant(request), id);
  }

  @Patch('trainers/:id')
  @RequirePermissions('trainers.manage')
  updateTrainer(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTrainerDto,
  ): Promise<unknown> {
    return this.fitness.updateTrainer(requireTenant(request), id, dto);
  }

  @Get('trainers/:id/availability')
  @RequirePermissions('trainers.view')
  listAvailability(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listAvailability(requireTenant(request), id);
  }

  @Post('trainers/:id/availability')
  @RequirePermissions('trainers.manage')
  createAvailability(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateAvailabilityDto,
  ): Promise<unknown> {
    return this.fitness.createAvailability(requireTenant(request), id, dto);
  }

  @Delete('availability/:id')
  @RequirePermissions('trainers.manage')
  deleteAvailability(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.deleteAvailability(requireTenant(request), id);
  }

  @Get('trainers/:id/assignments')
  @RequirePermissions('trainers.view')
  listTrainerAssignments(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listTrainerAssignments(requireTenant(request), id);
  }

  @Post('trainers/:id/assignments')
  @RequirePermissions('trainers.manage')
  createTrainerAssignment(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateTrainerAssignmentDto,
  ): Promise<unknown> {
    return this.fitness.createTrainerAssignment(requireTenant(request), id, dto);
  }

  @Delete('assignments/:id')
  @RequirePermissions('trainers.manage')
  deleteTrainerAssignment(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.deleteTrainerAssignment(requireTenant(request), id);
  }

  // Personal training sessions
  @Get('sessions')
  @RequirePermissions('fitness.view')
  listSessions(@Req() request: Request, @Query() query: ListSessionsQueryDto): Promise<unknown> {
    return this.fitness.listSessions(requireTenant(request), query);
  }

  @Post('sessions')
  @RequirePermissions('fitness.manage')
  createSession(@Req() request: Request, @Body() dto: CreateTrainerSessionDto): Promise<unknown> {
    return this.fitness.createSession(requireTenant(request), dto, idempotencyKey(request));
  }

  @Post('sessions/:id/cancel')
  @RequirePermissions('fitness.manage')
  cancelSession(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.setSessionStatus(requireTenant(request), id, 'CANCELLED');
  }

  @Post('sessions/:id/complete')
  @RequirePermissions('fitness.manage')
  completeSession(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.setSessionStatus(requireTenant(request), id, 'COMPLETED');
  }

  // Exercise library and workout plans
  @Get('exercises')
  @RequirePermissions('fitness.view')
  listExercises(@Req() request: Request): Promise<unknown> {
    return this.fitness.listExercises(requireTenant(request));
  }

  @Post('exercises')
  @RequirePermissions('fitness.manage')
  createExercise(@Req() request: Request, @Body() dto: CreateExerciseDto): Promise<unknown> {
    return this.fitness.createExercise(requireTenant(request), dto);
  }

  @Get('workout-plans')
  @RequirePermissions('fitness.view')
  listWorkoutPlans(@Req() request: Request): Promise<unknown> {
    return this.fitness.listWorkoutPlans(requireTenant(request));
  }

  @Post('workout-plans')
  @RequirePermissions('fitness.manage')
  createWorkoutPlan(@Req() request: Request, @Body() dto: CreateWorkoutPlanDto): Promise<unknown> {
    return this.fitness.createWorkoutPlan(requireTenant(request), dto);
  }

  @Get('workout-plans/:id')
  @RequirePermissions('fitness.view')
  getWorkoutPlan(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.getWorkoutPlan(requireTenant(request), id);
  }

  @Put('workout-plans/:id/items')
  @RequirePermissions('fitness.manage')
  replaceWorkoutItems(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: WorkoutPlanItemsDto,
  ): Promise<unknown> {
    return this.fitness.replaceWorkoutItems(requireTenant(request), id, dto);
  }

  @Post('workout-plans/:id/assign')
  @RequirePermissions('fitness.manage')
  assignWorkoutPlan(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AssignPlanDto,
  ): Promise<unknown> {
    return this.fitness.assignWorkoutPlan(requireTenant(request), id, dto);
  }

  // Diet plans
  @Get('diet-plans')
  @RequirePermissions('fitness.view')
  listDietPlans(@Req() request: Request): Promise<unknown> {
    return this.fitness.listDietPlans(requireTenant(request));
  }

  @Post('diet-plans')
  @RequirePermissions('fitness.manage')
  createDietPlan(@Req() request: Request, @Body() dto: CreateDietPlanDto): Promise<unknown> {
    return this.fitness.createDietPlan(requireTenant(request), dto);
  }

  @Get('diet-plans/:id')
  @RequirePermissions('fitness.view')
  getDietPlan(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.getDietPlan(requireTenant(request), id);
  }

  @Put('diet-plans/:id/meals')
  @RequirePermissions('fitness.manage')
  replaceDietMeals(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: DietMealsDto,
  ): Promise<unknown> {
    return this.fitness.replaceDietMeals(requireTenant(request), id, dto);
  }

  @Post('diet-plans/:id/assign')
  @RequirePermissions('fitness.manage')
  assignDietPlan(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AssignPlanDto,
  ): Promise<unknown> {
    return this.fitness.assignDietPlan(requireTenant(request), id, dto);
  }

  // Member-scoped fitness data
  @Get('members/:id')
  @RequirePermissions('fitness.view')
  getMember(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.getMember(requireTenant(request), id);
  }

  @Get('members/:id/measurements')
  @RequirePermissions('fitness.view')
  listMeasurements(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listMeasurements(requireTenant(request), id);
  }

  @Post('members/:id/measurements')
  @RequirePermissions('fitness.manage')
  createMeasurement(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateMeasurementDto,
  ): Promise<unknown> {
    return this.fitness.createMeasurement(requireTenant(request), id, dto);
  }

  @Get('members/:id/plans')
  @RequirePermissions('fitness.view')
  listMemberPlans(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listMemberPlans(requireTenant(request), id);
  }

  // Classes, bookings and waitlists
  @Get('classes')
  @RequirePermissions('classes.view')
  listClasses(@Req() request: Request, @Query() query: ListClassesQueryDto): Promise<unknown> {
    return this.fitness.listClasses(requireTenant(request), query);
  }

  @Post('classes')
  @RequirePermissions('classes.manage')
  createClass(@Req() request: Request, @Body() dto: CreateClassDto): Promise<unknown> {
    return this.fitness.createClass(requireTenant(request), dto);
  }

  @Get('classes/:id')
  @RequirePermissions('classes.view')
  getClass(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.getClass(requireTenant(request), id);
  }

  @Get('classes/:id/bookings')
  @RequirePermissions('classes.view')
  listBookings(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listBookings(requireTenant(request), id);
  }

  @Get('classes/:id/waitlist')
  @RequirePermissions('classes.view')
  listWaitlist(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.listWaitlist(requireTenant(request), id);
  }

  @Post('classes/:id/bookings')
  @RequirePermissions('classes.manage')
  bookClass(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: BookClassDto,
  ): Promise<unknown> {
    return this.fitness.bookClass(requireTenant(request), id, dto, idempotencyKey(request));
  }

  @Delete('bookings/:id')
  @RequirePermissions('classes.manage')
  cancelBooking(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.fitness.cancelBooking(requireTenant(request), id);
  }
}
