import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  AllowAnonymous,
} from '../../platform/access-control/access-control.decorators';
import { MemberGuard } from '../../platform/access-control/member.guard';
import type { MemberAuthIdentity } from '../../platform/access-control/request.types';
import { MemberPortalService } from './member-portal.service';
import {
  CreateMemberReferralDto,
  CreateMemberSupportDto,
  MemberPageQueryDto,
  MemberRenewalDto,
  RegisterMemberDeviceDto,
  SubmitHealthQuestionnaireDto,
  SubmitClassFeedbackDto,
  UpdateMemberProfileDto,
} from './member-portal.dto';

const idempotencyKey = (request: Request): string => {
  const key = request.header('idempotency-key');
  if (!key) {
    throw new BadRequestException({
      code: 'IDEMPOTENCY_KEY_REQUIRED',
      message: 'Idempotency-Key header is required for class bookings',
    });
  }
  return key;
};

/**
 * Every route below derives member identity from the httpOnly member session.
 * No path, query or body parameter can select a different member.
 */
@Controller('member')
@AllowAnonymous()
@UseGuards(MemberGuard)
export class MemberPortalController {
  constructor(private readonly portal: MemberPortalService) {}

  @Get('profile')
  profile(@Req() request: Request): Promise<unknown> {
    return this.portal.profile(this.identity(request));
  }

  @Patch('profile')
  updateProfile(
    @Req() request: Request,
    @Body() dto: UpdateMemberProfileDto,
  ): Promise<unknown> {
    return this.portal.updateProfile(this.identity(request), dto);
  }

  @Get('card')
  card(@Req() request: Request): Promise<unknown> {
    return this.portal.card(this.identity(request));
  }

  @Post('qr')
  qr(@Req() request: Request): Promise<unknown> {
    return this.portal.qr(this.identity(request));
  }

  @Get('membership')
  membership(@Req() request: Request): Promise<unknown> {
    return this.portal.membership(this.identity(request));
  }

  @Get('attendance')
  attendance(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.attendance(this.identity(request), query);
  }

  @Get('payments')
  payments(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.payments(this.identity(request), query);
  }

  @Get('invoices')
  invoices(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.invoices(this.identity(request), query);
  }

  @Post('renewal/checkout')
  renewalCheckout(
    @Req() request: Request,
    @Body() dto: MemberRenewalDto,
  ): Promise<unknown> {
    return this.portal.renewalCheckout(this.identity(request), dto);
  }

  @Get('workouts')
  workouts(@Req() request: Request): Promise<unknown> {
    return this.portal.workouts(this.identity(request));
  }

  @Get('diet')
  diet(@Req() request: Request): Promise<unknown> {
    return this.portal.diet(this.identity(request));
  }

  @Get('progress')
  progress(@Req() request: Request): Promise<unknown> {
    return this.portal.progress(this.identity(request));
  }

  @Get('health-questionnaire')
  healthQuestionnaire(@Req() request: Request): Promise<unknown> {
    return this.portal.healthQuestionnaire(this.identity(request));
  }

  @Post('health-questionnaire')
  submitHealthQuestionnaire(
    @Req() request: Request,
    @Body() dto: SubmitHealthQuestionnaireDto,
  ): Promise<unknown> {
    return this.portal.submitHealthQuestionnaire(this.identity(request), dto);
  }

  @Get('classes')
  classes(@Req() request: Request): Promise<unknown> {
    return this.portal.classes(this.identity(request));
  }

  @Post('classes/:id/book')
  bookClass(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<unknown> {
    return this.portal.bookClass(this.identity(request), id, idempotencyKey(request));
  }

  @Post('classes/:id/feedback')
  submitClassFeedback(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: SubmitClassFeedbackDto,
  ): Promise<unknown> {
    return this.portal.submitClassFeedback(this.identity(request), id, dto);
  }

  @Get('notifications')
  notifications(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.notifications(this.identity(request), query);
  }

  @Get('devices')
  devices(@Req() request: Request): Promise<unknown> {
    return this.portal.devices(this.identity(request));
  }

  @Post('devices')
  registerDevice(
    @Req() request: Request,
    @Body() dto: RegisterMemberDeviceDto,
  ): Promise<unknown> {
    return this.portal.registerDevice(this.identity(request), dto);
  }

  @Delete('devices/:id')
  revokeDevice(
    @Req() request: Request,
    @Param('id') id: string,
  ): Promise<unknown> {
    return this.portal.revokeDevice(this.identity(request), id);
  }

  @Get('support')
  support(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.support(this.identity(request), query);
  }

  @Post('support')
  createSupport(
    @Req() request: Request,
    @Body() dto: CreateMemberSupportDto,
  ): Promise<unknown> {
    return this.portal.createSupport(this.identity(request), dto);
  }

  @Get('referrals')
  referrals(
    @Req() request: Request,
    @Query() query: MemberPageQueryDto,
  ): Promise<unknown> {
    return this.portal.referrals(this.identity(request), query);
  }

  @Post('referrals')
  createReferral(
    @Req() request: Request,
    @Body() dto: CreateMemberReferralDto,
  ): Promise<unknown> {
    return this.portal.createReferral(this.identity(request), dto);
  }

  private identity(request: Request): MemberAuthIdentity {
    const identity = request.memberAuth;
    if (!identity) throw new UnauthorizedException('Member session is missing');
    return identity;
  }
}
