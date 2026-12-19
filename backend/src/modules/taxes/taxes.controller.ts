import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createTaxRateSchema,
  toggleTaxRateSchema,
  updateTaxRateSchema,
  type CreateTaxRateInput,
  type ToggleTaxRateInput,
  type UpdateTaxRateInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { TaxesService } from './taxes.service';

@ApiTags('Taxes')
@Controller('taxes')
export class TaxesController {
  constructor(private readonly service: TaxesService) {}

  @Get()
  @RequirePermission('taxes.read')
  @ApiOperation({ summary: 'List organization tax rates' })
  async list(@Query('activeOnly') activeOnly?: string) {
    return {
      items: await this.service.list(requireOrganizationId(), activeOnly !== 'true'),
    };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('taxes.manage')
  @ApiOperation({ summary: 'Create a tax rate' })
  async create(@Body(new ZodValidationPipe(createTaxRateSchema)) body: CreateTaxRateInput) {
    return this.service.create(requireOrganizationId(), requireUserId(), body);
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('taxes.manage')
  @ApiOperation({ summary: 'Update a tax rate' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateTaxRateSchema)) body: UpdateTaxRateInput,
  ) {
    return this.service.update(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/toggle')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('taxes.manage')
  @ApiOperation({ summary: 'Activate or deactivate a tax rate' })
  async toggle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(toggleTaxRateSchema)) body: ToggleTaxRateInput,
  ) {
    return this.service.toggle(requireOrganizationId(), requireUserId(), id, body);
  }
}
