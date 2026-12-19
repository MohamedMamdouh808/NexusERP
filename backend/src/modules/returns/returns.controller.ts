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
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createSalesReturnSchema,
  listSalesReturnsSchema,
  salesReturnActionSchema,
  type CreateSalesReturnInput,
  type ListSalesReturnsInput,
  type SalesReturnActionInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { SalesModule } from '../../common/guards/sales-module.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ReturnsService } from './returns.service';

@ApiTags('Sales Returns')
@Controller('sales-returns')
@UseGuards(ModuleGuard)
export class ReturnsController {
  constructor(private readonly service: ReturnsService) {}

  @Get()
  @SalesModule()
  @RequirePermission('returns.read')
  @ApiOperation({ summary: 'List customer sales returns (RMA)' })
  async list(@Query(new ZodValidationPipe(listSalesReturnsSchema, 'query')) query: ListSalesReturnsInput) {
    return this.service.list(requireOrganizationId(), query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @SalesModule()
  @RequirePermission('returns.process')
  @ApiOperation({ summary: 'Create a sales return (optionally restocking & issuing credit note immediately)' })
  async create(@Body(new ZodValidationPipe(createSalesReturnSchema)) body: CreateSalesReturnInput) {
    return this.service.create(requireOrganizationId(), requireUserId(), body);
  }

  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @SalesModule()
  @RequirePermission('returns.process')
  @ApiOperation({ summary: 'Receive a draft sales return into stock (RETURN_IN movement)' })
  async receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(salesReturnActionSchema)) body: SalesReturnActionInput,
  ) {
    return this.service.receive(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @SalesModule()
  @RequirePermission('returns.process')
  @ApiOperation({ summary: 'Cancel a draft sales return' })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(salesReturnActionSchema)) body: SalesReturnActionInput,
  ) {
    return this.service.cancel(requireOrganizationId(), requireUserId(), id, body);
  }
}
