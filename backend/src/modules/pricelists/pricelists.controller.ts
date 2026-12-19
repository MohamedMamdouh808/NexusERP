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
import {
  assignContactPriceListSchema,
  createPriceListSchema,
  upsertPriceListItemSchema,
  type AssignContactPriceListInput,
  type CreatePriceListInput,
  type UpsertPriceListItemInput,
} from '@nexuserp/shared';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { requireOrganizationId, requireUserId } from '../../common/logging/request-context';
import { ZodValidationPipe } from '../../common/pipes/zod-validation-pipe';
import { PriceListsService } from './pricelists.service';

@Controller('price-lists')
export class PriceListsController {
  constructor(private readonly priceLists: PriceListsService) {}

  @Get()
  @RequirePermission('pricelists.read')
  async list() {
    return { items: await this.priceLists.list(requireOrganizationId()) };
  }

  @Get('contacts')
  @RequirePermission('pricelists.read')
  async listContacts() {
    return { items: await this.priceLists.listCustomersWithPriceList(requireOrganizationId()) };
  }

  @Get('resolve')
  @RequirePermission('pricelists.read')
  async resolve(
    @Query('productId', ParseUUIDPipe) productId: string,
    @Query('contactId') contactId?: string,
    @Query('quantity') quantity?: string,
  ) {
    return this.priceLists.resolvePrice(
      requireOrganizationId(),
      contactId && contactId.trim() ? contactId.trim() : null,
      productId,
      quantity,
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('pricelists.manage')
  async create(
    @Body(new ZodValidationPipe(createPriceListSchema)) body: CreatePriceListInput,
  ) {
    return this.priceLists.create(requireOrganizationId(), requireUserId(), body);
  }

  @Post(':id/items')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('pricelists.manage')
  async upsertItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(upsertPriceListItemSchema)) body: UpsertPriceListItemInput,
  ) {
    return this.priceLists.upsertItem(requireOrganizationId(), requireUserId(), id, body);
  }

  @Delete(':id/items/:itemId')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('pricelists.manage')
  async removeItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.priceLists.removeItem(requireOrganizationId(), id, itemId);
  }

  @Post('contacts/:contactId')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('pricelists.manage')
  async assignContact(
    @Param('contactId', ParseUUIDPipe) contactId: string,
    @Body(new ZodValidationPipe(assignContactPriceListSchema)) body: AssignContactPriceListInput,
  ) {
    return this.priceLists.assignContact(
      requireOrganizationId(),
      requireUserId(),
      contactId,
      body.priceListId,
    );
  }
}
