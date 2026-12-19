import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, FileScan, Upload } from 'lucide-react';

import { Badge, Button, Card, Select, ToastStack, useToasts } from '../../components/ui';
import {
  getAiAlerts,
  ocrSupplierBillImage,
  type AiAlertItem,
  type ExtractedBillResult,
} from '../../services/ai-client';
import { listContacts, type Contact } from '../../services/contacts-client';
import { createSupplierBill } from '../../services/ap-client';

function fileToResizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AiV2Panel() {
  const { t } = useTranslation();
  const { toasts, push, dismiss } = useToasts();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [alerts, setAlerts] = useState<AiAlertItem[]>([]);
  const [suppliers, setSuppliers] = useState<Contact[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [scanning, setScanning] = useState(false);
  const [savingBill, setSavingBill] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedBillResult | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([
      getAiAlerts(),
      listContacts({ role: 'supplier', status: 'active', page: 1, pageSize: 100 }),
    ]).then(([aRes, sRes]) => {
      if (!active) return;
      if (aRes.ok) setAlerts([...aRes.data.items]);
      if (sRes.ok) {
        setSuppliers([...sRes.data.items]);
        setSupplierId(sRes.data.items[0]?.id ?? '');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleFileChange(file: File | undefined) {
    if (!file) return;
    setScanning(true);
    setOcrError(null);
    setExtracted(null);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      const res = await ocrSupplierBillImage(dataUrl);
      if (!res.ok) {
        setOcrError(res.failure.message);
      } else {
        setExtracted(res.data);
        if (res.data.vendorName) {
          const match = suppliers.find((s) =>
            s.name.toLowerCase().includes(res.data.vendorName.toLowerCase()),
          );
          if (match) setSupplierId(match.id);
        }
      }
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Unable to scan image.');
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function handleSaveDraftBill() {
    if (!extracted || !supplierId) return;
    setSavingBill(true);
    const res = await createSupplierBill({
      supplierId,
      purchaseOrderId: null,
      supplierInvoiceRef: extracted.invoiceRef,
      billDate: extracted.billDate,
      dueDate: extracted.dueDate,
      notes: extracted.notes,
      lines: extracted.lines.map((line) => ({
        productId: null,
        description: line.description,
        quantity: line.quantity,
        unitCost: line.unitCost,
        taxRateSnapshot: line.taxPercent,
      })),
    });
    setSavingBill(false);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    push('success', t('ai.v2.ocrSaved', { number: res.data.number }));
    setExtracted(null);
  }

  return (
    <div className="ai-v2-strip">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <Card>
        <div className="ai-v2-header">
          <AlertTriangle size={16} aria-hidden="true" />
          <h2>{t('ai.v2.alertsTitle')}</h2>
          <Badge tone={alerts.length > 0 ? 'warning' : 'success'}>{alerts.length}</Badge>
        </div>
        {alerts.length === 0 ? (
          <p className="pos-muted">{t('ai.v2.noAlerts')}</p>
        ) : (
          <ul className="ai-alerts-list">
            {alerts.map((alert) => (
              <li key={alert.id} className="ai-alert-row">
                <div>
                  <Badge
                    tone={
                      alert.severity === 'critical'
                        ? 'destructive'
                        : alert.severity === 'warning'
                          ? 'warning'
                          : 'info'
                    }
                  >
                    {alert.severity}
                  </Badge>
                  <strong>{alert.title}</strong>
                  <span className="pos-muted">{alert.detail}</span>
                </div>
                <Link className="breadcrumb__link" to={alert.path}>
                  {t('ai.openRecord')}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <div className="ai-v2-header">
          <FileScan size={16} aria-hidden="true" />
          <h2>{t('ai.v2.ocrTitle')}</h2>
        </div>
        <p className="pos-muted">{t('ai.v2.ocrSubtitle')}</p>

        <div className="ai-ocr-actions">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
          <Button
            variant="secondary"
            disabled={scanning}
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={15} aria-hidden="true" />
            <span>{scanning ? t('ai.v2.ocrScanning') : t('ai.v2.ocrUpload')}</span>
          </Button>
          {extracted && (
            <Button variant="default" onClick={() => setExtracted(null)}>
              {t('ai.v2.ocrClear')}
            </Button>
          )}
        </div>

        {ocrError && <p className="pos-error" role="alert">{ocrError}</p>}

        {extracted && (
          <div className="ai-ocr-preview">
            <div className="ai-ocr-meta">
              <span><strong>{t('ai.v2.ocrInvoiceRef')}:</strong> {extracted.invoiceRef || '—'}</span>
              <span><strong>{t('ai.v2.ocrBillDate')}:</strong> {extracted.billDate}</span>
              <span><strong>{t('ai.v2.ocrDueDate')}:</strong> {extracted.dueDate}</span>
            </div>
            <Select
              id="ai-ocr-supplier"
              label={t('ai.v2.ocrSupplier')}
              value={supplierId}
              options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(e) => setSupplierId(e.target.value)}
            />
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('products.priceLists.descriptionLabel')}</th>
                    <th className="numeric-cell">{t('sales.lines.quantity')}</th>
                    <th className="numeric-cell">{t('sales.lines.unitPrice')}</th>
                    <th className="numeric-cell">{t('sales.pos.tax')} %</th>
                  </tr>
                </thead>
                <tbody>
                  {extracted.lines.map((line, i) => (
                    <tr key={`${line.description}-${i}`}>
                      <td>{line.description}</td>
                      <td className="numeric-cell">{line.quantity}</td>
                      <td className="numeric-cell">{line.unitCost}</td>
                      <td className="numeric-cell">{line.taxPercent}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button
              variant="primary"
              disabled={!supplierId || savingBill}
              onClick={() => void handleSaveDraftBill()}
            >
              {savingBill ? t('ai.v2.ocrSaving') : t('ai.v2.ocrSaveDraft')}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
