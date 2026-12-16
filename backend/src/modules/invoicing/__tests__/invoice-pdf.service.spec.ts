import { InvoicePdfService } from '../invoice-pdf.service';
import { INVOICE_LABEL, type InvoiceDetailResponse } from '../dto/invoice-response.dto';

function makeInvoice(overrides: Partial<InvoiceDetailResponse> = {}): InvoiceDetailResponse {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    number: 'INV-000042',
    orderId: '00000000-0000-4000-8000-000000000003',
    orderNumber: 'SO-000042',
    customerId: '00000000-0000-4000-8000-000000000004',
    customerName: 'Acme Corp',
    status: 'ISSUED',
    issueDate: '2026-12-01',
    dueDate: '2026-12-31',
    total: '1250.00',
    paid: '0.00',
    balance: '1250.00',
    isOverdue: false,
    voidReason: null,
    voidedAt: null,
    voidedBy: null,
    version: 1,
    label: INVOICE_LABEL,
    lines: [
      {
        id: '00000000-0000-4000-8000-000000000005',
        productId: '00000000-0000-4000-8000-000000000006',
        productName: 'Widget Pro',
        productSku: 'WDG-001',
        quantity: '10.000',
        unitPrice: '125.0000',
        lineTotal: '1250.00',
      },
    ],
    paymentsApplied: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('InvoicePdfService', () => {
  const service = new InvoicePdfService();

  it('embeds vector QR and Code-128 barcode rectangles for issued invoices', () => {
    const buffer = service.render(makeInvoice(), 'Nexus Demo', 'USD');
    const text = buffer.toString('ascii');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain(INVOICE_LABEL);
    expect(text).toContain('Invoice INV-000042');
    // Vector drawing commands for QR + Code-128 modules
    expect(text).toContain('re f');
  });

  it('omits QR and Code-128 barcode for DRAFT invoices without a number', () => {
    const buffer = service.render(
      makeInvoice({ number: null, status: 'DRAFT', issueDate: null }),
      'Nexus Demo',
      'USD',
    );
    const text = buffer.toString('ascii');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('Invoice DRAFT');
    expect(text).not.toContain('re f');
  });
});
