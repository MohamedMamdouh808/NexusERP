import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  INVOICING_PERMISSIONS,
  PAYMENT_PERMISSIONS,
  PRODUCT_PERMISSIONS,
  parseScannedCode,
} from '@nexuserp/shared';

import { Badge, Button, Dialog, Input } from '../ui';
import { hasPermission, useSession } from '../../services/auth-session';
import { getProductByCode, type Product } from '../../services/products-client';
import { getInvoiceByNumber } from '../../services/invoicing-client';
import { getMemberByBadge, type StaffBadgeLookup } from '../../services/administration-client';
import type { Invoice } from '../../services/catalog-service';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';

const LazyCameraScanner = lazy(() =>
  import('./camera-scanner').then((mod) => ({ default: mod.CameraScanner })),
);

export type QuickScanMode = 'any' | 'product' | 'invoice' | 'user' | 'raw';

export interface QuickScanModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Restricts or specializes scan behavior (default `'any'` global lookup). */
  readonly mode?: QuickScanMode;
  readonly title?: string;
  /** Called when `mode === 'raw'` (e.g., filling the Barcode input on Product form). */
  readonly onRawScanned?: (value: string) => void;
  /** Called when a product is resolved in contextual flows (Sales/Purchasing/Inventory). */
  readonly onProductResolved?: (product: Product) => void;
  /** Called when an invoice is resolved in contextual flows (Record Payment). */
  readonly onInvoiceResolved?: (invoice: Invoice) => void;
}

type ResolvedPayload =
  | { readonly kind: 'product'; readonly product: Product }
  | { readonly kind: 'invoice'; readonly invoice: Invoice }
  | { readonly kind: 'user'; readonly member: StaffBadgeLookup };

