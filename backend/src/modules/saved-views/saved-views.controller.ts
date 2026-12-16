import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { Authenticated } from '../../common/decorators/require-permission.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { SavedViewsService } from './saved-views.service';

const createSchema = z
  .object({
    module: z.string().trim().min(1).max(100),
    name: z.string().trim().min(1).max(100),
    filters: z.unknown().optional(),
    sorting: z.unknown().optional(),
  })
  .strict();

const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    filters: z.unknown().optional(),
    sorting: z.unknown().optional(),
  })
  .strict();

@Controller('saved-views')
export class SavedViewsController {
  constructor(private readonly service: SavedViewsService) {}

  @Get()
  @Authenticated()
  async list(@Query('module') module?: string) {
    return this.service.list(requireOrganizationId(), requireUserId(), module);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Authenticated()
  async create(@Body(new ZodValidationPipe(createSchema)) body: z.infer<typeof createSchema>) {
    return this.service.create(requireOrganizationId(), requireUserId(), body);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateSchema)) body: z.infer<typeof updateSchema>,
  ) {
    return this.service.update(requireOrganizationId(), requireUserId(), id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @Authenticated()
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.delete(requireOrganizationId(), requireUserId(), id);
  }
}
