import { Module } from '@nestjs/common';
import { AccessControlService } from './access-control.service';
import { MembershipsService } from './memberships.service';
import { MembershipsController } from './memberships.controller';
import { RolesService } from './roles.service';
import { RolesController } from './roles.controller';
import { InvitationsService } from './invitations.service';
import { InvitationsController } from './invitations.controller';

@Module({
  providers: [AccessControlService, MembershipsService, RolesService, InvitationsService],
  exports: [AccessControlService, MembershipsService, RolesService, InvitationsService],
  controllers: [MembershipsController, RolesController, InvitationsController],
})
export class AccessControlModule {}
