import { Injectable, NotFoundException } from '@nestjs/common';
import { AUDIT_ACTIONS } from '@nexuserp/shared';

import { PrismaService } from '../../platform/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  buildEgyptEtaInvoiceJson,
  buildUblInvoiceXml,
  encodeZatcaTlvBase64,
  type EInvoiceSource,
} from './zatca-tlv';

@Injectable()
export class EinvoicingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async exportInvoice(
    organizationId: string,
    userId: string,
    invoiceId: string,
    format: 'zatca' | 'eta',
  ) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { organizationId, id: invoiceId },
      include: {
        organization: { select: { name: true, currencyCode: true } },
        customer: { select: { name: true } },
        lines: {
          orderBy: { createdAt: 'asc' },
          include: { product: { select: { sku: true, name: true } } },
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found.');
    }

    const issueDate = (invoice.issueDate ?? invoice.createdAt).toISOString().slice(0, 10);
    const issueTimestampIso = (invoice.issueDate ?? invoice.createdAt).toISOString();
    const docNumber = invoice.number ?? `DRAFT-${invoice.id.slice(0, 8)}`;

    const src: EInvoiceSource = {
      number: docNumber,
      issueDate,
      issueTimestampIso,
      currencyCode: invoice.organization.currencyCode,
      sellerName: invoice.organization.name,
      sellerVatNumber: '000000000000000',
      buyerName: invoice.customer.name,
      subtotal: invoice.subtotal.toFixed(2),
      discountAmount: invoice.discountAmount.toFixed(2),
      taxAmount: invoice.taxAmount.toFixed(2),
      total: invoice.total.toFixed(2),
      lines: invoice.lines.map((line) => ({
        sku: line.product.sku,
        description: line.product.name,
        quantity: line.quantity.toFixed(3).replace(/\.?0+$/, '') || '0',
        unitPrice: line.unitPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
        discountAmount: '0.00',
        taxRatePercent: line.taxRateSnapshot.toFixed(2).replace(/\.00$/, ''),
        taxAmount: line.taxAmount.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
      })),
    };

    const tlvQrBase64 = encodeZatcaTlvBase64({
      sellerName: src.sellerName,
      sellerVatNumber: src.sellerVatNumber,
      timestampIso: src.issueTimestampIso,
      invoiceTotal: src.total,
      vatTotal: src.taxAmount,
    });

    const isZatca = format === 'zatca';
    const content = isZatca
      ? buildUblInvoiceXml(src, tlvQrBase64)
      : JSON.stringify(buildEgyptEtaInvoiceJson(src), null, 2);
    const filename = isZatca ? `${docNumber}-zatca-ubl.xml` : `${docNumber}-egypt-eta.json`;
    const mimeType = isZatca ? 'application/xml; charset=utf-8' : 'application/json; charset=utf-8';

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.einvoiceExported,
      recordType: 'invoice',
      recordId: invoice.id,
      after: { number: docNumber, format },
    });

    return { format, filename, mimeType, tlvQrBase64, content };
  }
}
