import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { PageHeader } from '../../components/shell/page-header';
import { Button, Card, DataTable, ErrorState, Input, Skeleton } from '../../components/ui';
import type { Column } from '../../components/ui';
import { csvLines, downloadCsv } from '../../lib/csv';
import { formatQuantity } from '../../lib/quantity';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { getStockOnHand, type StockOnHandResponse, type StockOnHandRow } from '../../services/reports-client';

export function StockOnHandPage() {
  const { t } = useTranslation();
  const [data, setData] = useState<StockOnHandResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(
        await getStockOnHand({
          page,
          pageSize,
          search: debouncedSearch.trim() || undefined,
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reports.error'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns: Column<StockOnHandRow>[] = [
    {
      key: 'product',
      header: t('reports.stockOnHand.columns.product'),
      render: (row) => (
        <Link to={`/products/${encodeURIComponent(row.productId)}`}>
          {row.productSku} · {row.productName}
        </Link>
      ),
    },
    {
      key: 'warehouse',
      header: t('reports.stockOnHand.columns.warehouse'),
      render: (row) => row.warehouseName,
    },
    {
      key: 'onHand',
      header: t('reports.stockOnHand.columns.onHand'),
      numeric: true,
      render: (row) => t('reports.stockOnHand.quantityWithUnit', {
        quantity: formatQuantity(row.onHand),
        unit: row.unitOfMeasure,
      }),
    },
    {
      key: 'reserved',
      header: t('reports.stockOnHand.columns.reserved'),
      numeric: true,
      render: (row) => t('reports.stockOnHand.quantityWithUnit', {
        quantity: formatQuantity(row.reserved),
        unit: row.unitOfMeasure,
      }),
    },
    {
      key: 'available',
      header: t('reports.stockOnHand.columns.available'),
      numeric: true,
      render: (row) => t('reports.stockOnHand.quantityWithUnit', {
        quantity: formatQuantity(row.available),
        unit: row.unitOfMeasure,
      }),
    },
  ];

  const totals = data?.totals;

  // The page shows the current page of a server-side report; export takes the
  // rows that are visible and keeps the raw quantities, not the formatted
  // display strings, so a re-import keeps numeric types.
  function exportCsv(): void {
    const headers = [t('reports.stockOnHand.columns.product'), t('reports.stockOnHand.columns.warehouse'), t('reports.stockOnHand.columns.onHand'), t('reports.stockOnHand.columns.reserved'), t('reports.stockOnHand.columns.available')];
    const rows = (data?.items ?? []).map((row) => [row.productSku, row.productName, row.warehouseName, row.unitOfMeasure, row.onHand, row.reserved, row.available]);
    const title = t('reports.stockOnHand.title');
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(`${title}-${date}.csv`, csvLines(headers, rows));
  }

  return (
    <section aria-label={t('reports.stockOnHand.sectionAria')}>
      <PageHeader
        title={t('reports.stockOnHand.title')}
        description={t('reports.hub.stockOnHand.description')}
        secondaryActions={[
          <Button key="refresh" variant="secondary" loading={loading} onClick={() => void load()}>
            {t('common.actions.retry')}
          </Button>,
          <Button key="export" variant="secondary" disabled={loading && data === null} onClick={exportCsv}>
            {t('common.actions.exportCsv')}
          </Button>,
        ]}
      />
      <Card title={t('reports.stockOnHand.title')}>
        <div className="report-toolbar">
          <Input
            id="stock-on-hand-search"
            label={t('reports.stockOnHand.searchLabel')}
            type="search"
            value={search}
            placeholder={t('reports.stockOnHand.searchPlaceholder')}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
          {totals !== undefined && (
            <p className="report-toolbar__summary">
              {t('reports.stockOnHand.totalsLine', {
                onHand: formatQuantity(totals.onHand ?? '0'),
                reserved: formatQuantity(totals.reserved ?? '0'),
                available: formatQuantity(totals.available ?? '0'),
                rows: totals.rowCount ?? data?.total ?? 0,
              })}
            </p>
          )}
        </div>
        {data === null && loading ? (
          <Skeleton label={t('reports.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <DataTable<StockOnHandRow>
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
            ariaLabel={t('reports.stockOnHand.sectionAria')}
          />
        )}
      </Card>
    </section>
  );
}
