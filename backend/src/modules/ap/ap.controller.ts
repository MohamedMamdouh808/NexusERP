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
  billVersionActionSchema,
  createSupplierBillSchema,
  createVendorPaymentSchema,
  listSupplierBillsSchema,
  listVendorPaymentsSchema,
  type BillVersionActionInput,
  type CreateSupplierBillInput,
  type CreateVendorPaymentInput,
  type ListSupplierBillsInput,
  type ListVendorPaymentsInput,
} from '@nexuserp/shared';

import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { RequireModule } from '../../common/guards/require-module.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ApService } from './ap.service';

@ApiTags('Accounts Payable')
@Controller('ap')
@UseGuards(ModuleGuard)
export class ApController {
  constructor(private readonly service: ApService) {}

  @Get('bills')
  @RequireModule('purchasing')
  @RequirePermission('bills.read')
  @ApiOperation({ summary: 'List supplier bills with 3-way match status' })
  async listBills(
    @Query(new ZodValidationPipe(listSupplierBillsSchema, 'query')) query: ListSupplierBillsInput,
  ) {
    return this.service.listBills(requireOrganizationId(), query);
  }

  @Get('aging')
  @RequireModule('purchasing')
  @RequirePermission('bills.read')
  @ApiOperation({ summary: 'Get Accounts Payable aging buckets' })
  async getAging() {
    return this.service.getApAging(requireOrganizationId());
  }

  @Get('bills/:id')
  @RequireModule('purchasing')
  @RequirePermission('bills.read')
  @ApiOperation({ summary: 'Get supplier bill detail with 3-way match discrepancies' })
  async getBill(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getBill(requireOrganizationId(), id);
  }

  @Post('bills')
  @HttpCode(HttpStatus.CREATED)
  @RequireModule('purchasing')
  @RequirePermission('bills.write')
  @ApiOperation({ summary: 'Create a supplier bill draft (auto-runs 3-way match when PO linked)' })
  async createBill(
    @Body(new ZodValidationPipe(createSupplierBillSchema)) body: CreateSupplierBillInput,
  ) {
    return this.service.createBill(requireOrganizationId(), requireUserId(), body);
  }

  @Post('bills/:id/post')
  @HttpCode(HttpStatus.OK)
  @RequireModule('purchasing')
  @RequirePermission('bills.write')
  @ApiOperation({ summary: 'Post a draft supplier bill' })
  async postBill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(billVersionActionSchema)) body: BillVersionActionInput,
  ) {
    return this.service.postBill(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post('bills/:id/void')
  @HttpCode(HttpStatus.OK)
  @RequireModule('purchasing')
  @RequirePermission('bills.write')
  @ApiOperation({ summary: 'Void an unpaid supplier bill' })
  async voidBill(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(billVersionActionSchema)) body: BillVersionActionInput,
  ) {
    return this.service.voidBill(requireOrganizationId(), requireUserId(), id, body);
  }

  @Get('payments')
  @RequireModule('purchasing')
  @RequirePermission('bills.read')
  @ApiOperation({ summary: 'List recorded vendor payments' })
  async listPayments(
    @Query(new ZodValidationPipe(listVendorPaymentsSchema, 'query')) query: ListVendorPaymentsInput,
  ) {
    return this.service.listVendorPayments(requireOrganizationId(), query);
  }

  @Post('payments')
  @HttpCode(HttpStatus.CREATED)
  @RequireModule('purchasing')
  @RequirePermission('bills.pay')
  @ApiOperation({ summary: 'Record a vendor payment against a posted supplier bill' })
  async recordPayment(
    @Body(new ZodValidationPipe(createVendorPaymentSchema)) body: CreateVendorPaymentInput,
  ) {
    return this.service.recordVendorPayment(requireOrganizationId(), requireUserId(), body);
  }
}