export function QuickScanModal({
  open,
  onClose,
  mode = 'any',
  title,
  onRawScanned,
  onProductResolved,
  onInvoiceResolved,
}: QuickScanModalProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = useSession();
  const currency = useOrganizationCurrency();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [manualValue, setManualValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resolved, setResolved] = useState<ResolvedPayload | null>(null);

  const canReadProducts = hasPermission(session, PRODUCT_PERMISSIONS.read);
  const canReadInvoices = hasPermission(session, INVOICING_PERMISSIONS.read);
  const canRecordPayments = hasPermission(session, PAYMENT_PERMISSIONS.record);
  const canManageUsers = hasPermission(session, 'users.manage');

  useEffect(() => {
    if (open) {
      setManualValue('');
      setError('');
      setResolved(null);
      setCameraOpen(false);
      // Auto-focus manual/USB wedge input so handheld scanners work immediately
      window.setTimeout(() => inputRef.current?.focus(), 60);
    } else {
      setCameraOpen(false);
    }
  }, [open]);

  async function resolveRaw(rawInput: string) {
    const trimmed = rawInput.trim();
    if (trimmed === '') return;

    setError('');
    setResolved(null);

    if (mode === 'raw') {
      onRawScanned?.(trimmed);
      onClose();
      return;
    }

    const parsed = parseScannedCode(trimmed);
    if (!parsed) return;

    // Contextual product mode: treat any non-empty scan as a product code
    const targetKind =
      mode === 'product'
        ? 'product'
        : mode === 'invoice'
          ? 'invoice'
          : mode === 'user'
            ? 'user'
            : parsed.kind;

    setLoading(true);
    try {
      if (targetKind === 'product') {
        if (!canReadProducts) {
          setError(t('common.codes.noPermission'));
          return;
        }
        const code = parsed.kind === 'product' ? parsed.code : trimmed;
        const result = await getProductByCode(code);
        if (!result.ok) {
          setError(t('common.codes.notFound', { code }));
          return;
        }
        if (onProductResolved) {
          onProductResolved(result.data);
          setManualValue('');
          if (mode === 'product') {
            onClose();
            return;
          }
        }
        setResolved({ kind: 'product', product: result.data });
        return;
      }

      if (targetKind === 'invoice') {
        if (!canReadInvoices) {
          setError(t('common.codes.noPermission'));
          return;
        }
        const invoiceNumber = parsed.kind === 'invoice' ? parsed.number : trimmed.toUpperCase();
        const result = await getInvoiceByNumber(invoiceNumber);
        if (!result.ok) {
          setError(t('common.codes.notFound', { code: invoiceNumber }));
          return;
        }
        if (onInvoiceResolved) {
          onInvoiceResolved(result.data);
          onClose();
          return;
        }
        setResolved({ kind: 'invoice', invoice: result.data });
        return;
      }

      if (targetKind === 'user') {
        const badgeCode = parsed.kind === 'user' ? parsed.badgeCode : trimmed.toUpperCase();
        // Self lookup works for every signed-in user without users.manage
        if (
          session.status === 'signed-in' &&
          session.membership.badgeCode &&
          session.membership.badgeCode.toUpperCase() === badgeCode
        ) {
          setResolved({
            kind: 'user',
            member: {
              id: session.membership.id,
              userId: session.user.id,
              badgeCode: session.membership.badgeCode,
              email: session.user.email,
              name: session.membership.name ?? null,
              displayName: session.membership.name ?? session.user.email,
              organizationName: session.organization.name,
              isActive: true,
              status: 'ACTIVE',
              roles: session.membership.roles,
              createdAt: '',
            },
          });
          return;
        }
        if (!canManageUsers) {
          setError(t('common.codes.noPermission'));
          return;
        }
        const result = await getMemberByBadge(badgeCode);
        if (!result.ok) {
          setError(t('common.codes.notFound', { code: badgeCode }));
          return;
        }
        setResolved({ kind: 'user', member: result.data });
      }
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void resolveRaw(manualValue);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title ?? t('common.codes.scanModalTitle')}
      actions={
        <Button type="button" onClick={onClose}>
          {t('common.actions.close')}
        </Button>
      }
    >
      <div className="quick-scan-modal">
        <form className="quick-scan-modal__form" onSubmit={handleSubmit}>
          <Input
            ref={inputRef}
            id="quick-scan-input"
            label={t('common.codes.scanInputLabel')}
            value={manualValue}
            onChange={(e) => setManualValue(e.target.value)}
            placeholder={t('common.codes.scanInputPlaceholder')}
            autoComplete="off"
          />
          <div className="quick-scan-modal__actions">
            <Button type="submit" variant="primary" loading={loading} disabled={loading || manualValue.trim() === ''}>
              {t('common.codes.lookup')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCameraOpen((prev) => !prev)}
            >
              {cameraOpen ? t('common.codes.stopCamera') : t('common.codes.useCamera')}
            </Button>
          </div>
        </form>

        {cameraOpen && (
          <Suspense fallback={<p className="quick-scan-modal__status">{t('common.codes.startingCamera')}</p>}>
            <LazyCameraScanner
              active={open && cameraOpen}
              onDetected={(raw) => {
                setManualValue(raw);
                void resolveRaw(raw);
              }}
            />
          </Suspense>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        {resolved?.kind === 'product' && (
          <div className="quick-scan-result">
            <div className="quick-scan-result__header">
              <strong>{resolved.product.name}</strong>
              <Badge tone={resolved.product.isArchived ? 'neutral' : 'success'}>
                {resolved.product.isArchived ? t('products.status.archived') : t('products.status.active')}
              </Badge>
            </div>
            <p className="quick-scan-result__meta" dir="ltr">
              SKU: {resolved.product.sku}
              {resolved.product.barcode ? ` · ${resolved.product.barcode}` : ''}
            </p>
            <p className="quick-scan-result__meta">
              {t('products.detail.sellingPrice')}: {formatMoneyLocalized(resolved.product.sellingPrice, currency)}
            </p>
            <div className="quick-scan-result__buttons">
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  onClose();
                  navigate(`/products/${resolved.product.id}`);
                }}
              >
                {t('common.codes.openProduct')}
              </Button>
            </div>
          </div>
        )}

        {resolved?.kind === 'invoice' && (
          <div className="quick-scan-result">
            <div className="quick-scan-result__header">
              <strong dir="ltr">{resolved.invoice.number ?? 'DRAFT'}</strong>
              <Badge status={resolved.invoice.status}>
                {t(`invoicing.status.${resolved.invoice.status}`)}
              </Badge>
            </div>
            <p className="quick-scan-result__meta">{resolved.invoice.customerName}</p>
            <p className="quick-scan-result__meta">
              {t('invoicing.detail.total')}: {formatMoneyLocalized(resolved.invoice.total, currency)} ·{' '}
              {t('invoicing.detail.balance')}: {formatMoneyLocalized(resolved.invoice.balance, currency)}
            </p>
            <div className="quick-scan-result__buttons">
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  onClose();
                  navigate(`/invoicing/${resolved.invoice.id}`);
                }}
              >
                {t('common.codes.openInvoice')}
              </Button>
              {canRecordPayments &&
                ['ISSUED', 'PARTIALLY_PAID'].includes(resolved.invoice.status) && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      onClose();
                      navigate(
                        `/invoicing/payments/new?customerId=${encodeURIComponent(resolved.invoice.customerId)}&invoiceId=${encodeURIComponent(resolved.invoice.id)}`,
                      );
                    }}
                  >
                    {t('common.codes.recordPayment')}
                  </Button>
                )}
            </div>
          </div>
        )}

        {resolved?.kind === 'user' && (
          <div className="quick-scan-result">
            <div className="quick-scan-result__header">
              <strong>{resolved.member.displayName}</strong>
              <Badge tone={resolved.member.isActive ? 'success' : 'destructive'}>
                {resolved.member.isActive
                  ? t('administration.users.userStatus.USER_ACTIVE')
                  : t('administration.users.userStatus.USER_DEACTIVATED')}
              </Badge>
            </div>
            <p className="quick-scan-result__meta">{resolved.member.email}</p>
            {resolved.member.badgeCode && (
              <p className="quick-scan-result__meta" dir="ltr">
                {resolved.member.badgeCode}
              </p>
            )}
            <div className="role-badges">
              {resolved.member.roles.map((role) => (
                <Badge key={role.id} tone="info">
                  {role.name}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
