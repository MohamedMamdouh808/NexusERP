import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { PageHeader } from '../../components/shell/page-header';
import { Card, DataTable, ErrorState, Skeleton } from '../../components/ui';
import type { Column } from '../../components/ui';
import { getDocumentStatuses, type DocumentStatusesResponse } from '../../services/reports-client';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';

interface StatusRow {
  readonly document: string;
  readonly status: string;
  readonly count: number;
  readonly totalAmount: string | null;
  readonly to: string | null;
}

/** Where a status row drills down, when the list page supports a status filter. */
function drillDown(document: string, status: string): string | null {
  switch (document) {
    case 'salesOrders':
      return `/sales?status=${encodeURIComponent(status)}`;
    case 'purchaseOrders':
      return `/purchasing?status=${encodeURIComponent(status)}`;
    case 'invoices':
      return `/invoicing?status=${encodeURIComponent(status)}`;
    case 'payments':
      return status === 'REVERSED' ? '/invoicing/payments' : '/invoicing/payments';
    default:
      return null;
  }
}

const DOCUMENT_LABELS: Record<string, string> = {
  purchaseOrders: 'reports.documentStatuses.purchaseOrders',
  salesOrders: 'reports.documentStatuses.salesOrders',
  invoices: 'reports.documentStatuses.invoices',
  payments: 'reports.documentStatuses.payments',
  shipments: 'reports.documentStatuses.shipments',
  goodsReceipts: 'reports.documentStatuses.goodsReceipts',
};

export function DocumentStatusesPage() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const today = new Date().toISOString().slice(0, 10);
  const [data, setData] = useState<DocumentStatusesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showRaw, setShowRaw] = useState(false);

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await getDocumentStatuses(today, today));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows: StatusRow[] = [];
  if (data !== null) {
    for (const key of ['purchaseOrders', 'salesOrders', 'invoices', 'payments'] as const) {
      const groups = (data[key] ?? {}) as Record<string, { count: number; totalAmount: string }>;
      for (const [status, group] of Object.entries(groups)) {
        rows.push({
          document: t(DOCUMENT_LABELS[key] ?? key),
          status,
          count: group.count,
          totalAmount: group.totalAmount,
          to: drillDown(key, status),
        });
      }
    }
    for (const key of ['shipments', 'goodsReceipts'] as const) {
      const count = typeof data[key] === 'number' ? data[key] : 0;
      if (count > 0) {
        rows.push({
          document: t(DOCUMENT_LABELS[key] ?? key),
          status: '—',
          count,
          totalAmount: null,
          to: key === 'shipments' ? '/sales/shipments' : '/purchasing/receipts',
        });
      }
    }
  }

  const columns: Column<StatusRow>[] = [
    { key: 'document', header: t('reports.documentStatuses.document') },
    { key: 'status', header: t('reports.documentStatuses.status') },
    { key: 'count', header: t('reports.documentStatuses.count'), numeric: true },
    {
      key: 'totalAmount',
      header: t('reports.documentStatuses.totalAmount'),
      numeric: true,
      render: (row) =>
        row.totalAmount === null
          ? '—'
          : formatMoneyLocalized(row.totalAmount, currency, 2),
    },
    {
      key: 'to',
      header: t('reports.documentStatuses.drillDown'),
      render: (row) =>
        row.to === null ? (
          '—'
        ) : (
          <Link to={row.to}>{t('reports.documentStatuses.viewRecords')}</Link>
        ),
    },
  ];

  return (
    <section aria-label={t('reports.documentStatuses.sectionAria')}>
      <PageHeader
        title={t('reports.documentStatuses.title')}
        description={t('reports.documentStatuses.description')}
        secondaryActions={[
          <button
            key="refresh"
            type="button"
            className="button"
            disabled={loading}
            onClick={() => void load()}
          >
            {t('common.actions.retry')}
          </button>,
          <button
            key="raw"
            type="button"
            className="button"
            aria-pressed={showRaw}
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? t('reports.documentStatuses.hideRaw') : t('reports.documentStatuses.showRaw')}
          </button>,
        ]}
      />
      <Card title={t('reports.documentStatuses.title')}>
        {loading ? (
          <Skeleton label={t('reports.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : rows.length === 0 ? (
          <p>{t('reports.empty')}</p>
        ) : showRaw ? (
          <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(data, null, 2)}</pre>
        ) : (
          <DataTable<StatusRow>
            columns={columns}
            data={rows}
            total={rows.length}
            page={1}
            pageSize={Math.max(1, rows.length)}
            ariaLabel={t('reports.documentStatuses.sectionAria')}
          />
        )}
      </Card>
    </section>
  );
}
