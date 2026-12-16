/**
 * Generates and prints a single-page, real-world Payment Receipt in an
 * isolated print iframe so no app chrome, sidebars, or duplicate detail cards
 * appear on paper/PDF.
 */

export interface PrintableReceiptAllocation {
  readonly invoiceNumber: string;
  readonly amountFormatted: string;
  readonly reversed: boolean;
}

export interface PrintablePaymentReceipt {
  readonly organizationName: string;
  readonly receiptNumber: string;
  readonly paymentDate: string;
  readonly customerName: string;
  readonly methodLabel: string;
  readonly amountFormatted: string;
  readonly reference: string;
  readonly status: 'RECORDED' | 'REVERSED';
  readonly statusLabel: string;
  readonly reversalReason?: string | null;
  readonly reversedOn?: string | null;
  readonly allocations: readonly PrintableReceiptAllocation[];
  readonly totalAllocatedFormatted: string;
  readonly dir?: 'ltr' | 'rtl';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function readReceiptPalette() {
  const styles = getComputedStyle(document.documentElement);
  const tok = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    primary: tok('--color-primary', 'royalblue'),
    card: tok('--color-card', 'white'),
    surface: tok('--color-background', 'whitesmoke'),
    muted: tok('--color-muted', 'whitesmoke'),
    foreground: tok('--color-foreground', 'black'),
    mutedForeground: tok('--color-muted-foreground', 'slategray'),
    border: tok('--color-border', 'gainsboro'),
    successBg: tok('--color-success-tint', 'honeydew'),
    successText: tok('--color-on-success-tint', 'forestgreen'),
    dangerBg: tok('--color-destructive-tint', 'mistyrose'),
    dangerText: tok('--color-on-destructive-tint', 'crimson'),
    dangerBorder: tok('--color-destructive', 'crimson'),
  };
}

