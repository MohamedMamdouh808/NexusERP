import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { AiActionStatus, AiActionType, AiProposedActionDto } from '@nexuserp/shared';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { ContactsService } from '../contacts/contacts.service';
import { ProductsService } from '../products/products.service';
import { SalesService } from '../sales/sales.service';
import { PurchasingService } from '../purchasing/purchasing.service';
import { InventoryService } from '../inventory/inventory.service';
import { AiToolsService } from './ai-tools.service';
import { createAdjustmentSchema } from '../inventory/dto/create-adjustment.dto';
import { createSalesOrderSchema } from '../sales/dto/create-sales-order.dto';
import { createPurchaseOrderSchema } from '../purchasing/dto/create-purchase-order.dto';

const ACTION_REQUIRED_PERMISSION: Record<AiActionType, string> = {
  create_contact: 'contacts.write',
  create_product: 'products.write',
  create_draft_sales_order: 'sales.write',
  create_draft_purchase_order: 'purchasing.write',
  create_stock_adjustment: 'inventory.adjust',
};

@Injectable()
export class AiActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: AiToolsService,
    private readonly contacts: ContactsService,
    private readonly products: ProductsService,
    private readonly sales: SalesService,
    private readonly purchasing: PurchasingService,
    private readonly inventory: InventoryService,
  ) {}

  toDto(row: {
    id: string;
    conversationId: string;
    messageId: string;
    actionType: string;
    summary: string;
    payload: unknown;
    status: string;
    resultEntityType: string | null;
    resultEntityId: string | null;
    resultPath: string | null;
    errorMessage: string | null;
    createdAt: Date;
    resolvedAt: Date | null;
  }): AiProposedActionDto {
    return {
      id: row.id,
      conversationId: row.conversationId,
      messageId: row.messageId,
      actionType: row.actionType as AiActionType,
      summary: row.summary,
      payload: (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<
        string,
        unknown
      >,
      status: row.status as AiActionStatus,
      resultEntityType: row.resultEntityType,
      resultEntityId: row.resultEntityId,
      resultPath: row.resultPath,
      errorMessage: row.errorMessage,
      createdAt: row.createdAt.toISOString(),
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    };
  }

  async confirmAction(
    organizationId: string,
    userId: string,
    actionId: string,
  ): Promise<AiProposedActionDto> {
    const action = await this.prisma.aiProposedAction.findFirst({
      where: { id: actionId, organizationId, userId },
    });
    if (!action) {
      throw new NotFoundException('Proposed action not found.');
    }
    if (action.status !== 'PENDING') {
      return this.toDto(action);
    }

    const actionType = action.actionType as AiActionType;
    const requiredPermission = ACTION_REQUIRED_PERMISSION[actionType];
    const access = await this.tools.resolveAccessContext(organizationId, userId);
    if (!requiredPermission || !access.permissions.has(requiredPermission)) {
      throw new ForbiddenException('You do not have permission to execute this proposed action.');
    }

    const payload = (action.payload ?? {}) as Record<string, unknown>;

    try {
      const outcome = await this.executeDomainAction(
        organizationId,
        userId,
        action.id,
        actionType,
        payload,
      );

      const updated = await this.prisma.aiProposedAction.update({
        where: { id: action.id },
        data: {
          status: 'CONFIRMED',
          resultEntityType: outcome.entityType,
          resultEntityId: outcome.entityId,
          resultPath: outcome.path,
          errorMessage: null,
          resolvedAt: new Date(),
        },
      });
      return this.toDto(updated);
    } catch (error) {
      const message =
        error instanceof Error ? error.message.slice(0, 950) : 'Action failed to execute.';
      const failed = await this.prisma.aiProposedAction.update({
        where: { id: action.id },
        data: {
          status: 'FAILED',
          errorMessage: message,
          resolvedAt: new Date(),
        },
      });
      return this.toDto(failed);
    }
  }

  async cancelAction(
    organizationId: string,
    userId: string,
    actionId: string,
  ): Promise<AiProposedActionDto> {
    const action = await this.prisma.aiProposedAction.findFirst({
      where: { id: actionId, organizationId, userId },
    });
    if (!action) {
      throw new NotFoundException('Proposed action not found.');
    }
    if (action.status !== 'PENDING') {
      return this.toDto(action);
    }

    const updated = await this.prisma.aiProposedAction.update({
      where: { id: action.id },
      data: { status: 'CANCELLED', resolvedAt: new Date() },
    });
    return this.toDto(updated);
  }

  private async executeDomainAction(
    organizationId: string,
    userId: string,
    actionId: string,
    actionType: AiActionType,
    payload: Record<string, unknown>,
  ): Promise<{ entityType: string; entityId: string; path: string }> {
    switch (actionType) {
      case 'create_contact': {
        const created = await this.contacts.create(organizationId, userId, {
          name: String(payload.name ?? ''),
          isCustomer: Boolean(payload.isCustomer),
          isSupplier: Boolean(payload.isSupplier),
          email: typeof payload.email === 'string' ? payload.email : undefined,
          phone: typeof payload.phone === 'string' ? payload.phone : undefined,
          city: typeof payload.city === 'string' ? payload.city : undefined,
          country: typeof payload.country === 'string' ? payload.country : undefined,
        });
        return { entityType: 'contact', entityId: created.id, path: `/contacts/${created.id}` };
      }

      case 'create_product': {
        const created = await this.products.create(organizationId, userId, {
          sku: String(payload.sku ?? ''),
          name: String(payload.name ?? ''),
          categoryId: String(payload.categoryId ?? ''),
          unitId: String(payload.unitId ?? ''),
          sellingPrice: String(payload.sellingPrice ?? '0'),
          purchasePrice: String(payload.purchasePrice ?? payload.costPrice ?? '0'),
          lowStockThreshold:
            typeof payload.lowStockThreshold === 'string' && payload.lowStockThreshold.trim()
              ? payload.lowStockThreshold.trim()
              : undefined,
        });
        return { entityType: 'product', entityId: created.id, path: `/products/${created.id}` };
      }

      case 'create_draft_sales_order': {
        const dto = createSalesOrderSchema.parse({
          customerId: payload.customerId,
          warehouseId: payload.warehouseId,
          orderDate: payload.orderDate,
          notes: typeof payload.notes === 'string' ? payload.notes : '',
          lines: Array.isArray(payload.lines) ? payload.lines : [],
        });
        const created = await this.sales.createOrder(organizationId, userId, dto);
        return { entityType: 'sales_order', entityId: created.id, path: `/sales/${created.id}` };
      }

      case 'create_draft_purchase_order': {
        const dto = createPurchaseOrderSchema.parse({
          supplierId: payload.supplierId,
          warehouseId: payload.warehouseId,
          orderDate: payload.orderDate,
          notes: typeof payload.notes === 'string' ? payload.notes : '',
          lines: Array.isArray(payload.lines) ? payload.lines : [],
        });
        const created = await this.purchasing.createOrder(organizationId, userId, dto);
        return {
          entityType: 'purchase_order',
          entityId: created.id,
          path: `/purchasing/${created.id}`,
        };
      }

      case 'create_stock_adjustment': {
        const dto = createAdjustmentSchema.parse({
          productId: payload.productId,
          warehouseId: payload.warehouseId,
          quantity: payload.quantity,
          reason: payload.reason,
          note: typeof payload.note === 'string' ? payload.note : undefined,
        });
        const created = await this.inventory.postAdjustment(
          organizationId,
          userId,
          `ai-action-${actionId}`,
          dto,
        );
        return {
          entityType: 'stock_movement',
          entityId: created.movement.id,
          path: '/inventory/movements',
        };
      }
    }
  }
}
