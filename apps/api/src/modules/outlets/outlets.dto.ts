import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

export class ListOutletsQueryDto {
  /** Explicit read filter. The active outlet header is not a read filter. */
  @IsOptional() @IsUUID('4') outletId?: string;
}

export class CreateOutletDto {
  @IsString() @Length(2, 160) name!: string;
  @IsString() @Length(1, 40) @Matches(/^[A-Za-z0-9_-]+$/) code!: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
}

export class UpdateOutletDto {
  @IsOptional() @IsString() @Length(2, 160) name?: string;
  @IsOptional() @IsString() @Length(1, 40) @Matches(/^[A-Za-z0-9_-]+$/) code?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
  @IsOptional() @IsString() @Matches(/^(ACTIVE|INACTIVE)$/) status?: string;
}