export function buildPaymentReceiptHtml(receipt: PrintablePaymentReceipt): string {
  const dir = receipt.dir ?? (document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');
  const isReversed = receipt.status === 'REVERSED';
  const p = readReceiptPalette();
  const statusBg = isReversed ? p.dangerBg : p.successBg;
  const statusColor = isReversed ? p.dangerText : p.successText;
  const amountLabel = isReversed ? 'Payment Amount (Reversed)' : 'Amount Received';

  const allocationRows =
    receipt.allocations.length === 0
      ? `<tr><td colspan="3" class="empty-cell">No invoice allocations recorded.</td></tr>`
      : receipt.allocations
          .map(
            (row) => `
          <tr>
            <td class="mono">${escapeHtml(row.invoiceNumber)}</td>
            <td>
              <span class="pill ${row.reversed ? 'pill--reversed' : 'pill--applied'}">
                ${row.reversed ? 'Reversed' : 'Applied'}
              </span>
            </td>
            <td class="num mono">${escapeHtml(row.amountFormatted)}</td>
          </tr>`,
          )
          .join('');

  const reversalBanner =
    isReversed && (receipt.reversalReason || receipt.reversedOn)
      ? `<div class="reversal-banner">
          <strong>Payment Reversed${receipt.reversedOn ? ` on ${escapeHtml(receipt.reversedOn)}` : ''}</strong>
          ${receipt.reversalReason ? `<span>${escapeHtml(receipt.reversalReason)}</span>` : ''}
        </div>`
      : '';

  return `<!doctype html>
<html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}">
  <head>
    <meta charset="utf-8" />
    <title>Payment Receipt — ${escapeHtml(receipt.receiptNumber)}</title>
    <style>
      @page {
        size: A4 portrait;
        margin: 12mm;
      }
      * {
        box-sizing: border-box;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: white;
        color: ${p.foreground};
        font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        line-height: 1.5;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .receipt-page {
        max-width: 720px;
        margin: 0 auto;
        border: 1px solid ${p.border};
        border-radius: 12px;
        overflow: hidden;
        background: white;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .receipt-accent {
        height: 6px;
        background: ${p.primary};
      }
      .receipt-body {
        padding: 28px 32px 24px;
      }
      .receipt-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 24px;
        padding-bottom: 20px;
        border-bottom: 1px solid ${p.border};
      }
      .org-name {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        color: ${p.foreground};
        letter-spacing: -0.01em;
      }
      .doc-kicker {
        margin: 4px 0 0;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: ${p.primary};
      }
      .receipt-meta {
        text-align: end;
      }
      .receipt-number {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 16px;
        font-weight: 700;
        color: ${p.foreground};
        direction: ltr;
        unicode-bidi: isolate;
      }
      .receipt-date {
        margin-top: 4px;
        font-size: 12px;
        color: ${p.mutedForeground};
      }
      .status-pill {
        display: inline-block;
        margin-top: 8px;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        background: ${statusBg};
        color: ${statusColor};
      }
      .amount-box {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        margin: 20px 0;
        padding: 18px 22px;
        border-radius: 10px;
        border: 1px solid ${p.border};
        background: ${p.surface};
      }
      .amount-label {
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${p.mutedForeground};
      }
      .amount-value {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 26px;
        font-weight: 700;
        color: ${isReversed ? p.dangerText : p.foreground};
        text-decoration: ${isReversed ? 'line-through' : 'none'};
        direction: ltr;
        unicode-bidi: isolate;
      }
      .reversal-banner {
        display: flex;
        flex-direction: column;
        gap: 2px;
        margin: 0 0 18px;
        padding: 10px 14px;
        border-radius: 8px;
        border: 1px solid ${p.dangerBorder};
        background: ${p.dangerBg};
        color: ${p.dangerText};
        font-size: 12px;
      }
      .details-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px 24px;
        margin: 0 0 22px;
        padding-bottom: 20px;
        border-bottom: 1px dashed ${p.border};
      }
      .detail-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .detail-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${p.mutedForeground};
      }
      .detail-value {
        font-size: 14px;
        font-weight: 600;
        color: ${p.foreground};
      }
      .section-title {
        margin: 0 0 10px;
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${p.mutedForeground};
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 24px;
      }
      th, td {
        padding: 9px 12px;
        border-bottom: 1px solid ${p.border};
        text-align: start;
      }
      th {
        background: ${p.muted};
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: ${p.mutedForeground};
      }
      th.num, td.num {
        text-align: end;
      }
      .mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        direction: ltr;
        unicode-bidi: isolate;
      }
      .empty-cell {
        text-align: center;
        color: ${p.mutedForeground};
        padding: 16px;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }
      .pill--applied {
        background: ${p.successBg};
        color: ${p.successText};
      }
      .pill--reversed {
        background: ${p.dangerBg};
        color: ${p.dangerText};
      }
      tfoot td {
        border-top: 2px solid ${p.border};
        border-bottom: 0;
        font-weight: 700;
        font-size: 14px;
        color: ${p.foreground};
        padding-top: 10px;
      }
      .signatures {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 32px;
        margin-top: 28px;
        padding-top: 12px;
      }
      .sig-line {
        padding-top: 28px;
        border-bottom: 1px solid ${p.border};
      }
      .sig-label {
        margin-top: 6px;
        font-size: 11px;
        color: ${p.mutedForeground};
      }
      .receipt-footer {
        margin-top: 22px;
        padding-top: 12px;
        border-top: 1px solid ${p.border};
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        font-size: 11px;
        color: ${p.mutedForeground};
      }
    </style>
  </head>
  <body>
    <article class="receipt-page">
      <div class="receipt-accent"></div>
      <div class="receipt-body">
        <header class="receipt-header">
          <div>
            <h1 class="org-name">${escapeHtml(receipt.organizationName || 'NexusERP')}</h1>
            <p class="doc-kicker">Official Payment Receipt</p>
          </div>
          <div class="receipt-meta">
            <div class="receipt-number">${escapeHtml(receipt.receiptNumber)}</div>
            <div class="receipt-date">${escapeHtml(receipt.paymentDate)}</div>
            <span class="status-pill">${escapeHtml(receipt.statusLabel)}</span>
          </div>
        </header>

        <section class="amount-box">
          <span class="amount-label">${escapeHtml(amountLabel)}</span>
          <span class="amount-value">${escapeHtml(receipt.amountFormatted)}</span>
        </section>

        ${reversalBanner}

        <section class="details-grid">
          <div class="detail-item">
            <span class="detail-label">Received From</span>
            <span class="detail-value">${escapeHtml(receipt.customerName)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Payment Method</span>
            <span class="detail-value">${escapeHtml(receipt.methodLabel)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Payment Date</span>
            <span class="detail-value">${escapeHtml(receipt.paymentDate)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Reference</span>
            <span class="detail-value">${escapeHtml(receipt.reference)}</span>
          </div>
        </section>

        <h2 class="section-title">Applied Invoices</h2>
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Status</th>
              <th class="num">Amount Allocated</th>
            </tr>
          </thead>
          <tbody>
            ${allocationRows}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2">Total Allocated</td>
              <td class="num mono">${escapeHtml(receipt.totalAllocatedFormatted)}</td>
            </tr>
          </tfoot>
        </table>

        <section class="signatures">
          <div>
            <div class="sig-line"></div>
            <div class="sig-label">Received By (${escapeHtml(receipt.organizationName || 'NexusERP')})</div>
          </div>
          <div>
            <div class="sig-line"></div>
            <div class="sig-label">Customer Acknowledgment (${escapeHtml(receipt.customerName)})</div>
          </div>
        </section>

        <footer class="receipt-footer">
          <span>No tax-compliance claim. Payment receipt is not an invoice.</span>
          <span class="mono">${escapeHtml(receipt.receiptNumber)}</span>
        </footer>
      </div>
    </article>
  </body>
</html>`;
}

export function printPaymentReceipt(receipt: PrintablePaymentReceipt): void {
  const html = buildPaymentReceiptHtml(receipt);
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc || typeof win.print !== 'function') {
    iframe.remove();
    window.print();
    return;
  }

  const cleanup = () => {
    iframe.remove();
  };

  doc.open();
  doc.write(html);
  doc.close();

  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 60_000);
    }
  }, 50);
}
