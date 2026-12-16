import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TransactionService } from '../../platform/transaction/transaction.service';
import { InventoryService } from '../inventory/inventory.service';
import { LOW_STOCK_VIEW } from '../inventory/low-stock.rule';
import { ListStockMovementsDto } from '../inventory/dto/list-stock-movements.dto';

interface StockReconciliationDbRow {
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productName: string;
  unitOfMeasureId: string;
  unitOfMeasure: string;
  onHand: string;
  movementSum: string;
  reserved: string;
  reservationSum: string;
  onHandMismatch: boolean;
  reservedMismatch: boolean;
  reservedExceedsOnHand: boolean;
}

/**
 * The change between a figure and the same figure for the preceding period.
 *
 * Exact: the two decimal strings are subtracted as scaled integers, never as
 * JavaScript floats, so money keeps its two decimals. The change is null when
 * the previous figure is zero - there is no honest percentage or difference
 * to state against nothing.
 */
function changeOf(value: string, previousValue: string): string | null {
  const scale = Math.max(decimalScale(value), decimalScale(previousValue));
  const current = scaled(value, scale);
  const previous = scaled(previousValue, scale);
  if (previous === 0n) return null;
  const difference = current - previous;
  const negative = difference < 0n;
  const digits = (negative ? -difference : difference).toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  const fraction = scale > 0 ? `.${digits.slice(digits.length - scale)}` : '';
  return `${negative ? '-' : ''}${whole}${fraction}`;
}

function decimalScale(value: string): number {
  const dot = value.indexOf('.');
  return dot === -1 ? 0 : value.length - dot - 1;
}

