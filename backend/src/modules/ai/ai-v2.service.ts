import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ERROR_CODES } from '@nexuserp/shared';
import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { AiProviderService } from './ai-provider.service';

export interface AiAlertItem {
  readonly id: string;
  readonly severity: 'critical' | 'warning' | 'info';
  readonly category: 'overdue_ar' | 'overdue_ap' | 'duplicate_bill' | 'low_stock' | 'pending_approval';
  readonly title: string;
  readonly detail: string;
  readonly path: string;
}

export interface ExtractedBillLine {
  readonly description: string;
  readonly quantity: string;
  readonly unitCost: string;
  readonly taxPercent: string;
}

export interface ExtractedBillResult {
  readonly vendorName: string;
  readonly invoiceRef: string;
  readonly billDate: string;
  readonly dueDate: string;
  readonly notes: string;
  readonly lines: readonly ExtractedBillLine[];
}

const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\r\n]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeDecimal(raw: unknown, fallback: string, maxScale: number): string {
  const s = String(raw ?? '').replace(/[^\d.]/g, '');
  if (!s || !/^\d+(\.\d+)?$/.test(s)) return fallback;
  const [intPart, fracPart] = s.split('.');
  if (!fracPart) return intPart || fallback;
  return `${intPart}.${fracPart.slice(0, maxScale)}`;
}

