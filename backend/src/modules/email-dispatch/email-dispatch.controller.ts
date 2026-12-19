import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { queueEmailSchema, type QueueEmailInput } from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { EmailDispatchService } from './email-dispatch.service';

@ApiTags('Email Outbox')
@Controller('email-outbox')
export class EmailDispatchController {
  constructor(private readonly service: EmailDispatchService) {}

  @Get()
  @RequirePermission('email.manage')
  @ApiOperation({ summary: 'List organization email outbox messages and provider status' })
  async list() {
    return this.service.list(requireOrganizationId());
  }

  @Post('queue')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('email.manage')
  @ApiOperation({ summary: 'Queue an outbound email into the outbox' })
  async queue(@Body(new ZodValidationPipe(queueEmailSchema)) body: QueueEmailInput) {
    return this.service.queue(requireOrganizationId(), requireUserId(), body);
  }

  @Post('dispatch')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('email.manage')
  @ApiOperation({ summary: 'Dispatch pending outbox emails via configured provider' })
  async dispatch() {
    return this.service.dispatchPending(requireOrganizationId(), requireUserId());
  }
}
