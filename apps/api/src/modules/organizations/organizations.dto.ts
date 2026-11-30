import { IsOptional, IsString, IsUrl, Length, Matches } from 'class-validator';

export class CreateOrganizationDto {
  @IsString() @Length(2, 160) name!: string;
}

export class UpdateOrganizationDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z]{2}[0-9]{1,2}$/) stateCode?: string;
  @IsOptional() @IsUrl() logoUrl?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_+\-/]{1,64}$/) timezone?: string;
}
