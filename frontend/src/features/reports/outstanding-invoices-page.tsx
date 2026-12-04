import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { PageHeader } from '../../components/shell/page-header';
import { Badge, Button, Card, Checkbox, DataTable, ErrorState, Input, Skeleton } from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatDate, formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import {
  getOutstandingInvoices,
  type OutstandingInvoiceRow,
  type OutstandingInvoicesResponse,
} from '../../services/reports-client';

const AGING_KEYS = ['current', 'd1_30', 'd31_60', 'd61_90', 'over90'] as const;

export function OutstandingInvoicesPage() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const [data, setData] = useState<OutstandingInvoicesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const debouncedSearch = useDebouncedValue(search);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(
        await getOutstandingInvoices({
          page,
          pageSize,
          search: debouncedSearch.trim() || undefined,
          overdueOnly,
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reports.error'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, overdueOnly, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns: Column<OutstandingInvoiceRow>[] = [
    {
      key: 'number',
      header: t('reports.outstandingInvoices.columns.invoice'),
      render: (row) => (
        <Link to={`/invoicing/${encodeURIComponent(row.invoiceId)}`}>{row.number}</Link>
      ),
    },
    {
      key: 'customer',
      header: t('reports.outstandingInvoices.columns.customer'),
      render: (row) => row.customerName,
    },
    {
      key: 'issueDate',
      header: t('reports.outstandingInvoices.columns.issued'),
      render: (row) => formatDate(row.issueDate),
    },
    {
      key: 'dueDate',
      header: t('reports.outstandingInvoices.columns.due'),
      render: (row) => formatDate(row.dueDate),
    },
    {
      key: 'total',
      header: t('reports.outstandingInvoices.columns.total'),
      numeric: true,
      render: (row) => formatMoneyLocalized(row.total, currency, 2),
    },
    {
      key: 'paid',
      header: t('reports.outstandingInvoices.columns.paid'),
      numeric: true,
      render: (row) => formatMoneyLocalized(row.paid, currency, 2),
    },
    {
      key: 'balance',
      header: t('reports.outstandingInvoices.columns.balance'),
      numeric: true,
      render: (row) => formatMoneyLocalized(row.balance, currency, 2),
    },
    {
      key: 'daysOverdue',
      header: t('reports.outstandingInvoices.columns.overdue'),
      numeric: true,
      render: (row) =>
        row.daysOverdue > 0 ? (
          <Badge tone="destructive" decorative>
            {t('reports.outstandingInvoices.daysOverdue', { count: row.daysOverdue })}
          </Badge>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <section aria-label={t('reports.outstandingInvoices.sectionAria')}>
      <PageHeader
        title={t('reports.outstandingInvoices.title')}
        description={t('reports.hub.outstandingInvoices.description')}
        secondaryActions={[
          <Button key="refresh" variant="secondary" loading={loading} onClick={() => void load()}>
            {t('common.actions.retry')}
          </Button>,
        ]}
      />
      <Card title={t('reports.outstandingInvoices.title')}>
        <div className="report-toolbar">
          <Input
            id="outstanding-invoices-search"
            label={t('reports.outstandingInvoices.searchLabel')}
            type="search"
            value={search}
            placeholder={t('reports.outstandingInvoices.searchPlaceholder')}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          <Checkbox
            id="outstanding-invoices-overdue"
            label={t('reports.outstandingInvoices.overdueOnly')}
            checked={overdueOnly}
            onChange={(event) => {
              setOverdueOnly(event.target.checked);
              setPage(1);
            }}
          />
        </div>
        {data !== null && (
          <div className="report-aging" aria-label={t('reports.aging')}>
            {AGING_KEYS.map((key) => (
              <div key={key} className="report-aging__bucket">
                <span className="report-aging__label">
                  {t(`reports.outstandingInvoices.aging.${key}`)}
                </span>
                <strong>{formatMoneyLocalized(data.aging[key].balance, currency, 2)}</strong>
                <span className="report-aging__count">
                  {t('reports.outstandingInvoices.agingCount', { count: data.aging[key].count })}
                </span>
              </div>
            ))}
          </div>
        )}
        {data === null && loading ? (
          <Skeleton label={t('reports.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <DataTable<OutstandingInvoiceRow>
            columns={columns}
            data={data?.items ?? []}
            total={data?.total ?? 0}
            page={data?.page ?? page}
            pageSize={data?.pageSize ?? pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            ariaLabel={t('reports.outstandingInvoices.sectionAria')}
          />
        )}
      </Card>
    </section>
  );
}
