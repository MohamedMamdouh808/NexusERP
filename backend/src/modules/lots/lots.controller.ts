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
import {
  consumeLotSchema,
  createLotSchema,
  toggleLotRecallSchema,
  type ConsumeLotInput,
  type CreateLotInput,
  type ToggleLotRecallInput,
} from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { ModuleGuard } from '../../common/guards/module.guard';
import { RequireModule } from '../../common/guards/require-module.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { LotsService } from './lots.service';

@Controller('lots')
@UseGuards(ModuleGuard)
@RequireModule('inventory')
export class LotsController {
  constructor(private readonly lots: LotsService) {}

  @Get()
  @RequirePermission('lots.read')
  async list(@Query('filter') filter?: 'all' | 'expiring' | 'recalled') {
    return { items: await this.lots.list(requireOrganizationId(), filter) };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('lots.write')
  async create(@Body(new ZodValidationPipe(createLotSchema)) body: CreateLotInput) {
    return this.lots.create(requireOrganizationId(), requireUserId(), body);
  }

  @Post(':id/consume')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('lots.write')
  async consume(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(consumeLotSchema)) body: ConsumeLotInput,
  ) {
    return this.lots.consume(requireOrganizationId(), requireUserId(), id, body);
  }

  @Post(':id/recall')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('lots.write')
  async toggleRecall(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(toggleLotRecallSchema)) body: ToggleLotRecallInput,
  ) {
    return this.lots.toggleRecall(requireOrganizationId(), requireUserId(), id, body);
  }
}
