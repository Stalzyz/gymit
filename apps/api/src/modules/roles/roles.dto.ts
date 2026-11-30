import { IsArray, IsBoolean, IsOptional, IsString, IsUUID, Length } from 'class-validator';

export class CreateRoleDto {
  @IsString() @Length(2, 120) name!: string;
  @IsArray() @IsString({ each: true }) permissionKeys!: string[];
  @IsOptional() @IsBoolean() outletScoped?: boolean;
}

export class UpdateRoleDto {
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) permissionKeys?: string[];
  @IsOptional() @IsBoolean() outletScoped?: boolean;
}

export class AssignRolesDto {
  @IsUUID() userId!: string;
  @IsArray() @IsUUID('4', { each: true }) roleIds!: string[];
}
