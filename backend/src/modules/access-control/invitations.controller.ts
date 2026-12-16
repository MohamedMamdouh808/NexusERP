import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { Public, RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  type AcceptInvitationDto,
  type CreateInvitationDto,
} from './dto/invitations.dto';
import { InvitationsService } from './invitations.service';
import { AccessControlService } from './access-control.service';
import type { SessionRequest } from '../auth/guards/session.guard';

@Controller('invitations')
export class InvitationsController {
  constructor(
    private readonly service: InvitationsService,
    private readonly accessControl: AccessControlService,
  ) {}

  @Get()
  @RequirePermission('users.manage')
  async list() {
    return this.service.list(requireOrganizationId());
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('users.manage')
  async create(
    @Req() request: SessionRequest,
    @Headers('Idempotency-Key') idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(createInvitationSchema)) body: CreateInvitationDto,
  ) {
    const organizationId = requireOrganizationId();
    const actingEffectivePermissions = await this.accessControl.getEffectivePermissions(
      request.membershipId ?? '',
      request.identity,
    );
    return this.service.createInvitation({
      organizationId,
      actingUserId: requireUserId(),
      actingEffectivePermissions,
      email: body.email,
      roleIds: body.roleIds,
      idempotencyKey: idempotencyKey ?? '',
    });
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('users.manage')
  async revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.revoke(requireOrganizationId(), requireUserId(), id);
  }

  /** Public accept; token is the credential; tenant + roles are resolved from the stored invitation, not client input. */
  @Public()
  @Post(':token/accept')
  @HttpCode(HttpStatus.OK)
  async accept(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(acceptInvitationSchema)) body: AcceptInvitationDto,
  ) {
    return this.service.acceptInvitation(token, body);
  }
}
