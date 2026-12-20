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
import { upsertExchangeRateSchema, type UpsertExchangeRateInput } from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { CurrenciesService } from './currencies.service';

@Controller('currencies')
export class CurrenciesController {
  constructor(private readonly currencies: CurrenciesService) {}

  @Get('rates')
  @RequirePermission('currencies.read')
  async listRates() {
    return { items: await this.currencies.listRates(requireOrganizationId()) };
  }

  @Post('rates')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('currencies.manage')
  async upsertRate(
    @Body(new ZodValidationPipe(upsertExchangeRateSchema)) body: UpsertExchangeRateInput,
  ) {
    return this.currencies.upsertRate(requireOrganizationId(), requireUserId(), body);
  }

  @Delete('rates/:id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('currencies.manage')
  async removeRate(@Param('id', ParseUUIDPipe) id: string) {
    return this.currencies.removeRate(requireOrganizationId(), id);
  }

  @Get('convert')
  @RequirePermission('currencies.read')
  async convert(@Query('from') from: string, @Query('amount') amount: string) {
    return this.currencies.convert(requireOrganizationId(), from || 'USD', amount || '0');
  }
}
