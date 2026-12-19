import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type ApAgingBucketDto,
  type BillVersionActionInput,
  type CreateSupplierBillInput,
  type CreateVendorPaymentInput,
  type ListSupplierBillsInput,
  type ListVendorPaymentsInput,
  type SupplierBillDto,
  type SupplierBillStatus,
  type ThreeWayDiscrepancyDto,
  type ThreeWayMatchStatus,
  type VendorPaymentDto,
  type VendorPaymentMethod,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { roundMoney } from '../../common/money/line-pricing';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';
import { OrganizationLockService } from '../organizations/organization-lock.service';

async function allocateApNumber(
  tx: TransactionClient,
  organizationId: string,
  name: 'supplier_bill' | 'vendor_payment',
  prefix: 'BILL' | 'VPAY',
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, ${name}, 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  return `${prefix}-${String(rows[0]?.currentValue ?? 1).padStart(6, '0')}`;
}

@Injectable()
export class ApService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
    private readonly organizationLock: OrganizationLockService,
  ) {}

  async listBills(
    organizationId: string,
    query: ListSupplierBillsInput,
  ): Promise<{ items: SupplierBillDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.SupplierBillWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.threeWayStatus ? { threeWayStatus: query.threeWayStatus } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { supplierInvoiceRef: { contains: search, mode: 'insensitive' } },
              { supplier: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.supplierBill.findMany({
        where,
        include: {
          supplier: { select: { name: true } },
          purchaseOrder: {
            select: {
              number: true,
              lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
            },
          },
          lines: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.supplierBill.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.toBillDto(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getBill(organizationId: string, id: string): Promise<SupplierBillDto> {
    const row = await this.prisma.supplierBill.findFirst({
      where: { organizationId, id },
      include: {
        supplier: { select: { name: true } },
        purchaseOrder: {
          select: {
            number: true,
            lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
          },
        },
        lines: true,
      },
    });
    if (!row) throw new NotFoundException('Supplier bill not found.');
    return this.toBillDto(row);
  }

  async createBill(
    organizationId: string,
    userId: string,
    input: CreateSupplierBillInput,
  ): Promise<SupplierBillDto> {
    return this.transaction.runInTransaction(async (tx) => {
      await this.organizationLock.lockOrganization(tx, organizationId);

      const supplier = await tx.contact.findFirst({
        where: { organizationId, id: input.supplierId },
        select: { id: true, name: true },
      });
      if (!supplier) throw new NotFoundException('Supplier not found.');

      let poLines: { productId: string; quantityOrdered: Prisma.Decimal; quantityReceived: Prisma.Decimal; unitCost: Prisma.Decimal }[] = [];
      let poNumber: string | null = null;
      if (input.purchaseOrderId) {
        const po = await tx.purchaseOrder.findFirst({
          where: { organizationId, id: input.purchaseOrderId },
          include: {
            lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
          },
        });
        if (!po) throw new NotFoundException('Purchase order not found.');
        poLines = po.lines;
        poNumber = po.number;
      }

      const HUNDRED = new Prisma.Decimal(100);
      let subtotal = new Prisma.Decimal(0);
      let taxAmount = new Prisma.Decimal(0);
      let total = new Prisma.Decimal(0);

      const preparedLines = input.lines.map((line) => {
        const qty = new Prisma.Decimal(line.quantity);
        const unitCost = new Prisma.Decimal(line.unitCost);
        const rate = new Prisma.Decimal(line.taxRateSnapshot ?? '0');
        const net = roundMoney(qty.mul(unitCost));
        const tax = rate.isZero() ? new Prisma.Decimal('0.00') : roundMoney(net.mul(rate).div(HUNDRED));
        const lineTotal = net.add(tax);
        subtotal = subtotal.add(net);
        taxAmount = taxAmount.add(tax);
        total = total.add(lineTotal);
        return {
          organizationId,
          productId: line.productId ?? null,
          description: line.description.trim(),
          quantity: qty,
          unitCost,
          taxRateSnapshot: rate,
          taxAmount: tax,
          lineTotal,
        };
      });

      const discrepancies = poNumber ? this.computeThreeWayDiscrepancies(preparedLines, poLines) : [];
      const threeWayStatus: ThreeWayMatchStatus = poNumber
        ? discrepancies.length === 0
          ? 'MATCHED'
          : 'VARIANCE'
        : 'NOT_APPLICABLE';

      const number = await allocateApNumber(tx, organizationId, 'supplier_bill', 'BILL');
      const created = await tx.supplierBill.create({
        data: {
          organizationId,
          number,
          supplierId: supplier.id,
          purchaseOrderId: input.purchaseOrderId ?? null,
          supplierInvoiceRef: input.supplierInvoiceRef ?? '',
          status: 'DRAFT',
          threeWayStatus,
          billDate: new Date(`${input.billDate}T00:00:00.000Z`),
          dueDate: new Date(`${input.dueDate}T00:00:00.000Z`),
          subtotal,
          taxAmount,
          total,
          paidAmount: new Prisma.Decimal(0),
          notes: input.notes ?? '',
          version: 1,
          createdById: userId,
          lines: { create: preparedLines },
        },
        include: {
          supplier: { select: { name: true } },
          purchaseOrder: {
            select: {
              number: true,
              lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
            },
          },
          lines: true,
        },
      });

      await this.approvals.evaluateAndRequestApprovals(tx, {
        organizationId,
        requestedById: userId,
        entityType: 'SUPPLIER_BILL',
        entityId: created.id,
        entityNumber: created.number,
        metric: 'TOTAL_AMOUNT',
        value: created.total,
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.supplierBillsCreated,
        recordType: 'supplier_bill',
        recordId: created.id,
        after: {
          number: created.number,
          total: created.total.toFixed(2),
          threeWayStatus,
        },
      });

      return this.toBillDto(created);
    });
  }

  async postBill(
    organizationId: string,
    userId: string,
    id: string,
    input: BillVersionActionInput,
  ): Promise<SupplierBillDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const bill = await tx.supplierBill.findFirst({ where: { organizationId, id } });
      if (!bill) throw new NotFoundException('Supplier bill not found.');
      if (bill.version !== input.version) throw staleVersion('bill');
      if (bill.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE_TRANSITION', message: `Cannot post a ${bill.status} bill.` }],
          `Cannot post a ${bill.status} bill.`,
        );
      }

      const updated = await tx.supplierBill.update({
        where: { id: bill.id },
        data: { status: 'POSTED', version: { increment: 1 } },
        include: {
          supplier: { select: { name: true } },
          purchaseOrder: {
            select: {
              number: true,
              lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
            },
          },
          lines: true,
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.supplierBillsPosted,
        recordType: 'supplier_bill',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toBillDto(updated);
    });
  }

  async voidBill(
    organizationId: string,
    userId: string,
    id: string,
    input: BillVersionActionInput,
  ): Promise<SupplierBillDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const bill = await tx.supplierBill.findFirst({ where: { organizationId, id } });
      if (!bill) throw new NotFoundException('Supplier bill not found.');
      if (bill.version !== input.version) throw staleVersion('bill');
      if (bill.paidAmount.gt(0)) {
        throw new AppException(
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'status', code: 'HAS_PAYMENTS', message: 'Cannot void a bill that already has payments recorded.' }],
          'Cannot void a bill that already has payments recorded.',
        );
      }
      if (bill.status === 'VOID') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE_TRANSITION', message: 'Bill is already void.' }],
          'Bill is already void.',
        );
      }

      const updated = await tx.supplierBill.update({
        where: { id: bill.id },
        data: { status: 'VOID', version: { increment: 1 } },
        include: {
          supplier: { select: { name: true } },
          purchaseOrder: {
            select: {
              number: true,
              lines: { select: { productId: true, quantityOrdered: true, quantityReceived: true, unitCost: true } },
            },
          },
          lines: true,
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.supplierBillsVoided,
        recordType: 'supplier_bill',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toBillDto(updated);
    });
  }

  async listVendorPayments(
    organizationId: string,
    query: ListVendorPaymentsInput,
  ): Promise<{ items: VendorPaymentDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.VendorPaymentWhereInput = {
      organizationId,
      ...(query.supplierBillId ? { supplierBillId: query.supplierBillId } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { supplier: { name: { contains: search, mode: 'insensitive' } } },
              { supplierBill: { number: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vendorPayment.findMany({
        where,
        include: {
          supplier: { select: { name: true } },
          supplierBill: { select: { number: true } },
        },
        orderBy: { paymentDate: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.vendorPayment.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        number: row.number,
        supplierId: row.supplierId,
        supplierName: row.supplier.name,
        supplierBillId: row.supplierBillId,
        billNumber: row.supplierBill.number,
        amount: row.amount.toFixed(2),
        paymentDate: row.paymentDate.toISOString().slice(0, 10),
        method: row.method as VendorPaymentMethod,
        reference: row.reference,
        notes: row.notes,
        createdAt: row.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async recordVendorPayment(
    organizationId: string,
    userId: string,
    input: CreateVendorPaymentInput,
  ): Promise<VendorPaymentDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const locked = await tx.$queryRaw<
        { id: string; number: string; supplier_id: string; status: string; total: unknown; paid_amount: unknown }[]
      >(Prisma.sql`
        SELECT "id"::text, "number", "supplier_id"::text, "status", "total", "paid_amount"
        FROM "supplier_bills"
        WHERE "organization_id" = ${organizationId}::uuid
          AND "id" = ${input.supplierBillId}::uuid
        FOR UPDATE
      `);
      const bill = locked[0];
      if (!bill) throw new NotFoundException('Supplier bill not found.');
      if (!['POSTED', 'PARTIALLY_PAID'].includes(bill.status)) {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'supplierBillId', code: 'NOT_PAYABLE', message: `Bill in status ${bill.status} cannot accept payments.` }],
          `Bill in status ${bill.status} cannot accept payments.`,
        );
      }

      const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const total = new Prisma.Decimal(String(bill.total));
      const paid = new Prisma.Decimal(String(bill.paid_amount));
      const balance = total.sub(paid);

      if (amount.gt(balance)) {
        throw new AppException(
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'amount', code: 'OVER_PAYMENT', message: `Payment exceeds bill balance (${balance.toFixed(2)}).` }],
          `Payment exceeds bill balance (${balance.toFixed(2)}).`,
        );
      }

      const newPaid = paid.add(amount);
      const nextStatus: SupplierBillStatus = newPaid.gte(total) ? 'PAID' : 'PARTIALLY_PAID';
      const number = await allocateApNumber(tx, organizationId, 'vendor_payment', 'VPAY');

      const payment = await tx.vendorPayment.create({
        data: {
          organizationId,
          number,
          supplierId: bill.supplier_id,
          supplierBillId: bill.id,
          amount,
          paymentDate: new Date(`${input.paymentDate}T00:00:00.000Z`),
          method: input.method,
          reference: input.reference ?? '',
          notes: input.notes ?? '',
          recordedById: userId,
        },
        include: {
          supplier: { select: { name: true } },
          supplierBill: { select: { number: true } },
        },
      });

      await tx.supplierBill.update({
        where: { id: bill.id },
        data: {
          paidAmount: newPaid,
          status: nextStatus,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.vendorPaymentsRecorded,
        recordType: 'vendor_payment',
        recordId: payment.id,
        after: {
          number: payment.number,
          billNumber: bill.number,
          amount: payment.amount.toFixed(2),
          nextBillStatus: nextStatus,
        },
      });

      return {
        id: payment.id,
        number: payment.number,
        supplierId: payment.supplierId,
        supplierName: payment.supplier.name,
        supplierBillId: payment.supplierBillId,
        billNumber: payment.supplierBill.number,
        amount: payment.amount.toFixed(2),
        paymentDate: payment.paymentDate.toISOString().slice(0, 10),
        method: payment.method as VendorPaymentMethod,
        reference: payment.reference,
        notes: payment.notes,
        createdAt: payment.createdAt.toISOString(),
      };
    });
  }

  async getApAging(organizationId: string): Promise<ApAgingBucketDto> {
    const bills = await this.prisma.supplierBill.findMany({
      where: {
        organizationId,
        status: { in: ['POSTED', 'PARTIALLY_PAID'] },
      },
      select: { dueDate: true, total: true, paidAmount: true },
    });

    const today = new Date();
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    let current = new Prisma.Decimal(0);
    let days1To30 = new Prisma.Decimal(0);
    let days31To60 = new Prisma.Decimal(0);
    let days61To90 = new Prisma.Decimal(0);
    let days90Plus = new Prisma.Decimal(0);
    let openBillCount = 0;

    for (const bill of bills) {
      const balance = bill.total.sub(bill.paidAmount);
      if (balance.lte(0)) continue;
      openBillCount += 1;
      const dueMs = Date.UTC(
        bill.dueDate.getUTCFullYear(),
        bill.dueDate.getUTCMonth(),
        bill.dueDate.getUTCDate(),
      );
      const diffDays = Math.floor((todayUtc - dueMs) / 86_400_000);
      if (diffDays <= 0) current = current.add(balance);
      else if (diffDays <= 30) days1To30 = days1To30.add(balance);
      else if (diffDays <= 60) days31To60 = days31To60.add(balance);
      else if (diffDays <= 90) days61To90 = days61To90.add(balance);
      else days90Plus = days90Plus.add(balance);
    }

    const totalPayable = current.add(days1To30).add(days31To60).add(days61To90).add(days90Plus);

    return {
      current: current.toFixed(2),
      days1To30: days1To30.toFixed(2),
      days31To60: days31To60.toFixed(2),
      days61To90: days61To90.toFixed(2),
      days90Plus: days90Plus.toFixed(2),
      totalPayable: totalPayable.toFixed(2),
      openBillCount,
    };
  }

  private computeThreeWayDiscrepancies(
    billLines: readonly { productId: string | null; description: string; quantity: Prisma.Decimal; unitCost: Prisma.Decimal }[],
    poLines: readonly { productId: string; quantityOrdered: Prisma.Decimal; quantityReceived: Prisma.Decimal; unitCost: Prisma.Decimal }[],
  ): ThreeWayDiscrepancyDto[] {
    const byProduct = new Map(poLines.map((l) => [l.productId, l]));
    const discrepancies: ThreeWayDiscrepancyDto[] = [];

    for (const line of billLines) {
      if (!line.productId || !byProduct.has(line.productId)) {
        discrepancies.push({
          productId: line.productId,
          description: line.description,
          orderedQty: '0.000',
          receivedQty: '0.000',
          billedQty: line.quantity.toFixed(3),
          orderedUnitCost: '0.0000',
          billedUnitCost: line.unitCost.toFixed(4),
          issue: 'ITEM_NOT_ON_PO',
        });
        continue;
      }

      const poLine = byProduct.get(line.productId)!;
      if (line.quantity.gt(poLine.quantityReceived)) {
        discrepancies.push({
          productId: line.productId,
          description: line.description,
          orderedQty: poLine.quantityOrdered.toFixed(3),
          receivedQty: poLine.quantityReceived.toFixed(3),
          billedQty: line.quantity.toFixed(3),
          orderedUnitCost: poLine.unitCost.toFixed(4),
          billedUnitCost: line.unitCost.toFixed(4),
          issue: line.quantity.gt(poLine.quantityOrdered)
            ? 'QTY_EXCEEDS_ORDERED'
            : 'QTY_EXCEEDS_RECEIVED',
        });
      }
      if (!line.unitCost.equals(poLine.unitCost)) {
        discrepancies.push({
          productId: line.productId,
          description: line.description,
          orderedQty: poLine.quantityOrdered.toFixed(3),
          receivedQty: poLine.quantityReceived.toFixed(3),
          billedQty: line.quantity.toFixed(3),
          orderedUnitCost: poLine.unitCost.toFixed(4),
          billedUnitCost: line.unitCost.toFixed(4),
          issue: 'PRICE_VARIANCE',
        });
      }
    }

    return discrepancies;
  }

  private toBillDto(row: {
    id: string;
    number: string;
    supplierId: string;
    supplier: { name: string };
    purchaseOrderId: string | null;
    purchaseOrder: {
      number: string;
      lines: { productId: string; quantityOrdered: Prisma.Decimal; quantityReceived: Prisma.Decimal; unitCost: Prisma.Decimal }[];
    } | null;
    supplierInvoiceRef: string;
    status: string;
    threeWayStatus: string;
    billDate: Date;
    dueDate: Date;
    subtotal: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    paidAmount: Prisma.Decimal;
    notes: string;
    version: number;
    createdAt: Date;
    lines: {
      id: string;
      productId: string | null;
      description: string;
      quantity: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      taxRateSnapshot: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
    }[];
  }): SupplierBillDto {
    const balance = row.total.sub(row.paidAmount);
    const todayStr = new Date().toISOString().slice(0, 10);
    const dueStr = row.dueDate.toISOString().slice(0, 10);
    const isOverdue =
      ['POSTED', 'PARTIALLY_PAID'].includes(row.status) && balance.gt(0) && dueStr < todayStr;
    const discrepancies = row.purchaseOrder
      ? this.computeThreeWayDiscrepancies(row.lines, row.purchaseOrder.lines)
      : [];

    return {
      id: row.id,
      number: row.number,
      supplierId: row.supplierId,
      supplierName: row.supplier.name,
      purchaseOrderId: row.purchaseOrderId,
      purchaseOrderNumber: row.purchaseOrder?.number ?? null,
      supplierInvoiceRef: row.supplierInvoiceRef,
      status: row.status as SupplierBillStatus,
      threeWayStatus: row.threeWayStatus as ThreeWayMatchStatus,
      billDate: row.billDate.toISOString().slice(0, 10),
      dueDate: dueStr,
      subtotal: row.subtotal.toFixed(2),
      taxAmount: row.taxAmount.toFixed(2),
      total: row.total.toFixed(2),
      paidAmount: row.paidAmount.toFixed(2),
      balance: balance.toFixed(2),
      isOverdue,
      notes: row.notes,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      lines: row.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        description: l.description,
        quantity: l.quantity.toFixed(3),
        unitCost: l.unitCost.toFixed(4),
        taxRateSnapshot: l.taxRateSnapshot.toFixed(4),
        taxAmount: l.taxAmount.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
      })),
      discrepancies,
    };
  }
}

function staleVersion(entity: string): AppException {
  return new AppException(
    ERROR_CODES.STALE_VERSION,
    [{ field: 'version', code: 'STALE_VERSION', message: `This ${entity} was modified by another user.` }],
    `This ${entity} has changed. Refresh and try again.`,
  );
}
