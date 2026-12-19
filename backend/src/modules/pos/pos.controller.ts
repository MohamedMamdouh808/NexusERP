import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { createPosSaleSchema, type CreatePosSaleInput } from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { RequireModule } from '../../common/guards/require-module.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { PosService } from './pos.service';

@Controller('pos/sales')
@UseGuards(ModuleGuard)
@RequireModule('sales')
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Get()
  @RequirePermission('pos.read')
  async list() {
    return { items: await this.pos.list(requireOrganizationId()) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('pos.sell')
  async checkout(@Body(new ZodValidationPipe(createPosSaleSchema)) body: CreatePosSaleInput) {
    return this.pos.checkout(requireOrganizationId(), requireUserId(), body);
  }
}
