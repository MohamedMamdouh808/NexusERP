import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { PageHeader } from '../../components/shell/page-header';
import { Button, Card, DataTable, ErrorState, Skeleton } from '../../components/ui';
import type { Column } from '../../components/ui';
import { formatDateTime } from '../../lib/i18n-format';
import { formatQuantity } from '../../lib/quantity';
import {
  getStockMovements,
  type StockMovementRow,
  type StockMovementsResponse,
} from '../../services/reports-client';

/** A signed movement: "+12" for a receipt, "-4" for an issue. */
function signedQuantity(value: string): string {
  const formatted = formatQuantity(value);
  return formatted.startsWith('-') ? formatted : `+${formatted}`;
}

export function StockMovementsPage() {
  const { t } = useTranslation();
  const [data, setData] = useState<StockMovementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await getStockMovements({ page, pageSize }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reports.error'));
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns: Column<StockMovementRow>[] = [
    {
      key: 'createdAt',
      header: t('reports.stockMovements.columns.date'),
      render: (row) => formatDateTime(row.createdAt),
    },
    {
      key: 'type',
      header: t('reports.stockMovements.columns.type'),
      render: (row) => row.type,
    },
    {
      key: 'product',
      header: t('reports.stockMovements.columns.product'),
      render: (row) => (
        <Link to={`/products/${encodeURIComponent(row.productId)}`}>
          {row.sku} · {row.productName}
        </Link>
      ),
    },
    {
      key: 'warehouse',
      header: t('reports.stockMovements.columns.warehouse'),
      render: (row) => row.warehouseName,
    },
    {
      key: 'quantityDelta',
      header: t('reports.stockMovements.columns.change'),
      numeric: true,
      render: (row) => signedQuantity(row.quantityDelta),
    },
    {
      key: 'reference',
      header: t('reports.stockMovements.columns.reference'),
      render: (row) => row.sourceNumber ?? row.note ?? row.reason ?? '—',
    },
  ];

  return (
    <section aria-label={t('reports.stockMovements.sectionAria')}>
      <PageHeader
        title={t('reports.stockMovements.title')}
        description={t('reports.hub.stockMovements.description')}
        secondaryActions={[
          <Button key="refresh" variant="secondary" loading={loading} onClick={() => void load()}>
            {t('common.actions.retry')}
          </Button>,
        ]}
      />
      <Card title={t('reports.stockMovements.title')}>
        {data === null && loading ? (
          <Skeleton label={t('reports.loading')} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : (
          <DataTable<StockMovementRow>
            columns={columns}
            data={data?.items ?? []}
            total={data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            ariaLabel={t('reports.stockMovements.sectionAria')}
          />
        )}
      </Card>
    </section>
  );
}
