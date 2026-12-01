import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import {
  RequireLimit,
  RequirePermissions,
} from '../../platform/access-control/access-control.decorators';
import { requireTenant } from '../../platform/tenant/tenant-context.service';
import {
  AssignMemberTagDto,
  CreateMemberDocumentDto,
  CreateMemberDto,
  CreateMemberNoteDto,
  CreateMemberTagDto,
  ListMembersQueryDto,
  UpdateMemberDto,
  UpsertMemberProfileDto,
} from './members.dto';
import { MembersService } from './members.service';

@Controller('members')
export class MembersController {
  constructor(private readonly members: MembersService) {}

  @Get()
  @RequirePermissions('members.view')
  list(@Req() request: Request, @Query() query: ListMembersQueryDto): Promise<unknown> {
    return this.members.list(requireTenant(request), query);
  }

  @Post()
  @RequirePermissions('members.create')
  @RequireLimit('members')
  create(@Req() request: Request, @Body() dto: CreateMemberDto): Promise<unknown> {
    return this.members.create(requireTenant(request), dto);
  }

  @Post('tags')
  @RequirePermissions('members.update')
  createTag(@Req() request: Request, @Body() dto: CreateMemberTagDto): Promise<unknown> {
    return this.members.createTag(requireTenant(request), dto);
  }

  @Get(':id')
  @RequirePermissions('members.view')
  get(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.members.get(requireTenant(request), id);
  }

  @Patch(':id')
  @RequirePermissions('members.update')
  update(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMemberDto,
  ): Promise<unknown> {
    return this.members.update(requireTenant(request), id, dto);
  }

  @Delete(':id')
  @RequirePermissions('members.delete')
  delete(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.members.delete(requireTenant(request), id);
  }

  @Get(':id/history')
  @RequirePermissions('members.view')
  history(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.members.history(requireTenant(request), id);
  }

  @Get(':id/profile')
  @RequirePermissions('members.view')
  getProfile(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.members.getProfile(requireTenant(request), id);
  }

  @Patch(':id/profile')
  @RequirePermissions('members.update')
  upsertProfile(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: UpsertMemberProfileDto,
  ): Promise<unknown> {
    return this.members.upsertProfile(requireTenant(request), id, dto);
  }

  @Get(':id/health-questionnaire')
  @RequirePermissions('members.view')
  healthQuestionnaire(@Req() request: Request, @Param('id') id: string): Promise<unknown> {
    return this.members.getHealthQuestionnaire(requireTenant(request), id);
  }

  @Get(':id/notes')
  @RequirePermissions('members.view')
  listNotes(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.members.listNotes(requireTenant(request), id);
  }

  @Post(':id/notes')
  @RequirePermissions('members.update')
  createNote(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateMemberNoteDto,
  ): Promise<unknown> {
    return this.members.createNote(requireTenant(request), id, dto);
  }

  @Get(':id/tags')
  @RequirePermissions('members.view')
  listTags(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.members.listTags(requireTenant(request), id);
  }

  @Post(':id/tags')
  @RequirePermissions('members.update')
  assignTag(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: AssignMemberTagDto,
  ): Promise<unknown> {
    return this.members.assignTag(requireTenant(request), id, dto);
  }

  @Get(':id/documents')
  @RequirePermissions('members.view')
  listDocuments(@Req() request: Request, @Param('id') id: string): Promise<unknown[]> {
    return this.members.listDocuments(requireTenant(request), id);
  }

  @Post(':id/documents')
  @RequirePermissions('members.update')
  createDocument(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() dto: CreateMemberDocumentDto,
  ): Promise<unknown> {
    return this.members.createDocument(requireTenant(request), id, dto);
  }
}
