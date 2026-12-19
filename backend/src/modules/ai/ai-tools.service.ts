import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AiActionType, AiEntityLink } from '@nexuserp/shared';
import { PrismaService } from '../../platform/prisma/prisma.service';
import type { ProviderToolDefinition } from './ai-provider.service';

export interface AiAccessContext {
  readonly organizationId: string;
  readonly userId: string;
  readonly permissions: ReadonlySet<string>;
  readonly enabledModules: ReadonlySet<string>;
}

export interface PendingProposal {
  readonly actionType: AiActionType;
  readonly summary: string;
  readonly payload: Record<string, unknown>;
}

export interface ToolExecutionOutcome {
  readonly result: Record<string, unknown>;
  readonly links: readonly AiEntityLink[];
  readonly proposal?: PendingProposal;
}

interface ToolSpec {
  readonly definition: ProviderToolDefinition;
  readonly requiredPermission: string;
  readonly requiredModule?: string;
}

const TOOL_SPECS: readonly ToolSpec[] = [
  // ---- Read tools ----
  {
    requiredPermission: 'reports.read',
    requiredModule: 'reports',
    definition: {
      type: 'function',
      function: {
        name: 'get_kpi_summary',
        description:
          'Get live organization KPI snapshot: sales total, purchases total, payments received, outstanding receivables, open orders, and low-stock count.',
        parameters: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'products.read',
    definition: {
      type: 'function',
      function: {
        name: 'search_products',
        description: 'Search products by SKU, name, or barcode. Returns up to 10 products with prices and IDs.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional search text (SKU, name, barcode).' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'contacts.read',
    definition: {
      type: 'function',
      function: {
        name: 'search_contacts',
        description: 'Search customers and suppliers by name, code, or email.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional search text.' },
            role: { type: 'string', enum: ['customer', 'supplier', 'all'] },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'inventory.read',
    requiredModule: 'inventory',
    definition: {
      type: 'function',
      function: {
        name: 'get_stock_balances',
        description: 'Get current stock balances (on hand, reserved, available) across warehouses, or list warehouses.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional product SKU or name filter.' },
            lowStockOnly: { type: 'boolean', description: 'Return only products at or below reorder level.' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'invoices.read',
    requiredModule: 'invoicing',
    definition: {
      type: 'function',
      function: {
        name: 'list_invoices',
        description: 'List or search invoices (DRAFT, ISSUED, PARTIALLY_PAID, PAID, VOID) with totals and balances.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional invoice number or customer name.' },
            status: { type: 'string', description: 'Optional status filter.' },
            overdueOnly: { type: 'boolean', description: 'Return only overdue unpaid invoices.' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'sales.read',
    requiredModule: 'sales',
    definition: {
      type: 'function',
      function: {
        name: 'list_sales_orders',
        description: 'List or search sales orders with customer, status, date, and total.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional order number or customer name.' },
            status: { type: 'string', description: 'Optional status filter (DRAFT, CONFIRMED, SHIPPED, CANCELLED).' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'purchasing.read',
    requiredModule: 'purchasing',
    definition: {
      type: 'function',
      function: {
        name: 'list_purchase_orders',
        description: 'List or search purchase orders with supplier, status, date, and total.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional order number or supplier name.' },
            status: { type: 'string', description: 'Optional status filter (DRAFT, CONFIRMED, PARTIALLY_RECEIVED, RECEIVED, CANCELLED).' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'quotes.read',
    requiredModule: 'sales',
    definition: {
      type: 'function',
      function: {
        name: 'list_quotations',
        description: 'List or search sales quotations (estimates) with customer, status, validity date, and total.',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Optional quote number or customer name.' },
            status: { type: 'string', description: 'Optional status filter.' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'transfers.read',
    requiredModule: 'inventory',
    definition: {
      type: 'function',
      function: {
        name: 'list_transfers',
        description: 'List inter-warehouse stock transfers with source, destination, status, and lines.',
        parameters: {
          type: 'object',
          properties: {
            status: { type: 'string', description: 'Optional status filter (DRAFT, IN_TRANSIT, RECEIVED, CANCELLED).' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'credits.read',
    requiredModule: 'invoicing',
    definition: {
      type: 'function',
      function: {
        name: 'list_credit_notes',
        description: 'List customer credit notes linked to issued invoices.',
        parameters: {
          type: 'object',
          properties: {
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'taxes.read',
    definition: {
      type: 'function',
      function: {
        name: 'list_tax_rates',
        description: 'List configured organization tax rates (e.g. VAT 14%).',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
  },
  {
    requiredPermission: 'bills.read',
    requiredModule: 'purchasing',
    definition: {
      type: 'function',
      function: {
        name: 'list_supplier_bills',
        description: 'List Accounts Payable supplier bills and 3-way match status.',
        parameters: {
          type: 'object',
          properties: {
            status: { type: 'string', description: 'Optional filter: DRAFT, POSTED, PARTIALLY_PAID, PAID, VOID.' },
            limit: { type: 'number', description: 'Max rows (1-15, default 10).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'expenses.read',
    definition: {
      type: 'function',
      function: {
        name: 'get_pnl_summary',
        description: 'Get Profit & Loss summary (revenue, credits, expenses, net profit) for the current month or specified date range.',
        parameters: {
          type: 'object',
          properties: {
            from: { type: 'string', description: 'Start date YYYY-MM-DD (optional, defaults to start of current month).' },
            to: { type: 'string', description: 'End date YYYY-MM-DD (optional, defaults to today).' },
          },
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'approvals.read',
    definition: {
      type: 'function',
      function: {
        name: 'list_pending_approvals',
        description: 'List pending approval workflow requests awaiting a decision.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
  },
  // ---- Safe confirmation-gated write proposal tools ----
  {
    requiredPermission: 'contacts.write',
    definition: {
      type: 'function',
      function: {
        name: 'propose_create_contact',
        description:
          'Propose creating a new customer or supplier contact. Does NOT save immediately; shows a confirmation preview card to the user.',
        parameters: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Full name or company name.' },
            isCustomer: { type: 'boolean', description: 'True if customer.' },
            isSupplier: { type: 'boolean', description: 'True if supplier.' },
            email: { type: 'string', description: 'Optional email address.' },
            phone: { type: 'string', description: 'Optional phone number.' },
            city: { type: 'string', description: 'Optional city.' },
            country: { type: 'string', description: 'Optional country.' },
          },
          required: ['name'],
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'products.write',
    definition: {
      type: 'function',
      function: {
        name: 'propose_create_product',
        description:
          'Propose creating a new product. Does NOT save immediately; shows a confirmation preview card to the user.',
        parameters: {
          type: 'object',
          properties: {
            sku: { type: 'string', description: 'Unique product SKU.' },
            name: { type: 'string', description: 'Product display name.' },
            sellingPrice: { type: 'string', description: 'Decimal selling price string, e.g. "25.00".' },
            costPrice: { type: 'string', description: 'Decimal cost price string, e.g. "15.00".' },
            reorderLevel: { type: 'string', description: 'Optional decimal reorder level string, default "0".' },
            description: { type: 'string', description: 'Optional product description.' },
          },
          required: ['sku', 'name', 'sellingPrice', 'costPrice'],
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'sales.write',
    requiredModule: 'sales',
    definition: {
      type: 'function',
      function: {
        name: 'propose_draft_sales_order',
        description:
          'Propose creating a DRAFT sales order for a customer. Always search customer and products first to get accurate IDs. Does NOT save immediately; shows a confirmation preview card.',
        parameters: {
          type: 'object',
          properties: {
            customerId: { type: 'string', description: 'Customer contact UUID.' },
            warehouseId: { type: 'string', description: 'Optional warehouse UUID (defaults to default active warehouse).' },
            orderDate: { type: 'string', description: 'YYYY-MM-DD (defaults to today).' },
            notes: { type: 'string', description: 'Optional order notes.' },
            lines: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  productId: { type: 'string' },
                  quantity: { type: 'string', description: 'Positive decimal string, e.g. "2".' },
                  unitPrice: { type: 'string', description: 'Decimal price string, e.g. "30.00".' },
                },
                required: ['productId', 'quantity', 'unitPrice'],
              },
            },
          },
          required: ['customerId'],
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'purchasing.write',
    requiredModule: 'purchasing',
    definition: {
      type: 'function',
      function: {
        name: 'propose_draft_purchase_order',
        description:
          'Propose creating a DRAFT purchase order for a supplier. Always search supplier and products first. Does NOT save immediately; shows a confirmation preview card.',
        parameters: {
          type: 'object',
          properties: {
            supplierId: { type: 'string', description: 'Supplier contact UUID.' },
            warehouseId: { type: 'string', description: 'Optional warehouse UUID (defaults to default active warehouse).' },
            orderDate: { type: 'string', description: 'YYYY-MM-DD (defaults to today).' },
            notes: { type: 'string', description: 'Optional order notes.' },
            lines: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  productId: { type: 'string' },
                  quantity: { type: 'string', description: 'Positive decimal string.' },
                  unitCost: { type: 'string', description: 'Decimal cost string.' },
                },
                required: ['productId', 'quantity', 'unitCost'],
              },
            },
          },
          required: ['supplierId'],
          additionalProperties: false,
        },
      },
    },
  },
  {
    requiredPermission: 'inventory.adjust',
    requiredModule: 'inventory',
    definition: {
      type: 'function',
      function: {
        name: 'propose_stock_adjustment',
        description:
          'Propose a signed stock adjustment (positive to add stock, negative to reduce). Always look up product first. Does NOT execute immediately; shows a confirmation preview card.',
        parameters: {
          type: 'object',
          properties: {
            productId: { type: 'string', description: 'Product UUID.' },
            warehouseId: { type: 'string', description: 'Optional warehouse UUID (defaults to default active warehouse).' },
            quantity: { type: 'string', description: 'Non-zero signed decimal string, e.g. "5" or "-2".' },
            reason: {
              type: 'string',
              enum: ['DAMAGE', 'LOSS', 'FOUND', 'COUNT_CORRECTION', 'OTHER'],
            },
            note: { type: 'string', description: 'Note (required if reason is OTHER).' },
          },
          required: ['productId', 'quantity', 'reason'],
          additionalProperties: false,
        },
      },
    },
  },
];

@Injectable()
export class AiToolsService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveAccessContext(organizationId: string, userId: string): Promise<AiAccessContext> {
    const [membership, orgModules] = await Promise.all([
      this.prisma.membership.findFirst({
        where: { organizationId, userId, isActive: true },
        include: {
          roles: {
            include: {
              role: {
                include: {
                  permissions: {
                    include: { permission: { select: { code: true } } },
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.organizationModule.findMany({
        where: { organizationId },
        select: { moduleKey: true, enabled: true },
      }),
    ]);

    const permissions = new Set<string>();
    for (const mr of membership?.roles ?? []) {
      for (const rp of mr.role.permissions) {
        permissions.add(rp.permission.code);
      }
    }

    const disabledModules = new Set<string>();
    for (const mod of orgModules) {
      if (!mod.enabled) disabledModules.add(mod.moduleKey);
    }

    const allSwitchable = ['inventory', 'purchasing', 'sales', 'invoicing', 'reports'];
    const enabledModules = new Set<string>(
      allSwitchable.filter((key) => !disabledModules.has(key)),
    );

    return { organizationId, userId, permissions, enabledModules };
  }

  getAllowedToolDefinitions(ctx: AiAccessContext): ProviderToolDefinition[] {
    return TOOL_SPECS.filter((spec) => this.isAllowed(spec, ctx)).map((spec) => spec.definition);
  }

  private isAllowed(spec: ToolSpec, ctx: AiAccessContext): boolean {
    if (!ctx.permissions.has(spec.requiredPermission)) return false;
    if (spec.requiredModule && !ctx.enabledModules.has(spec.requiredModule)) return false;
    return true;
  }

  async executeTool(
    name: string,
    rawArgs: string,
    ctx: AiAccessContext,
  ): Promise<ToolExecutionOutcome> {
    const spec = TOOL_SPECS.find((s) => s.definition.function.name === name);
    if (!spec) {
      return { result: { error: `Unknown tool "${name}".` }, links: [] };
    }
    if (!this.isAllowed(spec, ctx)) {
      return {
        result: {
          error: `Permission denied: you do not have access to "${name}" (${spec.requiredPermission}).`,
        },
        links: [],
      };
    }

    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(rawArgs || '{}');
      if (parsed && typeof parsed === 'object') {
        args = parsed as Record<string, unknown>;
      }
    } catch {
      return { result: { error: 'Invalid JSON tool arguments.' }, links: [] };
    }

    switch (name) {
      case 'get_kpi_summary':
        return this.getKpiSummary(ctx);
      case 'search_products':
        return this.searchProducts(ctx, args);
      case 'search_contacts':
        return this.searchContacts(ctx, args);
      case 'get_stock_balances':
        return this.getStockBalances(ctx, args);
      case 'list_invoices':
        return this.listInvoices(ctx, args);
      case 'list_sales_orders':
        return this.listSalesOrders(ctx, args);
      case 'list_purchase_orders':
        return this.listPurchaseOrders(ctx, args);
      case 'list_quotations':
        return this.listQuotations(ctx, args);
      case 'list_transfers':
        return this.listTransfers(ctx, args);
      case 'list_credit_notes':
        return this.listCreditNotes(ctx, args);
      case 'list_tax_rates':
        return this.listTaxRates(ctx);
      case 'list_supplier_bills':
        return this.listSupplierBills(ctx, args);
      case 'get_pnl_summary':
        return this.getPnlSummary(ctx, args);
      case 'list_pending_approvals':
        return this.listPendingApprovals(ctx);
      case 'propose_create_contact':
        return this.proposeCreateContact(args);
      case 'propose_create_product':
        return this.proposeCreateProduct(ctx, args);
      case 'propose_draft_sales_order':
        return this.proposeDraftSalesOrder(ctx, args);
      case 'propose_draft_purchase_order':
        return this.proposeDraftPurchaseOrder(ctx, args);
      case 'propose_stock_adjustment':
        return this.proposeStockAdjustment(ctx, args);
      default:
        return { result: { error: `Unhandled tool "${name}".` }, links: [] };
    }
  }

  private clampLimit(raw: unknown): number {
    const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 10;
    return Math.max(1, Math.min(15, n));
  }

  private async getKpiSummary(ctx: AiAccessContext): Promise<ToolExecutionOutcome> {
    const orgId = ctx.organizationId;
    const [org, invoiceAgg, unpaidAgg, paymentAgg, soCount, poCount, productsCount, contactsCount] =
      await Promise.all([
        this.prisma.organization.findUnique({
          where: { id: orgId },
          select: { name: true, currencyCode: true },
        }),
        this.prisma.invoice.aggregate({
          where: { organizationId: orgId, status: { notIn: ['DRAFT', 'VOID'] } },
          _sum: { total: true },
          _count: { id: true },
        }),
        this.prisma.invoice.aggregate({
          where: { organizationId: orgId, status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
          _sum: { total: true },
          _count: true,
        }),
        this.prisma.payment.aggregate({
          where: { organizationId: orgId, reversal: null },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.salesOrder.count({ where: { organizationId: orgId } }),
        this.prisma.purchaseOrder.count({ where: { organizationId: orgId } }),
        this.prisma.product.count({ where: { organizationId: orgId, isArchived: false } }),
        this.prisma.contact.count({ where: { organizationId: orgId, isArchived: false } }),
      ]);

    return {
      result: {
        organization: org?.name ?? 'Organization',
        currency: org?.currencyCode ?? 'USD',
        invoicedTotal: invoiceAgg._sum.total?.toFixed(2) ?? '0.00',
        invoicesIssuedCount: invoiceAgg._count.id,
        openInvoicesTotal: unpaidAgg._sum.total?.toFixed(2) ?? '0.00',
        openInvoicesCount: unpaidAgg._count,
        paymentsReceivedTotal: paymentAgg._sum.amount?.toFixed(2) ?? '0.00',
        paymentsCount: paymentAgg._count,
        salesOrdersCount: soCount,
        purchaseOrdersCount: poCount,
        activeProductsCount: productsCount,
        activeContactsCount: contactsCount,
      },
      links: [{ label: 'Reports', path: '/reports', entityType: 'page' }],
    };
  }

  private async searchProducts(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const limit = this.clampLimit(args.limit);
    const items = await this.prisma.product.findMany({
      where: {
        organizationId: ctx.organizationId,
        isArchived: false,
        ...(query
          ? {
              OR: [
                { sku: { contains: query, mode: 'insensitive' } },
                { name: { contains: query, mode: 'insensitive' } },
                { barcode: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      take: limit,
      select: {
        id: true,
        sku: true,
        name: true,
        sellingPrice: true,
        purchasePrice: true,
        lowStockThreshold: true,
        category: { select: { name: true } },
        unit: { select: { abbreviation: true } },
      },
    });

    return {
      result: {
        count: items.length,
        products: items.map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          sellingPrice: p.sellingPrice.toFixed(2),
          purchasePrice: p.purchasePrice.toFixed(2),
          lowStockThreshold: p.lowStockThreshold?.toString() ?? '0',
          category: p.category.name,
          unit: p.unit.abbreviation,
        })),
      },
      links: items.slice(0, 5).map((p) => ({
        label: `${p.sku} — ${p.name}`,
        path: `/products/${p.id}`,
        entityType: 'product',
      })),
    };
  }

  private async searchContacts(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const role = typeof args.role === 'string' ? args.role : 'all';
    const limit = this.clampLimit(args.limit);

    const items = await this.prisma.contact.findMany({
      where: {
        organizationId: ctx.organizationId,
        isArchived: false,
        ...(role === 'customer' ? { isCustomer: true } : {}),
        ...(role === 'supplier' ? { isSupplier: true } : {}),
        ...(query
          ? {
              OR: [
                { name: { contains: query, mode: 'insensitive' } },
                { code: { contains: query, mode: 'insensitive' } },
                { email: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
      take: limit,
      select: {
        id: true,
        code: true,
        name: true,
        email: true,
        phone: true,
        isCustomer: true,
        isSupplier: true,
      },
    });

    return {
      result: { count: items.length, contacts: items },
      links: items.slice(0, 5).map((c) => ({
        label: `${c.code} — ${c.name}`,
        path: `/contacts/${c.id}`,
        entityType: 'contact',
      })),
    };
  }

  private async getStockBalances(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const lowStockOnly = args.lowStockOnly === true;
    const limit = this.clampLimit(args.limit);

    const [warehouses, balances] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { organizationId: ctx.organizationId, isActive: true },
        select: { id: true, name: true, isDefault: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.stockBalance.findMany({
        where: {
          organizationId: ctx.organizationId,
          ...(query
            ? {
                product: {
                  OR: [
                    { sku: { contains: query, mode: 'insensitive' } },
                    { name: { contains: query, mode: 'insensitive' } },
                  ],
                },
              }
            : {}),
        },
        include: {
          product: { select: { id: true, sku: true, name: true, lowStockThreshold: true } },
          warehouse: { select: { id: true, name: true } },
        },
        take: lowStockOnly ? 50 : limit,
      }),
    ]);

    const mapped = balances
      .map((b) => {
        const onHand = Number(b.onHand);
        const reserved = Number(b.reserved);
        const available = onHand - reserved;
        const threshold = b.product.lowStockThreshold ? Number(b.product.lowStockThreshold) : 0;
        return {
          productId: b.product.id,
          sku: b.product.sku,
          productName: b.product.name,
          warehouseId: b.warehouse.id,
          warehouseName: b.warehouse.name,
          onHand: b.onHand.toString(),
          reserved: b.reserved.toString(),
          available: available.toFixed(3).replace(/\.?0+$/, ''),
          lowStockThreshold: b.product.lowStockThreshold?.toString() ?? '0',
          isLowStock: threshold > 0 && available <= threshold,
        };
      })
      .filter((row) => (!lowStockOnly ? true : row.isLowStock))
      .slice(0, limit);

    return {
      result: { warehouses, count: mapped.length, balances: mapped },
      links: [
        { label: 'Inventory', path: '/inventory', entityType: 'page' },
        ...mapped.slice(0, 4).map((r) => ({
          label: `${r.sku} (${r.available} avail.)`,
          path: `/products/${r.productId}`,
          entityType: 'product',
        })),
      ],
    };
  }

  private async listInvoices(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const overdueOnly = args.overdueOnly === true;
    const limit = this.clampLimit(args.limit);
    const today = new Date();

    const items = await this.prisma.invoice.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(status ? { status } : {}),
        ...(overdueOnly
          ? {
              status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
              dueDate: { lt: today },
            }
          : {}),
        ...(query
          ? {
              OR: [
                { number: { contains: query, mode: 'insensitive' } },
                { customer: { name: { contains: query, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return {
      result: {
        count: items.length,
        invoices: items.map((inv) => ({
          id: inv.id,
          number: inv.number ?? 'DRAFT',
          customer: inv.customer.name,
          status: inv.status,
          issueDate: inv.issueDate ? inv.issueDate.toISOString().slice(0, 10) : null,
          dueDate: inv.dueDate ? inv.dueDate.toISOString().slice(0, 10) : null,
          total: inv.total.toFixed(2),
        })),
      },
      links: items.slice(0, 5).map((inv) => ({
        label: `${inv.number ?? 'Draft Invoice'} (${inv.customer.name})`,
        path: `/invoicing/${inv.id}`,
        entityType: 'invoice',
      })),
    };
  }

  private async listSalesOrders(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const limit = this.clampLimit(args.limit);

    const items = await this.prisma.salesOrder.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(status ? { status } : {}),
        ...(query
          ? {
              OR: [
                { number: { contains: query, mode: 'insensitive' } },
                { customer: { name: { contains: query, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return {
      result: {
        count: items.length,
        salesOrders: items.map((so) => ({
          id: so.id,
          number: so.number,
          customer: so.customer.name,
          status: so.status,
          orderDate: so.orderDate.toISOString().slice(0, 10),
          total: so.total.toFixed(2),
        })),
      },
      links: items.slice(0, 5).map((so) => ({
        label: `${so.number} (${so.customer.name})`,
        path: `/sales/${so.id}`,
        entityType: 'sales_order',
      })),
    };
  }

  private async listPurchaseOrders(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const limit = this.clampLimit(args.limit);

    const items = await this.prisma.purchaseOrder.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(status ? { status } : {}),
        ...(query
          ? {
              OR: [
                { number: { contains: query, mode: 'insensitive' } },
                { supplier: { name: { contains: query, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { supplier: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return {
      result: {
        count: items.length,
        purchaseOrders: items.map((po) => ({
          id: po.id,
          number: po.number,
          supplier: po.supplier.name,
          status: po.status,
          orderDate: po.orderDate.toISOString().slice(0, 10),
          total: po.total.toFixed(2),
        })),
      },
      links: items.slice(0, 5).map((po) => ({
        label: `${po.number} (${po.supplier.name})`,
        path: `/purchasing/${po.id}`,
        entityType: 'purchase_order',
      })),
    };
  }

  // ---- Write proposals (never mutate domain tables directly) ----

  private async listQuotations(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const limit = this.clampLimit(args.limit);
    const items = await this.prisma.quotation.findMany({
      where: {
        organizationId: ctx.organizationId,
        ...(status ? { status } : {}),
        ...(query
          ? {
              OR: [
                { number: { contains: query, mode: 'insensitive' } },
                { customer: { name: { contains: query, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { customer: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return {
      result: {
        count: items.length,
        quotations: items.map((q) => ({
          id: q.id,
          number: q.number,
          customer: q.customer.name,
          status: q.status,
          quoteDate: q.quoteDate.toISOString().slice(0, 10),
          validUntil: q.validUntil ? q.validUntil.toISOString().slice(0, 10) : null,
          total: q.total.toFixed(2),
        })),
      },
      links: items.slice(0, 5).map((q) => ({
        label: `${q.number} (${q.customer.name})`,
        path: `/sales/quotes/${q.id}`,
        entityType: 'quotation',
      })),
    };
  }

  private async listTransfers(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const limit = this.clampLimit(args.limit);
    const items = await this.prisma.stockTransfer.findMany({
      where: { organizationId: ctx.organizationId, ...(status ? { status } : {}) },
      include: {
        sourceWarehouse: { select: { name: true } },
        destinationWarehouse: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return {
      result: {
        count: items.length,
        transfers: items.map((tr) => ({
          number: tr.number,
          from: tr.sourceWarehouse.name,
          to: tr.destinationWarehouse.name,
          status: tr.status,
        })),
      },
      links: [{ label: 'Stock Transfers', path: '/inventory/transfers', entityType: 'page' }],
    };
  }

  private async listCreditNotes(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const limit = this.clampLimit(args.limit);
    const items = await this.prisma.creditNote.findMany({
      where: { organizationId: ctx.organizationId },
      include: { customer: { select: { name: true } }, invoice: { select: { number: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return {
      result: {
        count: items.length,
        creditNotes: items.map((c) => ({
          number: c.number,
          invoice: c.invoice.number,
          customer: c.customer.name,
          status: c.status,
          total: c.total.toFixed(2),
        })),
      },
      links: [{ label: 'Credit Notes', path: '/invoicing/credit-notes', entityType: 'page' }],
    };
  }

  private async listTaxRates(ctx: AiAccessContext): Promise<ToolExecutionOutcome> {
    const items = await this.prisma.taxRate.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    return {
      result: {
        count: items.length,
        taxRates: items.map((r) => ({
          id: r.id,
          code: r.code,
          name: r.name,
          ratePercent: r.rate.toString(),
          isDefault: r.isDefault,
        })),
      },
      links: [{ label: 'Tax Rates', path: '/settings/organization', entityType: 'page' }],
    };
  }

  private async listSupplierBills(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const status = typeof args.status === 'string' ? args.status.trim().toUpperCase() : '';
    const limit = this.clampLimit(args.limit);
    const items = await this.prisma.supplierBill.findMany({
      where: { organizationId: ctx.organizationId, ...(status ? { status } : {}) },
      include: { supplier: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return {
      result: {
        count: items.length,
        bills: items.map((b) => ({
          number: b.number,
          supplier: b.supplier.name,
          status: b.status,
          threeWayStatus: b.threeWayStatus,
          total: b.total.toFixed(2),
          balance: b.total.sub(b.paidAmount).toFixed(2),
          dueDate: b.dueDate.toISOString().slice(0, 10),
        })),
      },
      links: [{ label: 'Supplier Bills', path: '/purchasing/bills', entityType: 'page' }],
    };
  }

  private async getPnlSummary(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const now = new Date();
    const defaultFrom = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
    const defaultTo = now.toISOString().slice(0, 10);
    const from = typeof args.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.from) ? args.from : defaultFrom;
    const to = typeof args.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.to) ? args.to : defaultTo;
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    const toDate = new Date(`${to}T00:00:00.000Z`);

    const [invoices, credits, expenses] = await Promise.all([
      this.prisma.invoice.aggregate({
        where: {
          organizationId: ctx.organizationId,
          status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] },
          issueDate: { gte: fromDate, lte: toDate },
        },
        _sum: { total: true },
      }),
      this.prisma.creditNote.aggregate({
        where: {
          organizationId: ctx.organizationId,
          status: 'ISSUED',
          issueDate: { gte: fromDate, lte: toDate },
        },
        _sum: { total: true },
      }),
      this.prisma.expense.aggregate({
        where: {
          organizationId: ctx.organizationId,
          expenseDate: { gte: fromDate, lte: toDate },
        },
        _sum: { total: true },
      }),
    ]);

    const rev = invoices._sum.total ?? new Prisma.Decimal(0);
    const cr = credits._sum.total ?? new Prisma.Decimal(0);
    const exp = expenses._sum.total ?? new Prisma.Decimal(0);
    const netRev = rev.sub(cr);
    return {
      result: {
        from,
        to,
        grossRevenue: rev.toFixed(2),
        creditNotes: cr.toFixed(2),
        netRevenue: netRev.toFixed(2),
        operatingExpenses: exp.toFixed(2),
        netOperatingResult: netRev.sub(exp).toFixed(2),
      },
      links: [{ label: 'Financial Reports', path: '/reports', entityType: 'page' }],
    };
  }

  private async listPendingApprovals(ctx: AiAccessContext): Promise<ToolExecutionOutcome> {
    const items = await this.prisma.approvalRequest.findMany({
      where: { organizationId: ctx.organizationId, status: 'PENDING' },
      include: { rule: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });
    return {
      result: {
        count: items.length,
        requests: items.map((r) => ({
          id: r.id,
          entityNumber: r.entityNumber,
          entityType: r.entityType,
          ruleName: r.rule.name,
          requestedAmount: r.requestedAmount.toFixed(2),
        })),
      },
      links: [{ label: 'Approvals Inbox', path: '/approvals', entityType: 'page' }],
    };
  }

  private proposeCreateContact(args: Record<string, unknown>): ToolExecutionOutcome {
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    if (!name) {
      return { result: { error: 'Contact name is required.' }, links: [] };
    }
    const isCustomer = args.isCustomer === true || (args.isCustomer !== false && args.isSupplier !== true);
    const isSupplier = args.isSupplier === true;
    const roleLabel =
      isCustomer && isSupplier ? 'Customer & Supplier' : isSupplier ? 'Supplier' : 'Customer';

    const payload: Record<string, unknown> = {
      name,
      isCustomer,
      isSupplier,
      ...(typeof args.email === 'string' && args.email.trim() ? { email: args.email.trim() } : {}),
      ...(typeof args.phone === 'string' && args.phone.trim() ? { phone: args.phone.trim() } : {}),
      ...(typeof args.city === 'string' && args.city.trim() ? { city: args.city.trim() } : {}),
      ...(typeof args.country === 'string' && args.country.trim() ? { country: args.country.trim() } : {}),
    };

    const summary = `Create ${roleLabel}: ${name}${payload.email ? ` (${String(payload.email)})` : ''}`;
    return {
      result: { status: 'PROPOSED_FOR_CONFIRMATION', summary },
      links: [],
      proposal: { actionType: 'create_contact', summary, payload },
    };
  }

  private async proposeCreateProduct(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const sku = typeof args.sku === 'string' ? args.sku.trim() : '';
    const name = typeof args.name === 'string' ? args.name.trim() : '';
    const sellingPrice = typeof args.sellingPrice === 'string' ? args.sellingPrice.trim() : '0';
    const costPrice = typeof args.costPrice === 'string' ? args.costPrice.trim() : '0';
    const reorderLevel = typeof args.reorderLevel === 'string' ? args.reorderLevel.trim() : '0';

    if (!sku || !name) {
      return { result: { error: 'Product sku and name are required.' }, links: [] };
    }

    const [defaultCategory, defaultUnit] = await Promise.all([
      this.prisma.productCategory.findFirst({
        where: { organizationId: ctx.organizationId },
        orderBy: { name: 'asc' },
        select: { id: true, name: true },
      }),
      this.prisma.unitOfMeasure.findFirst({
        where: { organizationId: ctx.organizationId },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, abbreviation: true },
      }),
    ]);

    if (!defaultCategory || !defaultUnit) {
      return {
        result: {
          error: 'Create at least one product category and unit of measure first on the Products page.',
        },
        links: [{ label: 'Products', path: '/products/new', entityType: 'page' }],
      };
    }

    const payload: Record<string, unknown> = {
      sku,
      name,
      categoryId: defaultCategory.id,
      categoryName: defaultCategory.name,
      unitId: defaultUnit.id,
      unitName: defaultUnit.abbreviation,
      sellingPrice,
      purchasePrice: costPrice,
      lowStockThreshold: reorderLevel,
    };

    const summary = `Create product ${sku} — ${name} (Sell: ${sellingPrice}, Cost: ${costPrice})`;
    return {
      result: { status: 'PROPOSED_FOR_CONFIRMATION', summary },
      links: [],
      proposal: { actionType: 'create_product', summary, payload },
    };
  }

  private async resolveDefaultWarehouse(organizationId: string, warehouseId?: unknown) {
    if (typeof warehouseId === 'string' && warehouseId.trim()) {
      const found = await this.prisma.warehouse.findFirst({
        where: { organizationId, id: warehouseId.trim(), isActive: true },
        select: { id: true, name: true },
      });
      if (found) return found;
    }
    return this.prisma.warehouse.findFirst({
      where: { organizationId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true },
    });
  }

  private async proposeDraftSalesOrder(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const customerId = typeof args.customerId === 'string' ? args.customerId.trim() : '';
    const [customer, warehouse] = await Promise.all([
      customerId
        ? this.prisma.contact.findFirst({
            where: { organizationId: ctx.organizationId, id: customerId, isCustomer: true },
            select: { id: true, name: true },
          })
        : null,
      this.resolveDefaultWarehouse(ctx.organizationId, args.warehouseId),
    ]);

    if (!customer) return { result: { error: 'Valid customerId is required.' }, links: [] };
    if (!warehouse) return { result: { error: 'No active warehouse found in organization.' }, links: [] };

    const orderDate =
      typeof args.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.orderDate)
        ? args.orderDate
        : new Date().toISOString().slice(0, 10);
    const lines = Array.isArray(args.lines) ? args.lines : [];
    const payload: Record<string, unknown> = {
      customerId: customer.id,
      customerName: customer.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      orderDate,
      notes: typeof args.notes === 'string' ? args.notes.trim() : '',
      lines,
    };

    const summary = `Create DRAFT Sales Order for ${customer.name} (${lines.length} line${lines.length === 1 ? '' : 's'})`;
    return {
      result: { status: 'PROPOSED_FOR_CONFIRMATION', summary },
      links: [],
      proposal: { actionType: 'create_draft_sales_order', summary, payload },
    };
  }

  private async proposeDraftPurchaseOrder(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const supplierId = typeof args.supplierId === 'string' ? args.supplierId.trim() : '';
    const [supplier, warehouse] = await Promise.all([
      supplierId
        ? this.prisma.contact.findFirst({
            where: { organizationId: ctx.organizationId, id: supplierId, isSupplier: true },
            select: { id: true, name: true },
          })
        : null,
      this.resolveDefaultWarehouse(ctx.organizationId, args.warehouseId),
    ]);

    if (!supplier) return { result: { error: 'Valid supplierId is required.' }, links: [] };
    if (!warehouse) return { result: { error: 'No active warehouse found in organization.' }, links: [] };

    const orderDate =
      typeof args.orderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.orderDate)
        ? args.orderDate
        : new Date().toISOString().slice(0, 10);
    const lines = Array.isArray(args.lines) ? args.lines : [];
    const payload: Record<string, unknown> = {
      supplierId: supplier.id,
      supplierName: supplier.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      orderDate,
      notes: typeof args.notes === 'string' ? args.notes.trim() : '',
      lines,
    };

    const summary = `Create DRAFT Purchase Order for ${supplier.name} (${lines.length} line${lines.length === 1 ? '' : 's'})`;
    return {
      result: { status: 'PROPOSED_FOR_CONFIRMATION', summary },
      links: [],
      proposal: { actionType: 'create_draft_purchase_order', summary, payload },
    };
  }

  private async proposeStockAdjustment(
    ctx: AiAccessContext,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionOutcome> {
    const productId = typeof args.productId === 'string' ? args.productId.trim() : '';
    const quantity = typeof args.quantity === 'string' ? args.quantity.trim() : '';
    const reason = typeof args.reason === 'string' ? args.reason.trim() : 'COUNT_CORRECTION';

    const [product, warehouse] = await Promise.all([
      productId
        ? this.prisma.product.findFirst({
            where: { organizationId: ctx.organizationId, id: productId },
            select: { id: true, sku: true, name: true },
          })
        : null,
      this.resolveDefaultWarehouse(ctx.organizationId, args.warehouseId),
    ]);

    if (!product) return { result: { error: 'Valid productId is required.' }, links: [] };
    if (!warehouse) return { result: { error: 'No active warehouse found.' }, links: [] };
    if (!quantity || Number(quantity) === 0) {
      return { result: { error: 'Non-zero quantity string is required.' }, links: [] };
    }

    const payload: Record<string, unknown> = {
      productId: product.id,
      productSku: product.sku,
      productName: product.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      quantity,
      reason,
      ...(typeof args.note === 'string' && args.note.trim() ? { note: args.note.trim() } : {}),
    };

    const summary = `Adjust stock for ${product.sku} in ${warehouse.name} by ${quantity} (${reason})`;
    return {
      result: { status: 'PROPOSED_FOR_CONFIRMATION', summary },
      links: [],
      proposal: { actionType: 'create_stock_adjustment', summary, payload },
    };
  }
}
