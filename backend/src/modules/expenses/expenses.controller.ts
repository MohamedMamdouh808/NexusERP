import {
  Body,
  Controller,
  Delete,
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
  createExpenseCategorySchema,
  createExpenseSchema,
  listExpensesSchema,
  pnlQuerySchema,
  type CreateExpenseCategoryInput,
  type CreateExpenseInput,
  type ListExpensesInput,
  type PnlQueryInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ExpensesService } from './expenses.service';

@ApiTags('Expenses & P&L')
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly service: ExpensesService) {}

  @Get('categories')
  @RequirePermission('expenses.read')
  @ApiOperation({ summary: 'List expense categories (seeds defaults on first read)' })
  async listCategories() {
    return { items: await this.service.listCategories(requireOrganizationId()) };
  }

  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('expenses.write')
  @ApiOperation({ summary: 'Create a custom expense category' })
  async createCategory(
    @Body(new ZodValidationPipe(createExpenseCategorySchema)) body: CreateExpenseCategoryInput,
  ) {
    return this.service.createCategory(requireOrganizationId(), body);
  }

  @Get('pnl')
  @RequirePermission('expenses.read')
  @ApiOperation({ summary: 'Compute Profit & Loss statement for a date range' })
  async getPnl(@Query(new ZodValidationPipe(pnlQuerySchema, 'query')) query: PnlQueryInput) {
    return this.service.getPnlReport(requireOrganizationId(), query);
  }

  @Get()
  @RequirePermission('expenses.read')
  @ApiOperation({ summary: 'List operating expenses' })
  async list(@Query(new ZodValidationPipe(listExpensesSchema, 'query')) query: ListExpensesInput) {
    return this.service.list(requireOrganizationId(), query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('expenses.write')
  @ApiOperation({ summary: 'Log an operating expense' })
  async create(@Body(new ZodValidationPipe(createExpenseSchema)) body: CreateExpenseInput) {
    return this.service.create(requireOrganizationId(), requireUserId(), body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('expenses.write')
  @ApiOperation({ summary: 'Delete an operating expense' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(requireOrganizationId(), requireUserId(), id);
  }
}
