import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';

import { Button, Card } from '../../components/ui';
import { QrCodeSvg } from '../../components/codes';
import { exportEInvoice, type EInvoiceExportResult } from '../../services/wave4-client';

export function EinvoicingCard({ invoiceId }: { invoiceId: string }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<EInvoiceExportResult | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleExport(format: 'zatca' | 'eta') {
    setLoading(true);
    const res = await exportEInvoice(invoiceId, format);
    setLoading(false);
    if (!res.ok) return;
    setPreview(res.data);

    const blob = new Blob([res.data.content], { type: res.data.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.data.filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card title={t('invoicing.einvoice.title')}>
      <p className="pos-muted">{t('invoicing.einvoice.description')}</p>
      <div className="wave1-row-actions">
        <Button variant="secondary" disabled={loading} onClick={() => void handleExport('zatca')}>
          <Download size={14} aria-hidden="true" />
          <span>{t('invoicing.einvoice.downloadZatca')}</span>
        </Button>
        <Button variant="secondary" disabled={loading} onClick={() => void handleExport('eta')}>
          <Download size={14} aria-hidden="true" />
          <span>{t('invoicing.einvoice.downloadEta')}</span>
        </Button>
      </div>
      {preview && (
        <div className="wave4-einvoice-preview">
          <QrCodeSvg value={preview.tlvQrBase64} size={112} label="ZATCA TLV QR code" />
          <div className="wave4-einvoice-meta">
            <strong>{preview.filename}</strong>
            <span className="pos-muted">{t('invoicing.einvoice.qrCaption')}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
