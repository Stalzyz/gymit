import { Body, Controller, Get, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RequirePermissions } from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  AttendanceQueryDto,
  AttendanceReportQueryDto,
  AttendanceSettingsQueryDto,
  CheckInDto,
  CheckOutDto,
  CreateDeviceDto,
  DeviceEventDto,
  QrTokenDto,
  QrVerifyDto,
  UpsertAttendanceSettingsDto,
} from './attendance.dto';
import { AttendanceService } from './attendance.service';

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  // Static paths first; no :id route is declared, but the order stays explicit.
  @Get()
  @RequirePermissions('attendance.view')
  list(@Req() request: Request, @Query() query: AttendanceQueryDto): Promise<unknown> {
    return this.attendance.list(requireTenant(request), query);
  }

  @Get('today')
  @RequirePermissions('attendance.view')
  today(@Req() request: Request): Promise<unknown> {
    return this.attendance.today(requireTenant(request));
  }

  @Get('inside')
  @RequirePermissions('attendance.view')
  inside(@Req() request: Request): Promise<unknown> {
    return this.attendance.inside(requireTenant(request));
  }

  @Get('history')
  @RequirePermissions('attendance.view')
  history(@Req() request: Request, @Query() query: AttendanceQueryDto): Promise<unknown> {
    return this.attendance.history(requireTenant(request), query);
  }

  @Get('report')
  @RequirePermissions('attendance.view')
  report(
    @Req() request: Request,
    @Query() query: AttendanceReportQueryDto,
  ): Promise<unknown> {
    return this.attendance.report(requireTenant(request), query);
  }

  @Get('devices')
  @RequirePermissions('attendance.view')
  devices(@Req() request: Request): Promise<unknown> {
    return this.attendance.listDevices(requireTenant(request));
  }

  @Get('settings')
  @RequirePermissions('attendance.view')
  settings(
    @Req() request: Request,
    @Query() query: AttendanceSettingsQueryDto,
  ): Promise<unknown> {
    return this.attendance.getSettings(requireTenant(request), query.outletId);
  }

  @Post('check-in')
  @RequirePermissions('attendance.checkin')
  checkIn(@Req() request: Request, @Body() dto: CheckInDto): Promise<unknown> {
    return this.attendance.checkIn(requireTenant(request), dto);
  }

  @Post('check-out')
  @RequirePermissions('attendance.checkout')
  checkOut(@Req() request: Request, @Body() dto: CheckOutDto): Promise<unknown> {
    return this.attendance.checkOut(requireTenant(request), dto.memberId);
  }

  @Post('qr/token')
  @RequirePermissions('attendance.checkin')
  qrToken(@Req() request: Request, @Body() dto: QrTokenDto): Promise<unknown> {
    return this.attendance.issueQr(requireTenant(request), dto.memberId);
  }

  @Post('qr/verify')
  @RequirePermissions('attendance.checkin')
  qrVerify(@Req() request: Request, @Body() dto: QrVerifyDto): Promise<unknown> {
    return this.attendance.verifyQr(requireTenant(request), dto.token);
  }

  @Post('qr/check-in')
  @RequirePermissions('attendance.checkin')
  qrCheckIn(@Req() request: Request, @Body() dto: QrVerifyDto): Promise<unknown> {
    return this.attendance.qrCheckIn(requireTenant(request), dto.token);
  }

  @Post('devices')
  @RequirePermissions('attendance.checkin')
  createDevice(@Req() request: Request, @Body() dto: CreateDeviceDto): Promise<unknown> {
    return this.attendance.createDevice(requireTenant(request), dto);
  }

  @Post('devices/:id/test')
  @RequirePermissions('attendance.checkin')
  testDevice(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.attendance.testDevice(requireTenant(request), id);
  }

  @Post('devices/:id/events')
  @RequirePermissions('attendance.checkin')
  async ingestEvent(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: DeviceEventDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const result = await this.attendance.ingestDeviceEvent(requireTenant(request), id, dto);
    // A replay returns the stored result rather than creating a new resource.
    if ((result as { duplicate?: boolean }).duplicate === true) response.status(200);
    return result;
  }

  @Put('settings')
  @RequirePermissions('attendance.checkin')
  putSettings(
    @Req() request: Request,
    @Body() dto: UpsertAttendanceSettingsDto,
  ): Promise<unknown> {
    return this.attendance.upsertSettings(requireTenant(request), dto);
  }

  @Patch('settings')
  @RequirePermissions('attendance.checkin')
  patchSettings(
    @Req() request: Request,
    @Body() dto: UpsertAttendanceSettingsDto,
  ): Promise<unknown> {
    return this.attendance.upsertSettings(requireTenant(request), dto);
  }
}