@Injectable()
export class AiV2Service {
  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: AiProviderService,
  ) {}

  async ocrSupplierBill(imageDataUrl: string): Promise<ExtractedBillResult> {
    if (!this.provider.isConfigured()) {
      throw new ServiceUnavailableException(
        'AI Helper is not configured yet. Add an AI_API_KEY in environment settings to scan supplier bills.',
      );
    }

    const trimmed = imageDataUrl.trim();
    if (!IMAGE_DATA_URL_RE.test(trimmed)) {
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'imageDataUrl', code: 'INVALID_IMAGE', message: 'Upload a PNG, JPEG, or WebP image.' }],
        'Invalid image format. Upload a PNG, JPEG, or WebP image.',
      );
    }
    if (trimmed.length > 5_000_000) {
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'imageDataUrl', code: 'IMAGE_TOO_LARGE', message: 'Image is too large (max ~3.5 MB).' }],
        'Image is too large. Please upload a smaller image.',
      );
    }

    const raw = await this.provider.extractBillFromImage(trimmed);
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'imageDataUrl', code: 'OCR_PARSE_FAILED', message: 'Could not read bill fields clearly.' }],
        'Could not parse supplier bill fields from this image. Try a clearer, well-lit photo.',
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
    const lines: ExtractedBillLine[] = rawLines.slice(0, 30).map((entry) => {
      const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
      return {
        description: String(obj.description ?? '').trim().slice(0, 240) || 'Line item',
        quantity: sanitizeDecimal(obj.quantity, '1', 3),
        unitCost: sanitizeDecimal(obj.unitCost, '0.00', 4),
        taxPercent: sanitizeDecimal(obj.taxPercent, '0', 2),
      };
    });

    const billDateRaw = String(parsed.billDate ?? '').trim();
    const dueDateRaw = String(parsed.dueDate ?? '').trim();

    return {
      vendorName: String(parsed.vendorName ?? '').trim().slice(0, 160),
      invoiceRef: String(parsed.invoiceRef ?? '').trim().slice(0, 120),
      billDate: DATE_RE.test(billDateRaw) ? billDateRaw : today,
      dueDate: DATE_RE.test(dueDateRaw) ? dueDateRaw : DATE_RE.test(billDateRaw) ? billDateRaw : today,
      notes: String(parsed.notes ?? '').trim().slice(0, 500),
      lines:
        lines.length > 0
          ? lines
          : [{ description: 'Scanned bill total', quantity: '1', unitCost: '0.00', taxPercent: '0' }],
    };
  }

  /**
   * Returns proactive RBAC-scoped alerts: overdue AR, overdue AP, duplicate
   * supplier bills, low-stock reorder suggestions, and pending approvals.
   */
  async getAlerts(organizationId: string, userId: string): Promise<AiAlertItem[]> {
    const perms = await this.loadUserPermissions(organizationId, userId);
    const can = (code: string) => perms.has(code);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    const alerts: AiAlertItem[] = [];

    if (can('invoices.read')) {
      const overdueInvoices = await this.prisma.invoice.findMany({
        where: {
          organizationId,
          status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
          dueDate: { lt: today },
        },
        orderBy: { dueDate: 'asc' },
        take: 5,
        select: {
          id: true,
          number: true,
          dueDate: true,
          total: true,
          customer: { select: { name: true } },
        },
      });
      for (const inv of overdueInvoices) {
        alerts.push({
          id: `ar-${inv.id}`,
          severity: 'warning',
          category: 'overdue_ar',
          title: `Overdue invoice ${inv.number ?? 'Draft'}`,
          detail: `${inv.customer.name} · ${inv.total.toFixed(2)} due ${inv.dueDate?.toISOString().slice(0, 10) ?? ''}`,
          path: `/invoicing/invoices/${inv.id}`,
        });
      }
    }

    if (can('bills.read')) {
      const overdueBills = await this.prisma.supplierBill.findMany({
        where: {
          organizationId,
          status: { in: ['POSTED', 'PARTIALLY_PAID'] },
          dueDate: { lt: today },
        },
        orderBy: { dueDate: 'asc' },
        take: 5,
        select: {
          id: true,
          number: true,
          dueDate: true,
          total: true,
          paidAmount: true,
          supplier: { select: { name: true } },
        },
      });
      for (const bill of overdueBills) {
        const balance = bill.total.sub(bill.paidAmount);
        if (balance.lte(0)) continue;
        alerts.push({
          id: `ap-${bill.id}`,
          severity: 'critical',
          category: 'overdue_ap',
          title: `Overdue supplier bill ${bill.number}`,
          detail: `${bill.supplier.name} · ${balance.toFixed(2)} remaining (due ${bill.dueDate.toISOString().slice(0, 10)})`,
          path: '/purchasing',
        });
      }

      // Duplicate supplier bill detection (same supplierId + total across non-VOID bills)
      const duplicates = await this.prisma.$queryRaw<
        Array<{ supplier_id: string; supplier_name: string; total: Prisma.Decimal; cnt: bigint }>
      >(Prisma.sql`
        SELECT b."supplier_id", c."name" AS supplier_name, b."total", COUNT(*)::bigint AS cnt
        FROM "supplier_bills" b
        JOIN "contacts" c ON c."organization_id" = b."organization_id" AND c."id" = b."supplier_id"
        WHERE b."organization_id" = ${organizationId}::uuid
          AND b."status" <> 'VOID'
          AND b."total" > 0
        GROUP BY b."supplier_id", c."name", b."total"
        HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC
        LIMIT 3
      `);
      for (const dup of duplicates) {
        alerts.push({
          id: `dup-${dup.supplier_id}-${dup.total.toFixed(2)}`,
          severity: 'warning',
          category: 'duplicate_bill',
          title: `Possible duplicate bill (${dup.supplier_name})`,
          detail: `${Number(dup.cnt)} bills with identical total ${new Prisma.Decimal(dup.total).toFixed(2)}`,
          path: '/purchasing',
        });
      }
    }

    if (can('inventory.read') || can('products.read')) {
      const lowStock = await this.prisma.$queryRaw<
        Array<{ id: string; sku: string; name: string; on_hand: Prisma.Decimal; threshold: Prisma.Decimal }>
      >(Prisma.sql`
        SELECT
          p."id",
          p."sku",
          p."name",
          COALESCE(SUM(b."on_hand"), 0) AS on_hand,
          p."low_stock_threshold" AS threshold
        FROM "products" p
        LEFT JOIN "stock_balances" b
          ON b."organization_id" = p."organization_id" AND b."product_id" = p."id"
        WHERE p."organization_id" = ${organizationId}::uuid
          AND p."is_archived" = false
          AND p."low_stock_threshold" IS NOT NULL
        GROUP BY p."id", p."sku", p."name", p."low_stock_threshold"
        HAVING COALESCE(SUM(b."on_hand"), 0) <= p."low_stock_threshold"
        ORDER BY (p."low_stock_threshold" - COALESCE(SUM(b."on_hand"), 0)) DESC
        LIMIT 5
      `);
      for (const item of lowStock) {
        alerts.push({
          id: `low-${item.id}`,
          severity: new Prisma.Decimal(item.on_hand).lte(0) ? 'critical' : 'warning',
          category: 'low_stock',
          title: `Low stock: ${item.name} (${item.sku})`,
          detail: `On hand ${new Prisma.Decimal(item.on_hand).toFixed(2).replace(/\.00$/, '')} vs threshold ${new Prisma.Decimal(item.threshold).toFixed(2).replace(/\.00$/, '')}`,
          path: `/products/${item.id}`,
        });
      }
    }

    if (can('approvals.read')) {
      const pendingCount = await this.prisma.approvalRequest.count({
        where: { organizationId, status: 'PENDING' },
      });
      if (pendingCount > 0) {
        alerts.push({
          id: 'approvals-pending',
          severity: 'info',
          category: 'pending_approval',
          title: `${pendingCount} approval request${pendingCount === 1 ? '' : 's'} waiting`,
          detail: 'Review pending high-value orders, bills, or discounts in Approvals.',
          path: '/approvals',
        });
      }
    }

    return alerts;
  }

  private async loadUserPermissions(organizationId: string, userId: string): Promise<Set<string>> {
    const rows = await this.prisma.membership.findMany({
      where: { organizationId, userId, isActive: true },
      select: {
        roles: {
          select: {
            role: {
              select: {
                permissions: {
                  select: {
                    permission: { select: { code: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const set = new Set<string>();
    for (const m of rows) {
      for (const ra of m.roles) {
        for (const rp of ra.role.permissions) {
          set.add(rp.permission.code);
        }
      }
    }
    return set;
  }
}
