import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  createBomSchema,
  createWorkOrderSchema,
  workOrderVersionSchema,
  type CreateBomInput,
  type CreateWorkOrderInput,
  type WorkOrderVersionInput,
} from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { RequireModule } from '../../common/guards/require-module.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { ManufacturingService } from './manufacturing.service';

@Controller('manufacturing')
@UseGuards(ModuleGuard)
@RequireModule('inventory')
export class ManufacturingController {
  constructor(private readonly mfg: ManufacturingService) {}

  @Get('boms')
  @RequirePermission('manufacturing.read')
  async listBoms() {
    return { items: await this.mfg.listBoms(requireOrganizationId()) };
  }

  @Post('boms')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('manufacturing.write')
  async createBom(@Body(new ZodValidationPipe(createBomSchema)) body: CreateBomInput) {
    return this.mfg.createBom(requireOrganizationId(), body);
  }

  @Get('work-orders')
  @RequirePermission('manufacturing.read')
  async listWorkOrders() {
    return { items: await this.mfg.listWorkOrders(requireOrganizationId()) };
  }

  @Post('work-orders')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('manufacturing.write')
  async createWorkOrder(
    @Body(new ZodValidationPipe(createWorkOrderSchema)) body: CreateWorkOrderInput,
  ) {
    return this.mfg.createWorkOrder(requireOrganizationId(), requireUserId(), body);
  }

  @Post('work-orders/:id/complete')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('manufacturing.write')
  async completeWorkOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(workOrderVersionSchema)) body: WorkOrderVersionInput,
  ) {
    return this.mfg.completeWorkOrder(requireOrganizationId(), requireUserId(), id, body);
  }
}
