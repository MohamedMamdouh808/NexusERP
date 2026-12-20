/**
 * Pure deterministic Regional E-Invoicing exporters:
 *   1. ZATCA Phase 1/2 Tag-Length-Value (TLV) Base64 QR encoding
 *   2. UBL 2.1 XML invoice payload (ZATCA-compatible skeleton)
 *   3. Egypt ETA v1.0 JSON document payload
 */

export interface EInvoiceLineSource {
  readonly sku: string;
  readonly description: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discountAmount: string;
  readonly taxRatePercent: string;
  readonly taxAmount: string;
  readonly lineTotal: string;
}

export interface EInvoiceSource {
  readonly number: string;
  readonly issueDate: string;
  readonly issueTimestampIso: string;
  readonly currencyCode: string;
  readonly sellerName: string;
  readonly sellerVatNumber: string;
  readonly buyerName: string;
  readonly subtotal: string;
  readonly discountAmount: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly lines: readonly EInvoiceLineSource[];
}

function encodeTlvField(tag: number, value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

/**
 * Encodes ZATCA TLV Tags 1..5 to Base64:
 *   1: Seller Name
 *   2: Seller VAT Registration Number
 *   3: Timestamp (ISO-8601)
 *   4: Invoice Total (with VAT)
 *   5: VAT Total
 */
export function encodeZatcaTlvBase64(input: {
  sellerName: string;
  sellerVatNumber: string;
  timestampIso: string;
  invoiceTotal: string;
  vatTotal: string;
}): string {
  const buf = Buffer.concat([
    encodeTlvField(1, input.sellerName),
    encodeTlvField(2, input.sellerVatNumber),
    encodeTlvField(3, input.timestampIso),
    encodeTlvField(4, input.invoiceTotal),
    encodeTlvField(5, input.vatTotal),
  ]);
  return buf.toString('base64');
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function buildUblInvoiceXml(src: EInvoiceSource, qrBase64: string): string {
  const cur = escapeXml(src.currencyCode);
  const lineXml = src.lines
    .map(
      (line, idx) => `  <cac:InvoiceLine>
    <cbc:ID>${idx + 1}</cbc:ID>
    <cbc:InvoicedQuantity>${escapeXml(line.quantity)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${cur}">${escapeXml(line.lineTotal)}</cbc:LineExtensionAmount>
    <cac:TaxTotal>
      <cbc:TaxAmount currencyID="${cur}">${escapeXml(line.taxAmount)}</cbc:TaxAmount>
    </cac:TaxTotal>
    <cac:Item>
      <cbc:Name>${escapeXml(line.description)}</cbc:Name>
      <cac:SellersItemIdentification><cbc:ID>${escapeXml(line.sku)}</cbc:ID></cac:SellersItemIdentification>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="${cur}">${escapeXml(line.unitPrice)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>${escapeXml(src.number)}</cbc:ID>
  <cbc:IssueDate>${escapeXml(src.issueDate)}</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>${cur}</cbc:DocumentCurrencyCode>
  <cac:AdditionalDocumentReference>
    <cbc:ID>QR</cbc:ID>
    <cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${escapeXml(qrBase64)}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment>
  </cac:AdditionalDocumentReference>
  <cac:AccountingSupplierParty>
    <cac:Party><cac:PartyName><cbc:Name>${escapeXml(src.sellerName)}</cbc:Name></cac:PartyName></cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party><cac:PartyName><cbc:Name>${escapeXml(src.buyerName)}</cbc:Name></cac:PartyName></cac:Party>
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${cur}">${escapeXml(src.taxAmount)}</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${cur}">${escapeXml(src.subtotal)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${cur}">${escapeXml(src.subtotal)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${cur}">${escapeXml(src.total)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${cur}">${escapeXml(src.total)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${lineXml}
</Invoice>`;
}

export function buildEgyptEtaInvoiceJson(src: EInvoiceSource) {
  return {
    documentType: 'I',
    documentTypeVersion: '1.0',
    dateTimeIssued: src.issueTimestampIso,
    internalId: src.number,
    issuer: {
      name: src.sellerName,
      id: src.sellerVatNumber,
    },
    receiver: {
      name: src.buyerName,
    },
    currency: src.currencyCode,
    totalSalesAmount: Number(src.subtotal),
    totalDiscountAmount: Number(src.discountAmount),
    taxTotals: [{ taxType: 'T1', amount: Number(src.taxAmount) }],
    totalAmount: Number(src.total),
    invoiceLines: src.lines.map((line) => ({
      description: line.description,
      itemCode: line.sku,
      quantity: Number(line.quantity),
      unitValue: { currencySold: src.currencyCode, amountEGP: Number(line.unitPrice) },
      totalTaxableFees: 0,
      taxableItems: [
        {
          taxType: 'T1',
          subType: 'V009',
          rate: Number(line.taxRatePercent),
          amount: Number(line.taxAmount),
        },
      ],
      total: Number(line.lineTotal),
    })),
  };
}
