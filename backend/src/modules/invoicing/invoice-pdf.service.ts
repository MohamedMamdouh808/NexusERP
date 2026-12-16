import { Injectable } from '@nestjs/common';
import {
  buildInvoiceQrPayload,
  encodeCode128B,
  encodeQrMatrix,
} from '@nexuserp/shared';
import { INVOICE_LABEL, type InvoiceDetailResponse } from './dto/invoice-response.dto';

/**
 * Minimal dependency-free PDF renderer with native vector QR & Code-128 barcodes.
 * No internal ids; exact decimal strings; no tax/accounting claim (Principle VII).
 */
@Injectable()
export class InvoicePdfService {
  render(invoice: InvoiceDetailResponse, organizationName: string, currencyCode: string): Buffer {
    const lines: string[] = [];
    lines.push(organizationName);
    lines.push(invoice.label ?? INVOICE_LABEL);
    lines.push(`Invoice ${invoice.number ?? 'DRAFT'}`);
    lines.push(`Status: ${invoice.status}`);
    lines.push(`Customer: ${invoice.customerName}`);
    lines.push(`Issue date: ${invoice.issueDate ?? '—'}`);
    lines.push(`Due date: ${invoice.dueDate ?? '—'}`);
    lines.push(`Currency: ${currencyCode}`);
    lines.push('');
    lines.push('Description | SKU | Quantity | Unit price | Line total');
    for (const line of invoice.lines) {
      lines.push(
        `${line.productName} | ${line.productSku} | ${line.quantity} | ${line.unitPrice} | ${line.lineTotal}`,
      );
    }
    lines.push('');
    lines.push(`Total: ${invoice.total}`);
    lines.push(`Paid: ${invoice.paid}`);
    lines.push(`Balance: ${invoice.balance}`);
    if (invoice.voidReason) lines.push(`Void reason: ${invoice.voidReason}`);
    lines.push('');
    lines.push(INVOICE_LABEL);

    const textStream = lines
      .map((line, index) => `BT /F1 10 Tf 50 ${760 - index * 14} Td (${escapePdf(line)}) Tj ET`)
      .join('\n');

    const vectorParts: string[] = [textStream];

    // Issued invoices carry a scannable operational QR code and Code-128 barcode.
    // Draft invoices intentionally omit both until issued and assigned a number.
    if (invoice.number) {
      const qrPayload = buildInvoiceQrPayload({
        number: invoice.number,
        total: invoice.total,
        currencyCode,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
      });
      vectorParts.push(renderPdfQr(qrPayload, 460, 705, 85));
      vectorParts.push(renderPdfCode128(invoice.number, 395, 670, 150, 22));
      vectorParts.push(
        `BT /F1 8 Tf 435 658 Td (${escapePdf(invoice.number)}) Tj ET`,
      );
    }

    return buildPdf(
      [
        { key: 'Title', value: `Invoice ${invoice.number ?? 'DRAFT'}` },
        { key: 'Author', value: organizationName },
        { key: 'Subject', value: INVOICE_LABEL },
      ],
      vectorParts.join('\n'),
    );
  }
}

/** Draws a scannable QR code as native PDF filled rectangles (`x y w h re f`). */
function renderPdfQr(payload: string, x: number, y: number, targetSizePt: number): string {
  const matrix = encodeQrMatrix(payload, { ecc: 'M', border: 1 });
  const modulePt = targetSizePt / matrix.size;
  const rects: string[] = ['q', '0 g'];
  for (let row = 0; row < matrix.size; row += 1) {
    const rowData = matrix.data[row];
    if (!rowData) continue;
    for (let col = 0; col < matrix.size; col += 1) {
      if (!rowData[col]) continue;
      const rx = (x + col * modulePt).toFixed(2);
      // PDF y-axis grows upward, so row 0 is at the top of the QR square.
      const ry = (y + (matrix.size - 1 - row) * modulePt).toFixed(2);
      const size = modulePt.toFixed(2);
      rects.push(`${rx} ${ry} ${size} ${size} re f`);
    }
  }
  rects.push('Q');
  return rects.join('\n');
}

/** Draws a scannable Code-128B barcode as native PDF filled rectangles. */
function renderPdfCode128(
  value: string,
  x: number,
  y: number,
  maxWidthPt: number,
  heightPt: number,
): string {
  const modules = encodeCode128B(value);
  const modulePt = Math.min(1.2, maxWidthPt / modules.length);
  const rects: string[] = ['q', '0 g'];
  let idx = 0;
  while (idx < modules.length) {
    if (!modules[idx]) {
      idx += 1;
      continue;
    }
    let run = 1;
    while (idx + run < modules.length && modules[idx + run]) {
      run += 1;
    }
    const rx = (x + idx * modulePt).toFixed(2);
    const rw = (run * modulePt).toFixed(2);
    rects.push(`${rx} ${y.toFixed(2)} ${rw} ${heightPt.toFixed(2)} re f`);
    idx += run;
  }
  rects.push('Q');
  return rects.join('\n');
}

function escapePdf(value: string): string {
  return value
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildPdf(info: readonly { key: string; value: string }[], stream: string): Buffer {
  const objects: string[] = [];
  const infoEntries = info.map((entry) => `/${entry.key} (${escapePdf(entry.value)})`).join(' ');
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  );
  objects.push(`<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objects.push(`<< ${infoEntries} >>`);

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}
