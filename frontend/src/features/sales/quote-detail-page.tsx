import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { QUOTE_PERMISSIONS, type QuotationLineDto, type QuotationStatus } from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Badge,
  Button,
  Card,
  DataTable,
  ErrorState,
  Skeleton,
  ToastStack,
  useToasts,
  type Column,
  type StatusTone,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { hasPermission, useSession } from '../../services/auth-session';
import * as quotesClient from '../../services/quotes-client';

const QUOTE_TONES: Record<QuotationStatus, StatusTone> = {
  DRAFT: 'neutral',
  SENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'destructive',
  EXPIRED: 'warning',
  CONVERTED: 'success',
};

export function QuoteDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();

  const canWrite = hasPermission(session, QUOTE_PERMISSIONS.write);
  const canConvert = hasPermission(session, QUOTE_PERMISSIONS.convert);

  const query = useQuery({
    queryKey: ['quotes', id],
    queryFn: async () => {
      const result = await quotesClient.getQuotation(id);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    enabled: Boolean(id),
  });

  const noticeConsumed = useRef(false);
  useEffect(() => {
    const state = location.state;
    if (noticeConsumed.current || !state || typeof state !== 'object' || !('notice' in state)) return;
    noticeConsumed.current = true;
    push('success', String((state as { notice: unknown }).notice));
    navigate(location.pathname, { replace: true });
  }, [location.state, location.pathname, navigate, push]);

  const statusMutation = useMutation({
    mutationFn: async (next: 'SENT' | 'ACCEPTED' | 'REJECTED') => {
      if (!query.data) throw new Error('Quotation not loaded');
      const result = await quotesClient.changeQuotationStatus(query.data.id, next, query.data.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      push('success', t('sales.quotes.statusUpdatedToast', { status: t(`sales.quotes.status.${updated.status}`) }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.quotes.saveError')),
  });

  const convertMutation = useMutation({
    mutationFn: async () => {
      if (!query.data) throw new Error('Quotation not loaded');
      const result = await quotesClient.convertQuotationToSalesOrder(query.data.id, query.data.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: ['sales'] });
      navigate(`/sales/${res.salesOrderId}`, {
        state: { notice: t('sales.quotes.convertedToast', { number: res.salesOrderNumber }) },
      });
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.quotes.convertError')),
  });

  if (query.isPending) {
    return (
      <section className="sales-page">
        <PageHeader title={t('sales.quotes.detailTitle')} />
        <Card><Skeleton label={t('sales.quotes.loading')} /></Card>
      </section>
    );
  }
  if (query.isError || !query.data) {
    return (
      <section className="sales-page">
        <PageHeader title={t('sales.quotes.detailTitle')} />
        <Card><ErrorState message={t('sales.quotes.loadError')} onRetry={() => void query.refetch()} /></Card>
      </section>
    );
  }

  const quote = query.data;
  const lineColumns: Column<QuotationLineDto>[] = [
    {
      key: 'productName',
      header: t('ui.lineItems.columnProduct'),
      render: (line) => (
        <>
          <span className="doc-number">{line.productSku}</span> — {line.productName}
        </>
      ),
    },
    { key: 'quantity', header: t('ui.lineItems.columnQuantity'), numeric: true },
    {
      key: 'unitPrice',
      header: t('sales.form.unitPriceLabel'),
      numeric: true,
      render: (line) => formatMoneyLocalized(line.unitPrice, currency, 4),
    },
    {
      key: 'discountPercent',
      header: t('ui.lineItems.columnDiscount'),
      numeric: true,
      render: (line) => `${line.discountPercent}%`,
    },
    {
      key: 'taxRateSnapshot',
      header: t('ui.lineItems.columnTax'),
      numeric: true,
      render: (line) => `${line.taxRateSnapshot}%`,
    },
    {
      key: 'lineTotal',
      header: t('ui.lineItems.columnLineTotal'),
      numeric: true,
      render: (line) => formatMoneyLocalized(line.lineTotal, currency, 2),
    },
  ];

  const hasBreakdown =
    Number(quote.discountAmount) > 0 || Number(quote.taxAmount) > 0;

  return (
    <section className="sales-page" aria-label={quote.number}>
      <PageHeader
        title={quote.number}
        description={t('sales.quotes.detailDescription')}
        primaryAction={
          <div className="invoice-header-actions no-print">
            <Badge tone={QUOTE_TONES[quote.status]}>{t(`sales.quotes.status.${quote.status}`)}</Badge>
            {canWrite && quote.status === 'DRAFT' && (
              <Button disabled={statusMutation.isPending} onClick={() => statusMutation.mutate('SENT')}>
                {t('sales.quotes.actions.markSent')}
              </Button>
            )}
            {canWrite && ['DRAFT', 'SENT'].includes(quote.status) && (
              <>
                <Button disabled={statusMutation.isPending} onClick={() => statusMutation.mutate('ACCEPTED')}>
                  {t('sales.quotes.actions.accept')}
                </Button>
                <Button disabled={statusMutation.isPending} onClick={() => statusMutation.mutate('REJECTED')}>
                  {t('sales.quotes.actions.reject')}
                </Button>
              </>
            )}
            {canConvert && !['REJECTED', 'EXPIRED', 'CONVERTED'].includes(quote.status) && (
              <Button
                variant="primary"
                loading={convertMutation.isPending}
                disabled={convertMutation.isPending}
                onClick={() => convertMutation.mutate()}
              >
                {t('sales.quotes.convertToOrder')}
              </Button>
            )}
            <Button onClick={() => window.print()}>{t('invoicing.detail.print')}</Button>
          </div>
        }
      />

      <Card title={t('sales.quotes.summaryTitle')}>
        <dl className="invoice-details-grid">
          <div>
            <dt>{t('sales.quotes.columns.customer')}</dt>
            <dd>{quote.customerName}</dd>
          </div>
          <div>
            <dt>{t('sales.quotes.columns.warehouse')}</dt>
            <dd>{quote.warehouseName}</dd>
          </div>
          <div>
            <dt>{t('sales.quotes.fields.quoteDate')}</dt>
            <dd>{quote.quoteDate}</dd>
          </div>
          <div>
            <dt>{t('sales.quotes.fields.validUntil')}</dt>
            <dd>{quote.validUntil ?? '—'}</dd>
          </div>
          {quote.convertedSalesOrderId && (
            <div>
              <dt>{t('sales.quotes.convertedOrder')}</dt>
              <dd>
                <Link className="doc-number" to={`/sales/${quote.convertedSalesOrderId}`}>
                  {t('sales.quotes.viewSalesOrder')}
                </Link>
              </dd>
            </div>
          )}
          {quote.notes && (
            <div>
              <dt>{t('sales.form.notes')}</dt>
              <dd>{quote.notes}</dd>
            </div>
          )}
        </dl>
      </Card>

      <Card title={t('ui.lineItems.title')}>
        <DataTable<QuotationLineDto>
          columns={lineColumns}
          data={quote.lines}
          total={quote.lines.length}
          page={1}
          pageSize={Math.max(quote.lines.length, 1)}
          hidePager
        />
        <div className="invoice-totals">
          {hasBreakdown && (
            <>
              <span>{t('ui.lineItems.subtotal')}</span>
              <strong className="numeric-cell">{formatMoneyLocalized(quote.subtotal, currency, 2)}</strong>
              {Number(quote.discountAmount) > 0 && (
                <>
                  <span>{t('ui.lineItems.discount')}</span>
                  <strong className="numeric-cell">-{formatMoneyLocalized(quote.discountAmount, currency, 2)}</strong>
                </>
              )}
              {Number(quote.taxAmount) > 0 && (
                <>
                  <span>{t('ui.lineItems.tax')}</span>
                  <strong className="numeric-cell">{formatMoneyLocalized(quote.taxAmount, currency, 2)}</strong>
                </>
              )}
            </>
          )}
          <span className="invoice-totals__balance-label">{t('ui.lineItems.orderTotal')}</span>
          <strong className="invoice-totals__balance-value numeric-cell">
            {formatMoneyLocalized(quote.total, currency, 2)}
          </strong>
        </div>
      </Card>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
