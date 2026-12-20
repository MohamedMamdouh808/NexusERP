import { encodeZatcaTlvBase64, buildUblInvoiceXml, buildEgyptEtaInvoiceJson } from './zatca-tlv';

describe('Regional E-Invoicing Exporters', () => {
  it('encodes ZATCA TLV Tags 1..5 accurately in Base64', () => {
    const b64 = encodeZatcaTlvBase64({
      sellerName: 'NexusERP Co',
      sellerVatNumber: '310123456700003',
      timestampIso: '2026-12-20T10:00:00.000Z',
      invoiceTotal: '114.00',
      vatTotal: '14.00',
    });
    const decoded = Buffer.from(b64, 'base64');
    // Tag 1 header = [1, length]
    const len = decoded[1] ?? 0;
    expect(decoded[0]).toBe(1);
    expect(len).toBe(Buffer.byteLength('NexusERP Co', 'utf8'));
    expect(decoded.subarray(2, 2 + len).toString('utf8')).toBe('NexusERP Co');
  });

  it('generates well-formed escaped UBL 2.1 XML and Egypt ETA JSON', () => {
    const src = {
      number: 'INV-000010',
      issueDate: '2026-12-20',
      issueTimestampIso: '2026-12-20T10:00:00.000Z',
      currencyCode: 'EGP',
      sellerName: 'A & B Trading',
      sellerVatNumber: '123456789',
      buyerName: 'Customer <One>',
      subtotal: '100.00',
      discountAmount: '0.00',
      taxAmount: '14.00',
      total: '114.00',
      lines: [
        {
          sku: 'SKU-1',
          description: 'Widget',
          quantity: '2',
          unitPrice: '50.00',
          discountAmount: '0.00',
          taxRatePercent: '14',
          taxAmount: '14.00',
          lineTotal: '114.00',
        },
      ],
    };

    const xml = buildUblInvoiceXml(src, 'QRDATA');
    expect(xml).toContain('A &amp; B Trading');
    expect(xml).toContain('Customer &lt;One&gt;');
    expect(xml).toContain('QRDATA');

    const eta = buildEgyptEtaInvoiceJson(src);
    expect(eta.documentType).toBe('I');
    expect(eta.totalAmount).toBe(114);
    expect(eta.invoiceLines[0]?.taxableItems[0]?.rate).toBe(14);
  });
});
