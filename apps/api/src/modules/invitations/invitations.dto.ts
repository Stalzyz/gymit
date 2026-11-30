import { IsEmail, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

export class CreateInvitationDto {
  @IsEmail() @Length(5, 254) email!: string;
  @IsUUID('4') roleId!: string;
}

export class AcceptInvitationDto {
  @IsString() @Length(20, 200) token!: string;
  @IsOptional() @IsString() @Length(2, 120) name?: string;
  @IsOptional() @IsString() @Length(12, 128) password?: string;
  @IsOptional() @IsString() @Matches(/^[0-9+\s-]{8,20}$/) phone?: string;
}
