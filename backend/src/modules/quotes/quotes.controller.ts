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
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createQuotationSchema,
  listQuotationsSchema,
  quotationStatusActionSchema,
  quotationVersionActionSchema,
  updateQuotationSchema,
  type CreateQuotationInput,
  type ListQuotationsInput,
  type QuotationStatusActionInput,
  type QuotationVersionActionInput,
  type UpdateQuotationInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { SalesModule } from '../../common/guards/sales-module.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { QuotesService } from './quotes.service';

@ApiTags('Quotations')
@Controller('quotes')
@UseGuards(ModuleGuard)
export class QuotesController {
  constructor(private readonly service: QuotesService) {}

  @Get()
  @SalesModule()
  @RequirePermission('quotes.read')
  @ApiOperation({ summary: 'List sales quotations' })
  async list(@Query(new ZodValidationPipe(listQuotationsSchema, 'query')) query: ListQuotationsInput) {
    return this.service.list(requireOrganizationId(), query);
  }

  @Get(':id')
  @SalesModule()
  @RequirePermission('quotes.read')
  @ApiOperation({ summary: 'Get quotation details' })
  async getById(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getById(requireOrganizationId(), id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @SalesModule()
  @RequirePermission('quotes.write')
  @ApiOperation({ summary: 'Create a sales quotation draft' })
  async create(@Body(new ZodValidationPipe(createQuotationSchema)) body: CreateQuotationInput) {
    return this.service.create(requireOrganizationId(), requireUserId(), body);
  }

  @Put(':id')
  @HttpCode(HttpStatus.OK)
  @SalesModule()
  @RequirePermission('quotes.write')
  @ApiOperation({ summary: 'Update a draft quotation' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateQuotationSchema)) body: UpdateQuotationInput,
  ) {
    return this.service.update(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @SalesModule()
  @RequirePermission('quotes.write')
  @ApiOperation({ summary: 'Send, accept or reject a quotation' })
  async changeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(quotationStatusActionSchema)) body: QuotationStatusActionInput,
  ) {
    return this.service.changeStatus(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/convert')
  @HttpCode(HttpStatus.OK)
  @SalesModule()
  @RequirePermission('quotes.convert')
  @ApiOperation({ summary: 'Convert a quotation into a draft sales order' })
  async convert(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(quotationVersionActionSchema)) body: QuotationVersionActionInput,
  ) {
    return this.service.convertToSalesOrder(requireOrganizationId(), requireUserId(), id, body);
  }
}
