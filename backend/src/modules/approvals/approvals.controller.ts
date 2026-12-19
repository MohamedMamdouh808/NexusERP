import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  decideApprovalSchema,
  listApprovalsSchema,
  upsertApprovalRuleSchema,
  type DecideApprovalInput,
  type ListApprovalsInput,
  type UpsertApprovalRuleInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ApprovalsService } from './approvals.service';

@ApiTags('Approvals')
@Controller('approvals')
export class ApprovalsController {
  constructor(private readonly service: ApprovalsService) {}

  @Get('rules')
  @RequirePermission('approvals.read')
  @ApiOperation({ summary: 'List configurable approval rules' })
  async listRules() {
    return { items: await this.service.listRules(requireOrganizationId()) };
  }

  @Post('rules')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('approvals.manage')
  @ApiOperation({ summary: 'Create or update an approval rule' })
  async upsertRule(
    @Body(new ZodValidationPipe(upsertApprovalRuleSchema)) body: UpsertApprovalRuleInput,
  ) {
    return this.service.upsertRule(requireOrganizationId(), requireUserId(), body);
  }

  @Get('requests')
  @RequirePermission('approvals.read')
  @ApiOperation({ summary: 'List approval requests' })
  async listRequests(
    @Query(new ZodValidationPipe(listApprovalsSchema, 'query')) query: ListApprovalsInput,
  ) {
    return this.service.listRequests(requireOrganizationId(), query);
  }

  @Post('requests/:id/decide')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('approvals.manage')
  @ApiOperation({ summary: 'Approve or reject a pending approval request' })
  async decide(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(decideApprovalSchema)) body: DecideApprovalInput,
  ) {
    return this.service.decide(requireOrganizationId(), requireUserId(), id, body);
  }
}
