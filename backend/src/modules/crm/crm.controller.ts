import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  convertCrmLeadSchema,
  createCrmLeadSchema,
  updateCrmLeadStageSchema,
  type ConvertCrmLeadInput,
  type CreateCrmLeadInput,
  type UpdateCrmLeadStageInput,
} from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { CrmService } from './crm.service';

@Controller('crm/leads')
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Get()
  @RequirePermission('crm.read')
  async list() {
    return { items: await this.crm.list(requireOrganizationId()) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('crm.write')
  async create(@Body(new ZodValidationPipe(createCrmLeadSchema)) body: CreateCrmLeadInput) {
    return this.crm.create(requireOrganizationId(), requireUserId(), body);
  }

  @Post(':id/stage')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('crm.write')
  async updateStage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCrmLeadStageSchema)) body: UpdateCrmLeadStageInput,
  ) {
    return this.crm.updateStage(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/convert')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('crm.write')
  async convert(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(convertCrmLeadSchema)) body: ConvertCrmLeadInput,
  ) {
    return this.crm.convert(requireOrganizationId(), requireUserId(), id, body);
  }
}
