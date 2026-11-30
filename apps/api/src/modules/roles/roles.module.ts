import { Module } from '@nestjs/common';
import { TenantModule } from '../../platform/tenant/tenant.module';
import { RolesController, PermissionsController } from './roles.controller';
import { RolesService } from './roles.service';

@Module({
  imports: [TenantModule],
  controllers: [RolesController, PermissionsController],
  providers: [RolesService],
  exports: [RolesService],
})
export class RolesModule {}