function scaled(value: string, scale: number): bigint {
  const dot = value.indexOf('.');
  const whole = dot === -1 ? value : value.slice(0, dot);
  const fraction = dot === -1 ? '' : value.slice(dot + 1).padEnd(scale, '0').slice(0, scale);
  return BigInt(`${whole || '0'}${fraction}`);
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly transaction: TransactionService,
    private readonly inventory: InventoryService,
  ) {}

  // ---------- Stock on hand ----------
  async stockOnHand(organizationId: string, q: any) {
    const client = this.transaction.getClient();
    const search = q.search ? `%${String(q.search).replace(/[%_\\]/g, '\\$&')}%` : null;
    const warehouseId = q.warehouseId ? String(q.warehouseId) : null;
    const includeArchived = Boolean(q.includeArchived);
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const offset = (page - 1) * pageSize;
    const [rows, totalRows] = await Promise.all([
      client.$queryRaw<any[]>(Prisma.sql`
        SELECT
          sb."product_id"::text AS "productId",
          p."sku" AS "productSku",
          p."name" AS "productName",
          p."is_archived" AS "isArchived",
          sb."warehouse_id"::text AS "warehouseId",
          w."name" AS "warehouseName",
          p."unit_id"::text AS "unitOfMeasureId",
          u."abbreviation" AS "unitOfMeasure",
          sb."on_hand"::text AS "onHand",
          sb."reserved"::text AS "reserved",
          (sb."on_hand" - sb."reserved")::text AS "available"
        FROM "stock_balances" sb
        JOIN "products" p ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
        JOIN "warehouses" w ON w."organization_id" = sb."organization_id" AND w."id" = sb."warehouse_id"
        JOIN "units_of_measure" u ON u."organization_id" = sb."organization_id" AND u."id" = p."unit_id"
        WHERE sb."organization_id" = ${organizationId}::uuid
          AND (${warehouseId}::uuid IS NULL OR sb."warehouse_id" = ${warehouseId}::uuid)
          AND (${search}::text IS NULL OR p."sku" ILIKE ${search} OR p."name" ILIKE ${search})
          AND (${includeArchived}::boolean = true OR p."is_archived" = false OR sb."on_hand" <> 0 OR sb."reserved" <> 0)
        ORDER BY p."name" ASC, w."name" ASC
        LIMIT ${pageSize}::int OFFSET ${offset}::int
      `),
      client.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT count(*)::bigint AS "count"
        FROM "stock_balances" sb
        JOIN "products" p ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
        WHERE sb."organization_id" = ${organizationId}::uuid
          AND (${q.warehouseId}::uuid IS NULL OR sb."warehouse_id" = ${q.warehouseId}::uuid)
          AND (${search}::text IS NULL OR p."sku" ILIKE ${search} OR p."name" ILIKE ${search})
          AND (${q.includeArchived}::boolean = true OR p."is_archived" = false OR sb."on_hand" <> 0 OR sb."reserved" <> 0)
      `),
    ]);
    // totals: only when all rows share one unit of measure
    const units = new Set(rows.map((r: any) => r.unitOfMeasure));
    let totals: any;
    if (rows.length === 0) {
      totals = { onHand: '0.000', reserved: '0.000', available: '0.000' };
    } else if (units.size === 1) {
      const onHand = rows.reduce((a: number, r: any) => a + Number(r.onHand), 0);
      const reserved = rows.reduce((a: number, r: any) => a + Number(r.reserved), 0);
      const available = rows.reduce((a: number, r: any) => a + Number(r.available), 0);
      totals = { onHand: onHand.toFixed(3), reserved: reserved.toFixed(3), available: available.toFixed(3) };
    } else {
      totals = { rowCount: rows.length };
    }
    return { items: rows, total: Number(totalRows[0]?.count ?? 0), page: q.page, pageSize: q.pageSize, totals };
  }

  // ---------- Stock movements (delegate) ----------
  async stockMovements(organizationId: string, q: any) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const query: ListStockMovementsDto = {
      productId: q.productId,
      warehouseId: q.warehouseId,
      type: q.type,
      search: undefined,
      sortBy: q.sort === 'quantity' ? 'quantity' : q.sort === 'type' ? 'type' : 'createdAt',
      sortOrder: q.direction === 'asc' ? 'asc' : 'desc',
      startDate: q.start,
      endDate: q.end,
      page,
      pageSize,
    } as any;
    if (q.start && q.end && new Date(q.end) < new Date(q.start)) {
      throw new (require('../../common/errors/all-exceptions.filter').AppException)(
        require('@nexuserp/shared').ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'end', code: 'VALIDATION_ERROR', message: 'End date may not be before start date.' }],
      );
    }
    return this.inventory.listMovements(organizationId, query);
  }

  // ---------- Outstanding invoices ----------
  async outstandingInvoices(organizationId: string, q: any) {
    if (q.dueFrom && q.dueTo && new Date(q.dueTo) < new Date(q.dueFrom)) {
      throw new (require('../../common/errors/all-exceptions.filter').AppException)(
        require('@nexuserp/shared').ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'dueTo', code: 'VALIDATION_ERROR', message: 'End date may not be before start date.' }],
      );
    }
    const client = this.transaction.getClient();
    const search = q.search ? `%${String(q.search).replace(/[%_\\]/g, '\\$&')}%` : null;
    const overdueOnly = Boolean(q.overdueOnly);
    const dueFrom = q.dueFrom ? String(q.dueFrom) : null;
    const dueTo = q.dueTo ? String(q.dueTo) : null;
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
    const offset = (page - 1) * pageSize;
    const rows = await client.$queryRaw<
      Array<{
        items: any[];
        count: bigint;
        total: string;
        paid: string;
        balance: string;
        currentCount: number;
        currentBalance: string;
        d1_30Count: number;
        d1_30Balance: string;
        d31_60Count: number;
        d31_60Balance: string;
        d61_90Count: number;
        d61_90Balance: string;
        over90Count: number;
        over90Balance: string;
      }>
    >(Prisma.sql`
      WITH filtered AS (
        SELECT
          i."id"::text AS "invoiceId",
          i."number",
          c."id"::text AS "customerId",
          c."name" AS "customerName",
          i."issue_date"::text AS "issueDate",
          i."due_date"::text AS "dueDate",
          i."due_date" AS "_dueDate",
          i."total" AS "_total",
          ib."balance" AS "_balance",
          (CURRENT_DATE - i."due_date")::int AS "daysOverdue"
        FROM "invoices" i
        JOIN "invoice_balances" ib ON ib."organization_id" = i."organization_id" AND ib."invoice_id" = i."id"
        JOIN "contacts" c ON c."organization_id" = i."organization_id" AND c."id" = i."customer_id"
        WHERE i."organization_id" = ${organizationId}::uuid
          AND i."status" IN ('ISSUED','PARTIALLY_PAID')
          AND ib."balance" > 0
          AND (${search}::text IS NULL OR c."name" ILIKE ${search} OR i."number" ILIKE ${search})
          AND (${overdueOnly}::boolean = false OR i."due_date" < CURRENT_DATE)
          AND (${dueFrom}::date IS NULL OR i."due_date" >= ${dueFrom}::date)
          AND (${dueTo}::date IS NULL OR i."due_date" <= ${dueTo}::date)
      ),
      page_rows AS (
        SELECT
          "invoiceId",
          "number",
          "customerId",
          "customerName",
          "issueDate",
          "dueDate",
          "_total"::text AS "total",
          ("_total" - "_balance")::text AS "paid",
          "_balance"::text AS "balance",
          "daysOverdue"
        FROM filtered
        ORDER BY "_dueDate" ASC
        LIMIT ${pageSize}::int OFFSET ${offset}::int
      ),
      summary AS (
        SELECT
          COUNT(*)::bigint AS "count",
          COALESCE(SUM("_total"), 0)::text AS "total",
          COALESCE(SUM("_total" - "_balance"), 0)::text AS "paid",
          COALESCE(SUM("_balance"), 0)::text AS "balance",
          COUNT(*) FILTER (WHERE "_dueDate" >= CURRENT_DATE)::int AS "currentCount",
          COALESCE(SUM("_balance") FILTER (WHERE "_dueDate" >= CURRENT_DATE), 0)::text AS "currentBalance",
          COUNT(*) FILTER (WHERE "_dueDate" < CURRENT_DATE AND "_dueDate" >= CURRENT_DATE - 30)::int AS "d1_30Count",
          COALESCE(SUM("_balance") FILTER (WHERE "_dueDate" < CURRENT_DATE AND "_dueDate" >= CURRENT_DATE - 30), 0)::text AS "d1_30Balance",
          COUNT(*) FILTER (WHERE "_dueDate" < CURRENT_DATE - 30 AND "_dueDate" >= CURRENT_DATE - 60)::int AS "d31_60Count",
          COALESCE(SUM("_balance") FILTER (WHERE "_dueDate" < CURRENT_DATE - 30 AND "_dueDate" >= CURRENT_DATE - 60), 0)::text AS "d31_60Balance",
          COUNT(*) FILTER (WHERE "_dueDate" < CURRENT_DATE - 60 AND "_dueDate" >= CURRENT_DATE - 90)::int AS "d61_90Count",
          COALESCE(SUM("_balance") FILTER (WHERE "_dueDate" < CURRENT_DATE - 60 AND "_dueDate" >= CURRENT_DATE - 90), 0)::text AS "d61_90Balance",
          COUNT(*) FILTER (WHERE "_dueDate" < CURRENT_DATE - 90)::int AS "over90Count",
          COALESCE(SUM("_balance") FILTER (WHERE "_dueDate" < CURRENT_DATE - 90), 0)::text AS "over90Balance"
        FROM filtered
      )
      SELECT
        COALESCE((SELECT json_agg(p) FROM page_rows p), '[]'::json) AS "items",
        s.*
      FROM summary s
    `);
    const r = rows[0];
    return {
      items: r?.items ?? [],
      total: Number(r?.count ?? 0),
      page: q.page,
      pageSize: q.pageSize,
      totals: {
        total: r?.total ?? '0',
        paid: r?.paid ?? '0',
        balance: r?.balance ?? '0',
      },
      aging: {
        current: { count: r?.currentCount ?? 0, balance: r?.currentBalance ?? '0' },
        d1_30: { count: r?.d1_30Count ?? 0, balance: r?.d1_30Balance ?? '0' },
        d31_60: { count: r?.d31_60Count ?? 0, balance: r?.d31_60Balance ?? '0' },
        d61_90: { count: r?.d61_90Count ?? 0, balance: r?.d61_90Balance ?? '0' },
        over90: { count: r?.over90Count ?? 0, balance: r?.over90Balance ?? '0' },
      },
    };
  }

  // ---------- Document statuses ----------
  async documentStatuses(organizationId: string, q: any) {
    if (new Date(q.end) < new Date(q.start)) {
      throw new (require('../../common/errors/all-exceptions.filter').AppException)(
        require('@nexuserp/shared').ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'end', code: 'VALIDATION_ERROR', message: 'End date may not be before start date.' }],
      );
    }
    const client = this.transaction.getClient();
    // One set-based query for every document type (FR-019: reports ≤3 queries).
    const rows = await client.$queryRawUnsafe<
      Array<{ table: string; status: string | null; count: number; totalAmount: string }>
    >(`
      SELECT
        "table", status,
        count(*)::int AS "count",
        COALESCE(SUM(value), 0)::text AS "totalAmount"
      FROM (
        SELECT 'purchase_orders' AS "table", status, total AS value
        FROM "purchase_orders"
        WHERE "organization_id" = $1::uuid AND "created_at"::date BETWEEN $2::date AND $3::date
        UNION ALL
        SELECT 'sales_orders', status, total
        FROM "sales_orders"
        WHERE "organization_id" = $1::uuid AND "created_at"::date BETWEEN $2::date AND $3::date
        UNION ALL
        SELECT 'invoices', status, total
        FROM "invoices"
        WHERE "organization_id" = $1::uuid AND "created_at"::date BETWEEN $2::date AND $3::date
        UNION ALL
        SELECT 'payments',
               CASE WHEN EXISTS (SELECT 1 FROM "payment_reversals" pr WHERE pr."organization_id" = p."organization_id" AND pr."payment_id" = p."id") THEN 'REVERSED' ELSE 'RECORDED' END,
               p."amount"
        FROM "payments" p
        WHERE p."organization_id" = $1::uuid AND p."created_at"::date BETWEEN $2::date AND $3::date
        UNION ALL
        SELECT 'shipments', NULL, NULL FROM "shipments"
        WHERE "organization_id" = $1::uuid AND "created_at"::date BETWEEN $2::date AND $3::date
        UNION ALL
        SELECT 'goods_receipts', NULL, NULL FROM "goods_receipts"
        WHERE "organization_id" = $1::uuid AND "created_at"::date BETWEEN $2::date AND $3::date
      ) s
      GROUP BY "table", status
    `, organizationId, q.start, q.end);

    const byTable = (table: string): Record<string, { count: number; totalAmount: string }> => {
      const map: Record<string, { count: number; totalAmount: string }> = {};
      for (const row of rows) {
        if (row.table !== table || row.status === null) continue;
        map[row.status] = { count: row.count, totalAmount: row.totalAmount };
      }
      return map;
    };

    return {
      purchaseOrders: byTable('purchase_orders'),
      salesOrders: byTable('sales_orders'),
      invoices: byTable('invoices'),
      payments: byTable('payments'),
      shipments: rows.find((r) => r.table === 'shipments')?.count ?? 0,
      goodsReceipts: rows.find((r) => r.table === 'goods_receipts')?.count ?? 0,
      dateRange: { start: q.start, end: q.end },
    };
  }

  // ---------- Analytics (feature 016) ----------
  private granularity(start: string, end: string): 'day' | 'week' | 'month' {
    const days = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000) + 1;
    if (days <= 31) return 'day';
    if (days <= 120) return 'week';
    return 'month';
  }

  private bucketSource(start: string, end: string, granularity: 'day' | 'week' | 'month'): string {
    if (granularity === 'day') return `generate_series('${start}'::date, '${end}'::date, interval '1 day') AS g(bucket)`;
    if (granularity === 'week') return `generate_series('${start}'::date, '${end}'::date, interval '1 week') AS g(bucket)`;
    return `generate_series(date_trunc('month', '${start}'::date), date_trunc('month', '${end}'::date), interval '1 month') AS g(bucket)`;
  }

  private assertDates(q: any) {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!re.test(q.start) || !re.test(q.end)) throw new Error('Date must be YYYY-MM-DD');
    if (new Date(q.end) < new Date(q.start)) throw new Error('End date may not be before start date');
    const days = Math.round((new Date(q.end).getTime() - new Date(q.start).getTime()) / 86400000) + 1;
    if (days > 400) throw new Error('Range may not exceed 400 days');
  }

  async kpiSummary(organizationId: string, q: any) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const start = q.start, end = q.end;
    const prev = new Date(start); prev.setUTCDate(prev.getUTCDate() - 1);
    const days = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000) + 1;
    const prevStart = new Date(start); prevStart.setUTCDate(prevStart.getUTCDate() - days);
    const prevEnd = new Date(prev);
    const s = (d: Date) => d.toISOString().slice(0, 10);
    const from = s(new Date(start)), to = s(new Date(end));
    const prevFrom = s(prevStart), prevTo = s(prevEnd);

    // Single round trip: single-pass FILTER aggregates per table plus current receivables & stock health.
    const rows = await client.$queryRawUnsafe<Array<Record<string, any>>>(`
      WITH inv_stats AS (
        SELECT
          COALESCE(SUM(total) FILTER (WHERE issue_date BETWEEN $2::date AND $3::date), 0)::text AS "salesTotal",
          COUNT(*) FILTER (WHERE issue_date BETWEEN $2::date AND $3::date)::int AS "invoiceCount",
          COALESCE(SUM(total) FILTER (WHERE issue_date BETWEEN $4::date AND $5::date), 0)::text AS "salesPrevious",
          COUNT(*) FILTER (WHERE issue_date BETWEEN $4::date AND $5::date)::int AS "invoiceCountPrevious"
        FROM invoices
        WHERE organization_id = $1::uuid
          AND issue_date BETWEEN $4::date AND $3::date
          AND status IN ('ISSUED','PARTIALLY_PAID','PAID')
      ),
      po_stats AS (
        SELECT
          COALESCE(SUM(total) FILTER (WHERE order_date BETWEEN $2::date AND $3::date AND status IN ('CONFIRMED','PARTIALLY_RECEIVED','RECEIVED')), 0)::text AS "purchasesTotal",
          COUNT(*) FILTER (WHERE order_date BETWEEN $2::date AND $3::date AND status IN ('CONFIRMED','PARTIALLY_RECEIVED','RECEIVED'))::int AS "purchaseOrderCount",
          COALESCE(SUM(total) FILTER (WHERE order_date BETWEEN $4::date AND $5::date AND status IN ('CONFIRMED','PARTIALLY_RECEIVED','RECEIVED')), 0)::text AS "purchasesPrevious",
          COUNT(*) FILTER (WHERE order_date BETWEEN $4::date AND $5::date AND status IN ('CONFIRMED','PARTIALLY_RECEIVED','RECEIVED'))::int AS "purchaseOrderCountPrevious",
          COUNT(*) FILTER (WHERE created_at::date BETWEEN $2::date AND $3::date)::int AS "purchaseOrderCreatedCount",
          COUNT(*) FILTER (WHERE created_at::date BETWEEN $4::date AND $5::date)::int AS "purchaseOrderCreatedCountPrevious"
        FROM purchase_orders
        WHERE organization_id = $1::uuid
          AND (order_date BETWEEN $4::date AND $3::date OR created_at::date BETWEEN $4::date AND $3::date)
      ),
      pay_stats AS (
        SELECT
          COALESCE(SUM(p.amount) FILTER (WHERE p.payment_date BETWEEN $2::date AND $3::date), 0)::text AS "paymentsReceived",
          COALESCE(SUM(p.amount) FILTER (WHERE p.payment_date BETWEEN $4::date AND $5::date), 0)::text AS "paymentsPrevious"
        FROM payments p
        WHERE p.organization_id = $1::uuid
          AND p.payment_date BETWEEN $4::date AND $3::date
          AND NOT EXISTS (SELECT 1 FROM payment_reversals pr WHERE pr.organization_id = p.organization_id AND pr.payment_id = p.id)
      ),
      so_stats AS (
        SELECT
          COUNT(*) FILTER (WHERE created_at::date BETWEEN $2::date AND $3::date)::int AS "salesOrderCount",
          COUNT(*) FILTER (WHERE created_at::date BETWEEN $4::date AND $5::date)::int AS "salesOrderCountPrevious"
        FROM sales_orders
        WHERE organization_id = $1::uuid
          AND created_at::date BETWEEN $4::date AND $3::date
      ),
      rec AS (
        SELECT
          COALESCE(SUM(ib.balance), 0)::text AS "outstanding",
          COUNT(*) FILTER (WHERE ib.balance > 0)::int AS "outstandingInvoiceCount",
          COALESCE(SUM(ib.balance) FILTER (WHERE ib.is_overdue = true), 0)::text AS "overdue",
          COUNT(*) FILTER (WHERE ib.is_overdue = true)::int AS "overdueInvoiceCount"
        FROM invoice_balances ib
        JOIN invoices i ON i.organization_id = ib.organization_id AND i.id = ib.invoice_id
        WHERE ib.organization_id = $1::uuid AND i.status IN ('ISSUED','PARTIALLY_PAID') AND ib.balance > 0
      ),
      st AS (
        SELECT
          COUNT(*) FILTER (WHERE ls."status" = 'LOW_STOCK')::int AS "lowStockProductCount",
          COUNT(*) FILTER (WHERE ls."status" = 'OUT_OF_STOCK')::int AS "outOfStockProductCount"
        FROM "${LOW_STOCK_VIEW}" ls
        WHERE ls."organization_id" = $1::uuid
      ),
      cogs_stats AS (
        SELECT
          COALESCE(SUM(ROUND(il.quantity * prod.purchase_price, 2)), 0)::numeric(14,2) AS "estimatedCost"
        FROM invoice_lines il
        JOIN invoices i ON i.organization_id = il.organization_id AND i.id = il.invoice_id
        JOIN products prod ON prod.organization_id = il.organization_id AND prod.id = il.product_id
        WHERE il.organization_id = $1::uuid
          AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
          AND i.issue_date BETWEEN $2::date AND $3::date
      ),
      val_stats AS (
        SELECT
          COUNT(DISTINCT sb.product_id) FILTER (WHERE sb.on_hand > 0)::int AS "inventorySkuCount",
          COALESCE(SUM(ROUND(sb.on_hand * prod.purchase_price, 2)), 0)::numeric(14,2)::text AS "inventoryCostValue",
          COALESCE(SUM(ROUND(sb.on_hand * prod.selling_price, 2)), 0)::numeric(14,2)::text AS "inventoryRetailValue"
        FROM stock_balances sb
        JOIN products prod ON prod.organization_id = sb.organization_id AND prod.id = sb.product_id
        WHERE sb.organization_id = $1::uuid AND sb.on_hand > 0
      ),
      top_cust AS (
        SELECT
          c.id::text AS "topCustomerId",
          c.name AS "topCustomerName",
          COALESCE(SUM(i.total), 0)::numeric(14,2)::text AS "topCustomerRevenue"
        FROM invoices i
        JOIN contacts c ON c.organization_id = i.organization_id AND c.id = i.customer_id
        WHERE i.organization_id = $1::uuid
          AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
          AND i.issue_date BETWEEN $2::date AND $3::date
        GROUP BY c.id, c.name
        ORDER BY SUM(i.total) DESC
        LIMIT 1
      ),
      top_prod AS (
        SELECT
          prod.id::text AS "topProductId",
          prod.sku AS "topProductSku",
          prod.name AS "topProductName",
          COALESCE(SUM(il.line_total), 0)::numeric(14,2)::text AS "topProductRevenue"
        FROM invoice_lines il
        JOIN invoices i ON i.organization_id = il.organization_id AND i.id = il.invoice_id
        JOIN products prod ON prod.organization_id = il.organization_id AND prod.id = il.product_id
        WHERE il.organization_id = $1::uuid
          AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
          AND i.issue_date BETWEEN $2::date AND $3::date
        GROUP BY prod.id, prod.sku, prod.name
        ORDER BY SUM(il.line_total) DESC
        LIMIT 1
      )
      SELECT
        inv_stats.*,
        po_stats.*,
        pay_stats.*,
        so_stats.*,
        rec.*,
        st.*,
        cogs_stats."estimatedCost"::text AS "estimatedCost",
        ((inv_stats."salesTotal"::numeric) - cogs_stats."estimatedCost")::numeric(14,2)::text AS "estimatedGrossProfit",
        CASE WHEN inv_stats."salesTotal"::numeric > 0
          THEN ROUND((((inv_stats."salesTotal"::numeric) - cogs_stats."estimatedCost") / inv_stats."salesTotal"::numeric) * 100, 1)::text
          ELSE NULL
        END AS "grossMarginPercent",
        CASE WHEN inv_stats."salesTotal"::numeric > 0
          THEN ROUND(((pay_stats."paymentsReceived"::numeric) / inv_stats."salesTotal"::numeric) * 100, 1)::text
          ELSE NULL
        END AS "collectionRatePercent",
        val_stats.*,
        tc."topCustomerId",
        tc."topCustomerName",
        tc."topCustomerRevenue",
        tp."topProductId",
        tp."topProductSku",
        tp."topProductName",
        tp."topProductRevenue"
      FROM inv_stats
      CROSS JOIN po_stats
      CROSS JOIN pay_stats
      CROSS JOIN so_stats
      CROSS JOIN rec
      CROSS JOIN st
      CROSS JOIN cogs_stats
      CROSS JOIN val_stats
      LEFT JOIN top_cust tc ON true
      LEFT JOIN top_prod tp ON true
    `, organizationId, from, to, prevFrom, prevTo);

    const row = rows[0] ?? {};

    const money = (key: string, label: string, value: string, previousValue: string) => ({
      key,
      label,
      value,
      unit: 'money',
      previousValue,
      change: changeOf(value, previousValue),
    });
    const count = (key: string, label: string, value: number, previousValue: number) => ({
      key,
      label,
      value: String(value),
      unit: 'count',
      previousValue: String(previousValue),
      change: changeOf(String(value), String(previousValue)),
    });

    return {
      filters: { start: from, end: to },
      asOf: new Date().toISOString(),
      highlights: {
        estimatedCost: row.estimatedCost ?? '0.00',
        estimatedGrossProfit: row.estimatedGrossProfit ?? '0.00',
        grossMarginPercent: row.grossMarginPercent ?? null,
        collectionRatePercent: row.collectionRatePercent ?? null,
        inventorySkuCount: Number(row.inventorySkuCount ?? 0),
        inventoryCostValue: row.inventoryCostValue ?? '0.00',
        inventoryRetailValue: row.inventoryRetailValue ?? '0.00',
        topCustomer: row.topCustomerId
          ? {
              customerId: String(row.topCustomerId),
              customerName: String(row.topCustomerName),
              revenue: String(row.topCustomerRevenue ?? '0.00'),
            }
          : null,
        topProduct: row.topProductId
          ? {
              productId: String(row.topProductId),
              sku: String(row.topProductSku),
              productName: String(row.topProductName),
              revenue: String(row.topProductRevenue ?? '0.00'),
            }
          : null,
      },
      kpis: [
        money('salesTotal', 'Sales', row.salesTotal ?? '0', row.salesPrevious ?? '0'),
        count('invoiceCount', 'Invoices issued', row.invoiceCount ?? 0, row.invoiceCountPrevious ?? 0),
        money('purchasesTotal', 'Purchases', row.purchasesTotal ?? '0', row.purchasesPrevious ?? '0'),
        count('purchaseOrderCount', 'Purchase orders', row.purchaseOrderCount ?? 0, row.purchaseOrderCountPrevious ?? 0),
        money('paymentsReceived', 'Payments received', row.paymentsReceived ?? '0', row.paymentsPrevious ?? '0'),
        count('salesOrderCount', 'Sales orders created', row.salesOrderCount ?? 0, row.salesOrderCountPrevious ?? 0),
        count('purchaseOrderCreatedCount', 'Purchase orders created', row.purchaseOrderCreatedCount ?? 0, row.purchaseOrderCreatedCountPrevious ?? 0),
        count('lowStockProductCount', 'Products low stock', row.lowStockProductCount ?? 0, row.lowStockProductCount ?? 0),
        count('outOfStockProductCount', 'Products out of stock', row.outOfStockProductCount ?? 0, row.outOfStockProductCount ?? 0),
        { key: 'outstanding', label: 'Outstanding receivables', value: row.outstanding ?? '0', unit: 'money', asOf: 'today' },
        { key: 'outstandingInvoiceCount', label: 'Outstanding invoices', value: String(row.outstandingInvoiceCount ?? 0), unit: 'count', asOf: 'today' },
        { key: 'overdue', label: 'Overdue receivables', value: row.overdue ?? '0', unit: 'money', asOf: 'today' },
        { key: 'overdueInvoiceCount', label: 'Overdue invoices', value: String(row.overdueInvoiceCount ?? 0), unit: 'count', asOf: 'today' },
      ],
    };
  }

  async salesOverTime(organizationId: string, q: any) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const g = this.granularity(q.start, q.end);
    const rows = await client.$queryRawUnsafe(`
      SELECT g.bucket::text AS label, COALESCE(SUM(i.total),0)::text AS value, COUNT(i.id)::int AS count
      FROM ${this.bucketSource(q.start, q.end, g)}
      LEFT JOIN invoices i ON i.issue_date = g.bucket AND i.organization_id = $1::uuid AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
      GROUP BY g.bucket ORDER BY g.bucket
    `, organizationId);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), granularity: g, buckets: rows };
  }

  async purchasesOverTime(organizationId: string, q: any) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const g = this.granularity(q.start, q.end);
    const rows = await client.$queryRawUnsafe(`
      SELECT g.bucket::text AS label, COALESCE(SUM(p.total),0)::text AS value, COUNT(p.id)::int AS count
      FROM ${this.bucketSource(q.start, q.end, g)}
      LEFT JOIN purchase_orders p ON p.order_date = g.bucket AND p.organization_id = $1::uuid AND p.status IN ('CONFIRMED','PARTIALLY_RECEIVED','RECEIVED')
      GROUP BY g.bucket ORDER BY g.bucket
    `, organizationId);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), granularity: g, buckets: rows };
  }

  async paymentsReceivedOverTime(organizationId: string, q: any) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const g = this.granularity(q.start, q.end);
    const rows = await client.$queryRawUnsafe(`
      SELECT g.bucket::text AS label, COALESCE(SUM(p.amount),0)::text AS value, COUNT(p.id)::int AS count
      FROM ${this.bucketSource(q.start, q.end, g)}
      LEFT JOIN payments p ON p.payment_date = g.bucket AND p.organization_id = $1::uuid
        AND NOT EXISTS (SELECT 1 FROM payment_reversals pr WHERE pr.organization_id = p.organization_id AND pr.payment_id = p.id)
      GROUP BY g.bucket ORDER BY g.bucket
    `, organizationId);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), granularity: g, buckets: rows };
  }

  async topProducts(organizationId: string, q: any) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const rows = await client.$queryRawUnsafe(`
      SELECT l.product_id::text AS "productId", p.name AS "productName", p.sku,
             COALESCE(SUM(l.line_total),0)::text AS revenue, COALESCE(SUM(l.quantity),0)::text AS quantity, u.abbreviation AS unit
      FROM invoice_lines l
      JOIN invoices i ON i.organization_id = l.organization_id AND i.id = l.invoice_id
      JOIN products p ON p.organization_id = l.organization_id AND p.id = l.product_id
      LEFT JOIN units_of_measure u ON u.organization_id = p.organization_id AND u.id = p."unit_id"
      WHERE i.organization_id = $1::uuid AND i.issue_date BETWEEN $2::date AND $3::date AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
      GROUP BY l.product_id, p.name, p.sku, u.abbreviation ORDER BY COALESCE(SUM(l.line_total), 0) DESC LIMIT 10
    `, organizationId, q.start, q.end);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), rows };
  }

  async topCustomers(organizationId: string, q: any) {
    const client = this.transaction.getClient();
    const rows = await client.$queryRawUnsafe(`
      SELECT c.id::text AS "customerId", c.name AS "customerName", COALESCE(SUM(i.total),0)::text AS total
      FROM invoices i
      JOIN contacts c ON c.organization_id = i.organization_id AND c.id = i.customer_id
      WHERE i.organization_id = $1::uuid AND i.issue_date BETWEEN $2::date AND $3::date AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
      GROUP BY c.id, c.name ORDER BY COALESCE(SUM(i.total), 0) DESC LIMIT 10
    `, organizationId, q.start, q.end);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), rows };
  }

  /**
   * Revenue per product category over a date range, for the reports page's
   * "Sales by category" card. One set-based aggregation over the same
   * committed invoice window the other reports read (FR-019 budget: 1 query).
   */
  async salesByCategory(organizationId: string, q: { start: string; end: string }) {
    this.assertDates(q);
    const client = this.transaction.getClient();
    const rows = await client.$queryRawUnsafe(`
      SELECT pc.name AS "category",
             COALESCE(SUM(l.line_total), 0)::text AS "revenue",
             COALESCE(SUM(l.quantity), 0)::text AS "quantity"
      FROM invoice_lines l
      JOIN invoices i ON i.organization_id = l.organization_id AND i.id = l.invoice_id
      JOIN products p ON p.organization_id = l.organization_id AND p.id = l.product_id
      JOIN product_categories pc ON pc.organization_id = p.organization_id AND pc."id" = p."category_id"
      WHERE i.organization_id = $1::uuid
        AND i.issue_date BETWEEN $2::date AND $3::date
        AND i.status IN ('ISSUED','PARTIALLY_PAID','PAID')
      GROUP BY pc."id", pc.name
      ORDER BY COALESCE(SUM(l.line_total), 0) DESC
      LIMIT 10
    `, organizationId, q.start, q.end);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), rows };
  }

  async receivablesAging(organizationId: string) {
    const client = this.transaction.getClient();
    const aging = await client.$queryRaw<Array<Record<string, any>>>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE i."due_date" >= CURRENT_DATE)::int AS "currentCount",
        COALESCE(SUM(ib."balance") FILTER (WHERE i."due_date" >= CURRENT_DATE),0)::text AS "currentBalance",
        COUNT(*) FILTER (WHERE i."due_date" < CURRENT_DATE AND i."due_date" >= CURRENT_DATE - 30)::int AS "d1_30Count",
        COALESCE(SUM(ib."balance") FILTER (WHERE i."due_date" < CURRENT_DATE AND i."due_date" >= CURRENT_DATE - 30),0)::text AS "d1_30Balance",
        COUNT(*) FILTER (WHERE i."due_date" < CURRENT_DATE - 30 AND i."due_date" >= CURRENT_DATE - 60)::int AS "d31_60Count",
        COALESCE(SUM(ib."balance") FILTER (WHERE i."due_date" < CURRENT_DATE - 30 AND i."due_date" >= CURRENT_DATE - 60),0)::text AS "d31_60Balance",
        COUNT(*) FILTER (WHERE i."due_date" < CURRENT_DATE - 60 AND i."due_date" >= CURRENT_DATE - 90)::int AS "d61_90Count",
        COALESCE(SUM(ib."balance") FILTER (WHERE i."due_date" < CURRENT_DATE - 60 AND i."due_date" >= CURRENT_DATE - 90),0)::text AS "d61_90Balance",
        COUNT(*) FILTER (WHERE i."due_date" < CURRENT_DATE - 90)::int AS "over90Count",
        COALESCE(SUM(ib."balance") FILTER (WHERE i."due_date" < CURRENT_DATE - 90),0)::text AS "over90Balance"
      FROM "invoices" i
      JOIN "invoice_balances" ib ON ib."organization_id" = i."organization_id" AND ib."invoice_id" = i."id"
      WHERE i."organization_id" = ${organizationId}::uuid
        AND i."status" IN ('ISSUED','PARTIALLY_PAID')
        AND ib."balance" > 0
    `);
    const a = aging[0] ?? {};
    return {
      filters: { start: null, end: null },
      asOf: new Date().toISOString(),
      aging: {
        current: { count: a.currentCount ?? 0, balance: a.currentBalance ?? '0' },
        d1_30: { count: a.d1_30Count ?? 0, balance: a.d1_30Balance ?? '0' },
        d31_60: { count: a.d31_60Count ?? 0, balance: a.d31_60Balance ?? '0' },
        d61_90: { count: a.d61_90Count ?? 0, balance: a.d61_90Balance ?? '0' },
        over90: { count: a.over90Count ?? 0, balance: a.over90Balance ?? '0' },
      },
    };
  }

  async stockHealth(organizationId: string) {
    const client = this.transaction.getClient();
    // One pass: the counts come out of a FILTER-aggregate over the CTE, and the
    // low-stock list is the same CTE filtered and sorted in SQL, so no row is
    // read into memory just to decide whether it is low.
    const rows = await client.$queryRaw<
      Array<{
        outOfStock: number;
        lowStock: number;
        inStock: number;
        lowStockProducts: Array<{ id: string; name: string; sku: string; available: string; threshold: string | null }>;
      }>
    >`
      WITH sb AS (
        SELECT p.id, p.name, p.sku,
               (sb0.on_hand - sb0.reserved)::text AS available,
               p."low_stock_threshold"::text AS threshold
        FROM products p
        JOIN stock_balances sb0 ON sb0.organization_id = p.organization_id AND sb0.product_id = p.id
        WHERE p.organization_id = ${organizationId}::uuid AND p.is_archived = false
      ),
      agg AS (
        SELECT
          COUNT(*) FILTER (WHERE (sb.available)::numeric <= 0)::int AS "outOfStock",
          COUNT(*) FILTER (
            WHERE (sb.available)::numeric > 0
              AND sb.threshold IS NOT NULL
              AND (sb.available)::numeric <= (sb.threshold)::numeric
          )::int AS "lowStock",
          COUNT(*) FILTER (
            WHERE (sb.available)::numeric > 0
              AND (sb.threshold IS NULL OR (sb.available)::numeric > (sb.threshold)::numeric)
          )::int AS "inStock"
        FROM sb
      ),
      low AS (
        SELECT id, name, sku, available, threshold
        FROM sb
        WHERE (available)::numeric > 0
          AND threshold IS NOT NULL
          AND (available)::numeric <= (threshold)::numeric
        ORDER BY (available)::numeric ASC
        LIMIT 10
      )
      SELECT a."outOfStock", a."lowStock", a."inStock",
             COALESCE((SELECT json_agg(l) FROM low l), '[]'::json) AS "lowStockProducts"
      FROM agg a
    `;
    const r = rows[0] ?? { outOfStock: 0, lowStock: 0, inStock: 0, lowStockProducts: [] };
    return {
      asOf: new Date().toISOString(),
      inStock: Number(r.inStock ?? 0),
      lowStock: Number(r.lowStock ?? 0),
      outOfStock: Number(r.outOfStock ?? 0),
      lowStockProducts: (r.lowStockProducts ?? []) as Array<{
        id: string;
        name: string;
        sku: string;
        available: string;
        threshold: string | null;
      }>,
    };
  }

  async stockMovementsOverTime(organizationId: string, q: any) {
    const client = this.transaction.getClient();
    const g = this.granularity(q.start, q.end);
    const rows = await client.$queryRawUnsafe(`
      SELECT g.bucket::text AS label,
             COUNT(*) FILTER (WHERE m.type IN ('RECEIPT','goods_receipt'))::int AS "receiptCount",
             COUNT(*) FILTER (WHERE m.type IN ('ISSUE','SHIPMENT'))::int AS "shipmentCount",
             COUNT(*) FILTER (WHERE m.type = 'ADJUSTMENT')::int AS "adjustmentCount"
      FROM ${this.bucketSource(q.start, q.end, g)}
      LEFT JOIN stock_movements m ON m.created_at::date = g.bucket AND m.organization_id = $1::uuid
      GROUP BY g.bucket ORDER BY g.bucket
    `, organizationId);
    return { filters: { start: q.start, end: q.end }, asOf: new Date().toISOString(), granularity: g, buckets: rows };
  }

  // ---------- Stock reconciliation ----------
  async stockReconciliation(organizationId: string) {
    const client = this.transaction.getClient();
    const rows = (await client.$queryRaw(Prisma.sql`
      WITH mov AS (
        SELECT "organization_id", "warehouse_id", "product_id",
               COALESCE(SUM("quantity_delta"),0) AS "movementSum"
        FROM "stock_movements"
        WHERE "organization_id" = ${organizationId}::uuid
        GROUP BY "organization_id", "warehouse_id", "product_id"
      ),
      res AS (
        SELECT "organization_id", "warehouse_id", "product_id",
               COALESCE(SUM("quantity"),0) AS "reservationSum"
        FROM "stock_reservations"
        WHERE "organization_id" = ${organizationId}::uuid AND "status" = 'ACTIVE'
        GROUP BY "organization_id", "warehouse_id", "product_id"
      )
      SELECT
        sb."warehouse_id"::text AS "warehouseId",
        w."name" AS "warehouseName",
        sb."product_id"::text AS "productId",
        p."name" AS "productName",
        p."unit_id"::text AS "unitOfMeasureId",
        u."abbreviation" AS "unitOfMeasure",
        sb."on_hand"::text AS "onHand",
        COALESCE(mov."movementSum",0)::text AS "movementSum",
        sb."reserved"::text AS "reserved",
        COALESCE(res."reservationSum",0)::text AS "reservationSum",
        sb."on_hand" <> COALESCE(mov."movementSum", 0) AS "onHandMismatch",
        sb."reserved" <> COALESCE(res."reservationSum", 0) AS "reservedMismatch",
        sb."reserved" > sb."on_hand" AS "reservedExceedsOnHand"
      FROM "stock_balances" sb
      JOIN "products" p ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
      JOIN "warehouses" w ON w."organization_id" = sb."organization_id" AND w."id" = sb."warehouse_id"
      JOIN "units_of_measure" u ON u."organization_id" = sb."organization_id" AND u."id" = p."unit_id"
      LEFT JOIN mov ON mov."organization_id" = sb."organization_id" AND mov."warehouse_id" = sb."warehouse_id" AND mov."product_id" = sb."product_id"
      LEFT JOIN res ON res."organization_id" = sb."organization_id" AND res."warehouse_id" = sb."warehouse_id" AND res."product_id" = sb."product_id"
      WHERE sb."organization_id" = ${organizationId}::uuid
        AND (
          sb."on_hand" <> COALESCE(mov."movementSum", 0)
          OR sb."reserved" <> COALESCE(res."reservationSum", 0)
          OR sb."reserved" > sb."on_hand"
        )
    `)) as StockReconciliationDbRow[];
    const items = rows.map(({ onHandMismatch, reservedMismatch, reservedExceedsOnHand, ...row }) => {
      const kinds: string[] = [];
      // Let PostgreSQL compare exact NUMERIC values; converting quantities to
      // JavaScript numbers or comparing their formatted strings can be lossy.
      if (onHandMismatch) kinds.push('onHandMismatch');
      if (reservedMismatch) kinds.push('reservedMismatch');
      if (reservedExceedsOnHand) kinds.push('reservedExceedsOnHand');
      return { ...row, kinds };
    });
    return { items, total: items.length, checkedAt: new Date().toISOString() };
  }

  // ---------- Operational financial & profitability summary ----------
  async financialSummary(organizationId: string, q: { start: string; end: string }) {
    const client = this.transaction.getClient();
    const startDate = new Date(q.start);
    const endDate = new Date(q.end);
    const spanMs = Math.max(86_400_000, endDate.getTime() - startDate.getTime() + 86_400_000);
    const prevEnd = new Date(startDate.getTime() - 86_400_000).toISOString().slice(0, 10);
    const prevStart = new Date(startDate.getTime() - spanMs).toISOString().slice(0, 10);

    const [summaryRows, productRows, categoryRows] = await Promise.all([
      client.$queryRaw<
        Array<{
          invoicedRevenue: string;
          prevInvoicedRevenue: string;
          cashCollected: string;
          prevCashCollected: string;
          purchasingSpend: string;
          prevPurchasingSpend: string;
          estimatedCost: string;
          prevEstimatedCost: string;
          estimatedGrossProfit: string;
          prevEstimatedGrossProfit: string;
          grossMarginPercent: string | null;
          collectionRatePercent: string | null;
        }>
      >(Prisma.sql`
        WITH cur_rev AS (
          SELECT COALESCE(SUM(i."total"), 0)::numeric(14,2) AS val
          FROM "invoices" i
          WHERE i."organization_id" = ${organizationId}::uuid
            AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
            AND i."issue_date" BETWEEN ${q.start}::date AND ${q.end}::date
        ),
        prev_rev AS (
          SELECT COALESCE(SUM(i."total"), 0)::numeric(14,2) AS val
          FROM "invoices" i
          WHERE i."organization_id" = ${organizationId}::uuid
            AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
            AND i."issue_date" BETWEEN ${prevStart}::date AND ${prevEnd}::date
        ),
        cur_cash AS (
          SELECT COALESCE(SUM(p."amount"), 0)::numeric(14,2) AS val
          FROM "payments" p
          LEFT JOIN "payment_reversals" pr
            ON pr."organization_id" = p."organization_id" AND pr."payment_id" = p."id"
          WHERE p."organization_id" = ${organizationId}::uuid
            AND pr."id" IS NULL
            AND p."payment_date" BETWEEN ${q.start}::date AND ${q.end}::date
        ),
        prev_cash AS (
          SELECT COALESCE(SUM(p."amount"), 0)::numeric(14,2) AS val
          FROM "payments" p
          LEFT JOIN "payment_reversals" pr
            ON pr."organization_id" = p."organization_id" AND pr."payment_id" = p."id"
          WHERE p."organization_id" = ${organizationId}::uuid
            AND pr."id" IS NULL
            AND p."payment_date" BETWEEN ${prevStart}::date AND ${prevEnd}::date
        ),
        cur_po AS (
          SELECT COALESCE(SUM(po."total"), 0)::numeric(14,2) AS val
          FROM "purchase_orders" po
          WHERE po."organization_id" = ${organizationId}::uuid
            AND po."status" IN ('CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED')
            AND po."order_date" BETWEEN ${q.start}::date AND ${q.end}::date
        ),
        prev_po AS (
          SELECT COALESCE(SUM(po."total"), 0)::numeric(14,2) AS val
          FROM "purchase_orders" po
          WHERE po."organization_id" = ${organizationId}::uuid
            AND po."status" IN ('CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED')
            AND po."order_date" BETWEEN ${prevStart}::date AND ${prevEnd}::date
        ),
        cur_cogs AS (
          SELECT COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)::numeric(14,2) AS val
          FROM "invoice_lines" il
          JOIN "invoices" i
            ON i."organization_id" = il."organization_id" AND i."id" = il."invoice_id"
          JOIN "products" prod
            ON prod."organization_id" = il."organization_id" AND prod."id" = il."product_id"
          WHERE il."organization_id" = ${organizationId}::uuid
            AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
            AND i."issue_date" BETWEEN ${q.start}::date AND ${q.end}::date
        ),
        prev_cogs AS (
          SELECT COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)::numeric(14,2) AS val
          FROM "invoice_lines" il
          JOIN "invoices" i
            ON i."organization_id" = il."organization_id" AND i."id" = il."invoice_id"
          JOIN "products" prod
            ON prod."organization_id" = il."organization_id" AND prod."id" = il."product_id"
          WHERE il."organization_id" = ${organizationId}::uuid
            AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
            AND i."issue_date" BETWEEN ${prevStart}::date AND ${prevEnd}::date
        )
        SELECT
          cur_rev.val::text AS "invoicedRevenue",
          prev_rev.val::text AS "prevInvoicedRevenue",
          cur_cash.val::text AS "cashCollected",
          prev_cash.val::text AS "prevCashCollected",
          cur_po.val::text AS "purchasingSpend",
          prev_po.val::text AS "prevPurchasingSpend",
          cur_cogs.val::text AS "estimatedCost",
          prev_cogs.val::text AS "prevEstimatedCost",
          (cur_rev.val - cur_cogs.val)::numeric(14,2)::text AS "estimatedGrossProfit",
          (prev_rev.val - prev_cogs.val)::numeric(14,2)::text AS "prevEstimatedGrossProfit",
          CASE WHEN cur_rev.val > 0
            THEN ROUND(((cur_rev.val - cur_cogs.val) / cur_rev.val) * 100, 1)::text
            ELSE NULL
          END AS "grossMarginPercent",
          CASE WHEN cur_rev.val > 0
            THEN ROUND((cur_cash.val / cur_rev.val) * 100, 1)::text
            ELSE NULL
          END AS "collectionRatePercent"
        FROM cur_rev, prev_rev, cur_cash, prev_cash, cur_po, prev_po, cur_cogs, prev_cogs
      `),
      client.$queryRaw<
        Array<{
          productId: string;
          sku: string;
          productName: string;
          categoryName: string;
          unitsSold: string;
          revenue: string;
          estimatedCost: string;
          estimatedProfit: string;
          marginPercent: string | null;
        }>
      >(Prisma.sql`
        SELECT
          prod."id"::text AS "productId",
          prod."sku" AS "sku",
          prod."name" AS "productName",
          cat."name" AS "categoryName",
          COALESCE(SUM(il."quantity"), 0)::numeric(14,3)::text AS "unitsSold",
          COALESCE(SUM(il."line_total"), 0)::numeric(14,2)::text AS "revenue",
          COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)::numeric(14,2)::text AS "estimatedCost",
          (COALESCE(SUM(il."line_total"), 0) - COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0))::numeric(14,2)::text AS "estimatedProfit",
          CASE WHEN COALESCE(SUM(il."line_total"), 0) > 0
            THEN ROUND(((COALESCE(SUM(il."line_total"), 0) - COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)) / COALESCE(SUM(il."line_total"), 0)) * 100, 1)::text
            ELSE NULL
          END AS "marginPercent"
        FROM "invoice_lines" il
        JOIN "invoices" i
          ON i."organization_id" = il."organization_id" AND i."id" = il."invoice_id"
        JOIN "products" prod
          ON prod."organization_id" = il."organization_id" AND prod."id" = il."product_id"
        JOIN "product_categories" cat
          ON cat."organization_id" = prod."organization_id" AND cat."id" = prod."category_id"
        WHERE il."organization_id" = ${organizationId}::uuid
          AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
          AND i."issue_date" BETWEEN ${q.start}::date AND ${q.end}::date
        GROUP BY prod."id", prod."sku", prod."name", cat."name"
        ORDER BY SUM(il."line_total") DESC
        LIMIT 25
      `),
      client.$queryRaw<
        Array<{
          categoryId: string;
          categoryName: string;
          revenue: string;
          estimatedCost: string;
          estimatedProfit: string;
          marginPercent: string | null;
        }>
      >(Prisma.sql`
        SELECT
          cat."id"::text AS "categoryId",
          cat."name" AS "categoryName",
          COALESCE(SUM(il."line_total"), 0)::numeric(14,2)::text AS "revenue",
          COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)::numeric(14,2)::text AS "estimatedCost",
          (COALESCE(SUM(il."line_total"), 0) - COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0))::numeric(14,2)::text AS "estimatedProfit",
          CASE WHEN COALESCE(SUM(il."line_total"), 0) > 0
            THEN ROUND(((COALESCE(SUM(il."line_total"), 0) - COALESCE(SUM(ROUND(il."quantity" * prod."purchase_price", 2)), 0)) / COALESCE(SUM(il."line_total"), 0)) * 100, 1)::text
            ELSE NULL
          END AS "marginPercent"
        FROM "invoice_lines" il
        JOIN "invoices" i
          ON i."organization_id" = il."organization_id" AND i."id" = il."invoice_id"
        JOIN "products" prod
          ON prod."organization_id" = il."organization_id" AND prod."id" = il."product_id"
        JOIN "product_categories" cat
          ON cat."organization_id" = prod."organization_id" AND cat."id" = prod."category_id"
        WHERE il."organization_id" = ${organizationId}::uuid
          AND i."status" IN ('ISSUED', 'PARTIALLY_PAID', 'PAID')
          AND i."issue_date" BETWEEN ${q.start}::date AND ${q.end}::date
        GROUP BY cat."id", cat."name"
        ORDER BY SUM(il."line_total") DESC
      `),
    ]);

    const s = summaryRows[0] ?? {
      invoicedRevenue: '0.00',
      prevInvoicedRevenue: '0.00',
      cashCollected: '0.00',
      prevCashCollected: '0.00',
      purchasingSpend: '0.00',
      prevPurchasingSpend: '0.00',
      estimatedCost: '0.00',
      prevEstimatedCost: '0.00',
      estimatedGrossProfit: '0.00',
      prevEstimatedGrossProfit: '0.00',
      grossMarginPercent: null,
      collectionRatePercent: null,
    };

    return {
      filters: { start: q.start, end: q.end },
      asOf: new Date().toISOString(),
      summary: {
        invoicedRevenue: s.invoicedRevenue,
        invoicedRevenueChange: changeOf(s.invoicedRevenue, s.prevInvoicedRevenue),
        cashCollected: s.cashCollected,
        cashCollectedChange: changeOf(s.cashCollected, s.prevCashCollected),
        purchasingSpend: s.purchasingSpend,
        purchasingSpendChange: changeOf(s.purchasingSpend, s.prevPurchasingSpend),
        estimatedCost: s.estimatedCost,
        estimatedGrossProfit: s.estimatedGrossProfit,
        estimatedGrossProfitChange: changeOf(s.estimatedGrossProfit, s.prevEstimatedGrossProfit),
        grossMarginPercent: s.grossMarginPercent,
        collectionRatePercent: s.collectionRatePercent,
      },
      byProduct: productRows,
      byCategory: categoryRows,
    };
  }

  // ---------- Cash flow & customer receivables exposure ----------
  async cashFlowSummary(organizationId: string, q: { start: string; end: string }) {
    const client = this.transaction.getClient();
    const [totalsRows, methodRows, customerRows] = await Promise.all([
      client.$queryRaw<
        Array<{
          grossCollected: string;
          paymentCount: number;
          reversedAmount: string;
          reversedCount: number;
          netCollected: string;
        }>
      >(Prisma.sql`
        SELECT
          COALESCE(SUM(p."amount"), 0)::numeric(14,2)::text AS "grossCollected",
          COUNT(*)::int AS "paymentCount",
          COALESCE(SUM(p."amount") FILTER (WHERE pr."id" IS NOT NULL), 0)::numeric(14,2)::text AS "reversedAmount",
          COUNT(*) FILTER (WHERE pr."id" IS NOT NULL)::int AS "reversedCount",
          COALESCE(SUM(p."amount") FILTER (WHERE pr."id" IS NULL), 0)::numeric(14,2)::text AS "netCollected"
        FROM "payments" p
        LEFT JOIN "payment_reversals" pr
          ON pr."organization_id" = p."organization_id" AND pr."payment_id" = p."id"
        WHERE p."organization_id" = ${organizationId}::uuid
          AND p."payment_date" BETWEEN ${q.start}::date AND ${q.end}::date
      `),
      client.$queryRaw<
        Array<{
          method: string;
          count: number;
          total: string;
          sharePercent: string | null;
        }>
      >(Prisma.sql`
        WITH base AS (
          SELECT p."method", COUNT(*)::int AS cnt, COALESCE(SUM(p."amount"), 0)::numeric(14,2) AS amt
          FROM "payments" p
          LEFT JOIN "payment_reversals" pr
            ON pr."organization_id" = p."organization_id" AND pr."payment_id" = p."id"
          WHERE p."organization_id" = ${organizationId}::uuid
            AND pr."id" IS NULL
            AND p."payment_date" BETWEEN ${q.start}::date AND ${q.end}::date
          GROUP BY p."method"
        ),
        grand AS (
          SELECT COALESCE(SUM(amt), 0)::numeric(14,2) AS total FROM base
        )
        SELECT
          b."method",
          b.cnt AS "count",
          b.amt::text AS "total",
          CASE WHEN g.total > 0 THEN ROUND((b.amt / g.total) * 100, 1)::text ELSE NULL END AS "sharePercent"
        FROM base b, grand g
        ORDER BY b.amt DESC
      `),
      client.$queryRaw<
        Array<{
          customerId: string;
          customerName: string;
          openInvoiceCount: number;
          totalOpenBalance: string;
          overdueBalance: string;
          currentBalance: string;
          d1_30: string;
          d31_60: string;
          d61_90: string;
          over90: string;
          maxDaysOverdue: number;
        }>
      >(Prisma.sql`
        SELECT
          c."id"::text AS "customerId",
          c."name" AS "customerName",
          COUNT(*)::int AS "openInvoiceCount",
          COALESCE(SUM(ib."balance"), 0)::numeric(14,2)::text AS "totalOpenBalance",
          COALESCE(SUM(ib."balance") FILTER (WHERE ib."is_overdue"), 0)::numeric(14,2)::text AS "overdueBalance",
          COALESCE(SUM(ib."balance") FILTER (WHERE NOT ib."is_overdue"), 0)::numeric(14,2)::text AS "currentBalance",
          COALESCE(SUM(ib."balance") FILTER (WHERE ib."is_overdue" AND (CURRENT_DATE - i."due_date") BETWEEN 1 AND 30), 0)::numeric(14,2)::text AS "d1_30",
          COALESCE(SUM(ib."balance") FILTER (WHERE ib."is_overdue" AND (CURRENT_DATE - i."due_date") BETWEEN 31 AND 60), 0)::numeric(14,2)::text AS "d31_60",
          COALESCE(SUM(ib."balance") FILTER (WHERE ib."is_overdue" AND (CURRENT_DATE - i."due_date") BETWEEN 61 AND 90), 0)::numeric(14,2)::text AS "d61_90",
          COALESCE(SUM(ib."balance") FILTER (WHERE ib."is_overdue" AND (CURRENT_DATE - i."due_date") > 90), 0)::numeric(14,2)::text AS "over90",
          COALESCE(MAX(CASE WHEN ib."is_overdue" THEN (CURRENT_DATE - i."due_date")::int ELSE 0 END), 0)::int AS "maxDaysOverdue"
        FROM "invoices" i
        JOIN "invoice_balances" ib
          ON ib."organization_id" = i."organization_id" AND ib."invoice_id" = i."id"
        JOIN "contacts" c
          ON c."organization_id" = i."organization_id" AND c."id" = i."customer_id"
        WHERE i."organization_id" = ${organizationId}::uuid
          AND i."status" IN ('ISSUED', 'PARTIALLY_PAID')
          AND ib."balance" > 0
        GROUP BY c."id", c."name"
        ORDER BY SUM(ib."balance") DESC
        LIMIT 25
      `),
    ]);

    const totals = totalsRows[0] ?? {
      grossCollected: '0.00',
      paymentCount: 0,
      reversedAmount: '0.00',
      reversedCount: 0,
      netCollected: '0.00',
    };

    return {
      filters: { start: q.start, end: q.end },
      asOf: new Date().toISOString(),
      totals,
      byMethod: methodRows,
      customerReceivables: customerRows,
    };
  }

  // ---------- Inventory valuation & slow-moving stock ----------
  async inventoryValuation(organizationId: string, q: { slowDays?: number }) {
    const client = this.transaction.getClient();
    const slowDays = Math.min(365, Math.max(7, Number(q.slowDays ?? 60) || 60));

    const [totalsRows, warehouseRows, categoryRows, slowMovingRows] = await Promise.all([
      client.$queryRaw<
        Array<{
          totalSkuCount: number;
          totalUnitsOnHand: string;
          totalCostValue: string;
          totalRetailValue: string;
          potentialMarginValue: string;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(DISTINCT sb."product_id") FILTER (WHERE sb."on_hand" > 0)::int AS "totalSkuCount",
          COALESCE(SUM(sb."on_hand"), 0)::numeric(14,3)::text AS "totalUnitsOnHand",
          COALESCE(SUM(ROUND(sb."on_hand" * p."purchase_price", 2)), 0)::numeric(14,2)::text AS "totalCostValue",
          COALESCE(SUM(ROUND(sb."on_hand" * p."selling_price", 2)), 0)::numeric(14,2)::text AS "totalRetailValue",
          (COALESCE(SUM(ROUND(sb."on_hand" * p."selling_price", 2)), 0) - COALESCE(SUM(ROUND(sb."on_hand" * p."purchase_price", 2)), 0))::numeric(14,2)::text AS "potentialMarginValue"
        FROM "stock_balances" sb
        JOIN "products" p
          ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
        WHERE sb."organization_id" = ${organizationId}::uuid
          AND sb."on_hand" > 0
      `),
      client.$queryRaw<
        Array<{
          warehouseId: string;
          warehouseName: string;
          skuCount: number;
          unitsOnHand: string;
          costValue: string;
          retailValue: string;
        }>
      >(Prisma.sql`
        SELECT
          w."id"::text AS "warehouseId",
          w."name" AS "warehouseName",
          COUNT(DISTINCT sb."product_id")::int AS "skuCount",
          COALESCE(SUM(sb."on_hand"), 0)::numeric(14,3)::text AS "unitsOnHand",
          COALESCE(SUM(ROUND(sb."on_hand" * p."purchase_price", 2)), 0)::numeric(14,2)::text AS "costValue",
          COALESCE(SUM(ROUND(sb."on_hand" * p."selling_price", 2)), 0)::numeric(14,2)::text AS "retailValue"
        FROM "stock_balances" sb
        JOIN "warehouses" w
          ON w."organization_id" = sb."organization_id" AND w."id" = sb."warehouse_id"
        JOIN "products" p
          ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
        WHERE sb."organization_id" = ${organizationId}::uuid
          AND sb."on_hand" > 0
        GROUP BY w."id", w."name"
        ORDER BY SUM(ROUND(sb."on_hand" * p."purchase_price", 2)) DESC
      `),
      client.$queryRaw<
        Array<{
          categoryId: string;
          categoryName: string;
          skuCount: number;
          unitsOnHand: string;
          costValue: string;
          retailValue: string;
        }>
      >(Prisma.sql`
        SELECT
          cat."id"::text AS "categoryId",
          cat."name" AS "categoryName",
          COUNT(DISTINCT sb."product_id")::int AS "skuCount",
          COALESCE(SUM(sb."on_hand"), 0)::numeric(14,3)::text AS "unitsOnHand",
          COALESCE(SUM(ROUND(sb."on_hand" * p."purchase_price", 2)), 0)::numeric(14,2)::text AS "costValue",
          COALESCE(SUM(ROUND(sb."on_hand" * p."selling_price", 2)), 0)::numeric(14,2)::text AS "retailValue"
        FROM "stock_balances" sb
        JOIN "products" p
          ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
        JOIN "product_categories" cat
          ON cat."organization_id" = p."organization_id" AND cat."id" = p."category_id"
        WHERE sb."organization_id" = ${organizationId}::uuid
          AND sb."on_hand" > 0
        GROUP BY cat."id", cat."name"
        ORDER BY SUM(ROUND(sb."on_hand" * p."purchase_price", 2)) DESC
      `),
      client.$queryRaw<
        Array<{
          productId: string;
          sku: string;
          productName: string;
          categoryName: string;
          onHand: string;
          costValue: string;
          lastShippedAt: string | null;
        }>
      >(Prisma.sql`
        WITH held AS (
          SELECT
            sb."product_id",
            SUM(sb."on_hand")::numeric(14,3) AS on_hand,
            SUM(ROUND(sb."on_hand" * p."purchase_price", 2))::numeric(14,2) AS cost_value
          FROM "stock_balances" sb
          JOIN "products" p
            ON p."organization_id" = sb."organization_id" AND p."id" = sb."product_id"
          WHERE sb."organization_id" = ${organizationId}::uuid
            AND p."is_archived" = false
          GROUP BY sb."product_id"
          HAVING SUM(sb."on_hand") > 0
        ),
        last_out AS (
          SELECT
            sm."product_id",
            MAX(sm."created_at") AS last_shipped_at
          FROM "stock_movements" sm
          WHERE sm."organization_id" = ${organizationId}::uuid
            AND sm."type" IN ('SHIPMENT', 'ISSUE')
          GROUP BY sm."product_id"
        )
        SELECT
          p."id"::text AS "productId",
          p."sku" AS "sku",
          p."name" AS "productName",
          cat."name" AS "categoryName",
          h.on_hand::text AS "onHand",
          h.cost_value::text AS "costValue",
          lo.last_shipped_at::date::text AS "lastShippedAt"
        FROM held h
        JOIN "products" p
          ON p."organization_id" = ${organizationId}::uuid AND p."id" = h."product_id"
        JOIN "product_categories" cat
          ON cat."organization_id" = p."organization_id" AND cat."id" = p."category_id"
        LEFT JOIN last_out lo ON lo."product_id" = h."product_id"
        WHERE lo.last_shipped_at IS NULL
           OR lo.last_shipped_at < (NOW() - (${slowDays}::int * INTERVAL '1 day'))
        ORDER BY h.cost_value DESC
        LIMIT 25
      `),
    ]);

    const totals = totalsRows[0] ?? {
      totalSkuCount: 0,
      totalUnitsOnHand: '0.000',
      totalCostValue: '0.00',
      totalRetailValue: '0.00',
      potentialMarginValue: '0.00',
    };

    return {
      asOf: new Date().toISOString(),
      slowDays,
      totals,
      byWarehouse: warehouseRows,
      byCategory: categoryRows,
      slowMoving: slowMovingRows,
    };
  }

  // ---------- Supplier spend/fulfillment & customer intelligence ----------
  async supplierPerformance(organizationId: string, q: { start: string; end: string }) {
    const client = this.transaction.getClient();
    const [supplierRows, customerRows] = await Promise.all([
      client.$queryRaw<
        Array<{
          supplierId: string;
          supplierName: string;
          orderCount: number;
          totalSpend: string;
          receivedValue: string;
          openCommitments: string;
          fillRatePercent: string | null;
        }>
      >(Prisma.sql`
        WITH line_agg AS (
          SELECT
            pol."purchase_order_id",
            COALESCE(SUM(pol."quantity_ordered"), 0) AS qty_ordered,
            COALESCE(SUM(pol."quantity_received"), 0) AS qty_received,
            COALESCE(SUM(ROUND(pol."quantity_received" * pol."unit_cost", 2)), 0)::numeric(14,2) AS received_value
          FROM "purchase_order_lines" pol
          WHERE pol."organization_id" = ${organizationId}::uuid
          GROUP BY pol."purchase_order_id"
        )
        SELECT
          c."id"::text AS "supplierId",
          c."name" AS "supplierName",
          COUNT(po."id")::int AS "orderCount",
          COALESCE(SUM(po."total"), 0)::numeric(14,2)::text AS "totalSpend",
          COALESCE(SUM(la.received_value), 0)::numeric(14,2)::text AS "receivedValue",
          COALESCE(SUM(po."total") FILTER (WHERE po."status" IN ('CONFIRMED', 'PARTIALLY_RECEIVED')), 0)::numeric(14,2)::text AS "openCommitments",
          CASE WHEN COALESCE(SUM(la.qty_ordered), 0) > 0
            THEN ROUND((COALESCE(SUM(la.qty_received), 0) / COALESCE(SUM(la.qty_ordered), 0)) * 100, 1)::text
            ELSE NULL
          END AS "fillRatePercent"
        FROM "purchase_orders" po
        JOIN "contacts" c
          ON c."organization_id" = po."organization_id" AND c."id" = po."supplier_id"
        LEFT JOIN line_agg la ON la."purchase_order_id" = po."id"
        WHERE po."organization_id" = ${organizationId}::uuid
          AND po."status" IN ('CONFIRMED', 'PARTIALLY_RECEIVED', 'RECEIVED')
          AND po."order_date" BETWEEN ${q.start}::date AND ${q.end}::date
        GROUP BY c."id", c."name"
        ORDER BY SUM(po."total") DESC
        LIMIT 25
      `),
      client.$queryRaw<
        Array<{
          customerId: string;
          customerName: string;
          orderCount: number;
          totalRevenue: string;
          averageOrderValue: string;
          openBalance: string;
        }>
      >(Prisma.sql`
        WITH ar AS (
          SELECT
            i."customer_id",
            COALESCE(SUM(ib."balance"), 0)::numeric(14,2) AS open_balance
          FROM "invoices" i
          JOIN "invoice_balances" ib
            ON ib."organization_id" = i."organization_id" AND ib."invoice_id" = i."id"
          WHERE i."organization_id" = ${organizationId}::uuid
            AND i."status" IN ('ISSUED', 'PARTIALLY_PAID')
            AND ib."balance" > 0
          GROUP BY i."customer_id"
        )
        SELECT
          c."id"::text AS "customerId",
          c."name" AS "customerName",
          COUNT(so."id")::int AS "orderCount",
          COALESCE(SUM(so."total"), 0)::numeric(14,2)::text AS "totalRevenue",
          CASE WHEN COUNT(so."id") > 0
            THEN ROUND(COALESCE(SUM(so."total"), 0) / COUNT(so."id"), 2)::numeric(14,2)::text
            ELSE '0.00'
          END AS "averageOrderValue",
          COALESCE(ar.open_balance, 0)::numeric(14,2)::text AS "openBalance"
        FROM "sales_orders" so
        JOIN "contacts" c
          ON c."organization_id" = so."organization_id" AND c."id" = so."customer_id"
        LEFT JOIN ar ON ar."customer_id" = c."id"
        WHERE so."organization_id" = ${organizationId}::uuid
          AND so."status" IN ('CONFIRMED', 'SHIPPED')
          AND so."order_date" BETWEEN ${q.start}::date AND ${q.end}::date
        GROUP BY c."id", c."name", ar.open_balance
        ORDER BY SUM(so."total") DESC
        LIMIT 25
      `),
    ]);

    return {
      filters: { start: q.start, end: q.end },
      asOf: new Date().toISOString(),
      suppliers: supplierRows,
      customers: customerRows,
    };
  }
}
