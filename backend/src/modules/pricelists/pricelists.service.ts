import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreatePriceListInput,
  type PriceListDto,
  type PriceListItemDto,
  type UpsertPriceListItemInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { TransactionService } from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class PriceListsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string): Promise<PriceListDto[]> {
    const rows = await this.prisma.priceList.findMany({
      where: { organizationId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: {
        items: {
          orderBy: [{ product: { name: 'asc' } }, { minQuantity: 'asc' }],
          include: {
            product: { select: { sku: true, name: true } },
          },
        },
      },
    });
    return rows.map((row) => this.toDto(row));
  }

  async listCustomersWithPriceList(organizationId: string) {
    const rows = await this.prisma.contact.findMany({
      where: { organizationId, isCustomer: true, isArchived: false },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        priceListId: true,
        priceList: { select: { name: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      priceListId: row.priceListId,
      priceListName: row.priceList?.name ?? null,
    }));
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreatePriceListInput,
  ): Promise<PriceListDto> {
    const name = input.name.trim();
    return this.transaction.runInTransaction(async (tx) => {
      const duplicate = await tx.priceList.findFirst({
        where: { organizationId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (duplicate) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'name', code: 'DUPLICATE', message: `Price list "${name}" already exists.` }],
          `A price list named "${name}" already exists.`,
        );
      }

      if (input.isDefault) {
        await tx.priceList.updateMany({
          where: { organizationId, isDefault: true },
          data: { isDefault: false },
        });
      }

      if (input.items.length > 0) {
        const productIds = [...new Set(input.items.map((item) => item.productId))];
        const found = await tx.product.count({
          where: { organizationId, id: { in: productIds } },
        });
        if (found !== productIds.length) {
          throw new NotFoundException('One or more products were not found in this organization.');
        }
      }

      const created = await tx.priceList.create({
        data: {
          organizationId,
          name,
          description: input.description.trim(),
          isDefault: input.isDefault,
          items: {
            create: input.items.map((item) => ({
              organizationId,
              productId: item.productId,
              minQuantity: new Prisma.Decimal(item.minQuantity),
              unitPrice: new Prisma.Decimal(item.unitPrice),
            })),
          },
        },
        include: {
          items: {
            orderBy: [{ product: { name: 'asc' } }, { minQuantity: 'asc' }],
            include: { product: { select: { sku: true, name: true } } },
          },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.priceListSaved,
        recordType: 'price_list',
        recordId: created.id,
        after: { name: created.name, isDefault: created.isDefault, itemCount: created.items.length },
      });

      return this.toDto(created);
    });
  }

  async upsertItem(
    organizationId: string,
    userId: string,
    priceListId: string,
    input: UpsertPriceListItemInput,
  ): Promise<PriceListItemDto> {
    const minQuantity = new Prisma.Decimal(input.minQuantity);
    const unitPrice = new Prisma.Decimal(input.unitPrice);

    return this.transaction.runInTransaction(async (tx) => {
      const list = await tx.priceList.findFirst({
        where: { organizationId, id: priceListId },
        select: { id: true },
      });
      if (!list) {
        throw new NotFoundException('Price list not found.');
      }

      const product = await tx.product.findFirst({
        where: { organizationId, id: input.productId },
        select: { id: true, sku: true, name: true },
      });
      if (!product) {
        throw new NotFoundException('Product not found in this organization.');
      }

      const existing = await tx.priceListItem.findFirst({
        where: { organizationId, priceListId, productId: input.productId, minQuantity },
        select: { id: true },
      });

      const saved = existing
        ? await tx.priceListItem.update({
            where: { id: existing.id },
            data: { unitPrice },
          })
        : await tx.priceListItem.create({
            data: {
              organizationId,
              priceListId,
              productId: input.productId,
              minQuantity,
              unitPrice,
            },
          });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.priceListSaved,
        recordType: 'price_list_item',
        recordId: saved.id,
        after: {
          priceListId,
          productId: input.productId,
          minQuantity: minQuantity.toString(),
          unitPrice: unitPrice.toString(),
        },
      });

      return {
        id: saved.id,
        productId: saved.productId,
        productSku: product.sku,
        productName: product.name,
        minQuantity: saved.minQuantity.toFixed(3).replace(/\.?0+$/, '') || '0',
        unitPrice: saved.unitPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      };
    });
  }

  async removeItem(organizationId: string, priceListId: string, itemId: string) {
    const item = await this.prisma.priceListItem.findFirst({
      where: { organizationId, priceListId, id: itemId },
      select: { id: true },
    });
    if (!item) {
      throw new NotFoundException('Price list item not found.');
    }
    await this.prisma.priceListItem.delete({ where: { id: item.id } });
    return { deleted: true, id: item.id };
  }

  async assignContact(
    organizationId: string,
    userId: string,
    contactId: string,
    priceListId: string | null,
  ) {
    return this.transaction.runInTransaction(async (tx) => {
      const contact = await tx.contact.findFirst({
        where: { organizationId, id: contactId },
        select: { id: true, name: true },
      });
      if (!contact) {
        throw new NotFoundException('Contact not found.');
      }

      if (priceListId) {
        const list = await tx.priceList.findFirst({
          where: { organizationId, id: priceListId },
          select: { id: true, name: true },
        });
        if (!list) {
          throw new NotFoundException('Price list not found.');
        }
      }

      await tx.contact.update({
        where: { id: contact.id },
        data: { priceListId },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.priceListSaved,
        recordType: 'contact_price_list',
        recordId: contact.id,
        after: { contactId: contact.id, priceListId },
      });

      return { contactId: contact.id, priceListId };
    });
  }

  /**
   * Resolves the best unit price for a (customer, product, quantity) tuple:
   *  1. Customer's assigned price list -> highest matching `minQuantity <= qty`
   *  2. Organization's default active price list -> highest matching `minQuantity <= qty`
   *  3. Fallback to product's base `sellingPrice`
   */
  async resolvePrice(
    organizationId: string,
    contactId: string | null | undefined,
    productId: string,
    quantityRaw: string | undefined,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { organizationId, id: productId },
      select: { id: true, sellingPrice: true },
    });
    if (!product) {
      throw new NotFoundException('Product not found.');
    }

    let qty = new Prisma.Decimal(1);
    if (quantityRaw && /^\d+(\.\d{1,3})?$/.test(quantityRaw.trim())) {
      const parsed = new Prisma.Decimal(quantityRaw.trim());
      if (parsed.gt(0)) qty = parsed;
    }

    let targetPriceListId: string | null = null;
    if (contactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { organizationId, id: contactId },
        select: { priceListId: true },
      });
      targetPriceListId = contact?.priceListId ?? null;
    }

    if (!targetPriceListId) {
      const defaultList = await this.prisma.priceList.findFirst({
        where: { organizationId, isDefault: true, isActive: true },
        select: { id: true },
      });
      targetPriceListId = defaultList?.id ?? null;
    }

    if (targetPriceListId) {
      const tier = await this.prisma.priceListItem.findFirst({
        where: {
          organizationId,
          priceListId: targetPriceListId,
          productId,
          minQuantity: { lte: qty },
        },
        orderBy: { minQuantity: 'desc' },
        include: { priceList: { select: { name: true } } },
      });

      if (tier) {
        return {
          productId,
          unitPrice: tier.unitPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
          source: 'PRICE_LIST' as const,
          priceListId: targetPriceListId,
          priceListName: tier.priceList.name,
          minQuantity: tier.minQuantity.toFixed(3).replace(/\.?0+$/, '') || '1',
        };
      }
    }

    return {
      productId,
      unitPrice: product.sellingPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      source: 'BASE_PRICE' as const,
      priceListId: null,
      priceListName: null,
      minQuantity: '1',
    };
  }

  private toDto(row: {
    id: string;
    name: string;
    description: string;
    isDefault: boolean;
    isActive: boolean;
    createdAt: Date;
    items: Array<{
      id: string;
      productId: string;
      minQuantity: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      product: { sku: string; name: string };
    }>;
  }): PriceListDto {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      isDefault: row.isDefault,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      items: row.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        productSku: item.product.sku,
        productName: item.product.name,
        minQuantity: item.minQuantity.toFixed(3).replace(/\.?0+$/, '') || '0',
        unitPrice: item.unitPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      })),
    };
  }
}
