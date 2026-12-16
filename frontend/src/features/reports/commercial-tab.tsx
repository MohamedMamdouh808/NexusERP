import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { Badge, Button, Card, ErrorState, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { csvLines, downloadCsv } from '../../lib/csv';
import { getSupplierPerformance } from '../../services/reports-client';
import type { DateRange } from './date-range-selector';

function fillRateTone(rate: string | null): 'success' | 'warning' | 'destructive' | 'neutral' {
  if (rate === null) return 'neutral';
  const n = Number(rate);
  if (Number.isNaN(n)) return 'neutral';
  if (n >= 90) return 'success';
  if (n >= 50) return 'warning';
  return 'destructive';
}

export function CommercialTab({ range }: { readonly range: DateRange }) {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();

  const perfQuery = useQuery({
    queryKey: ['reports', 'supplier-performance', range.start, range.end],
    queryFn: ({ signal }) => getSupplierPerformance(range.start, range.end, signal),
  });

  if (perfQuery.isPending) {
    return (
      <Card title={t('reports.commercial.title')}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (perfQuery.isError) {
    return (
      <Card title={t('reports.commercial.title')}>
        <ErrorState
          message={perfQuery.error.message}
          onRetry={() => void perfQuery.refetch()}
        />
      </Card>
    );
  }

  const data = perfQuery.data;

  function exportSuppliers() {
    const rows = data.suppliers.map((s) => [
      s.supplierName,
      String(s.orderCount),
      s.totalSpend,
      s.receivedValue,
      s.openCommitments,
      s.fillRatePercent !== null ? `${s.fillRatePercent}%` : '',
    ]);
    downloadCsv(
      `nexuserp-supplier-performance-${range.start}-to-${range.end}.csv`,
      csvLines(
        [
          t('reports.commercial.columns.supplier'),
          t('reports.commercial.columns.orders'),
          t('reports.commercial.columns.totalSpend'),
          t('reports.commercial.columns.receivedValue'),
          t('reports.commercial.columns.openCommitments'),
          t('reports.commercial.columns.fillRate'),
        ],
        rows,
      ),
    );
  }

  function exportCustomers() {
    const rows = data.customers.map((c) => [
      c.customerName,
      String(c.orderCount),
      c.totalRevenue,
      c.averageOrderValue,
      c.openBalance,
    ]);
    downloadCsv(
      `nexuserp-customer-intelligence-${range.start}-to-${range.end}.csv`,
      csvLines(
        [
          t('reports.commercial.columns.customer'),
          t('reports.commercial.columns.orders'),
          t('reports.commercial.columns.totalRevenue'),
          t('reports.commercial.columns.averageOrder'),
          t('reports.commercial.columns.openBalance'),
        ],
        rows,
      ),
    );
  }

  return (
    <div className="reports-tab-panel">
      <div className="reports-stack">
        <Card
          title={t('reports.commercial.customersTitle')}
          description={t('reports.commercial.customersDescription')}
          actions={
            <Button
              type="button"
              variant="secondary"
              disabled={data.customers.length === 0}
              onClick={exportCustomers}
            >
              {t('common.actions.exportCsv')}
            </Button>
          }
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.commercial.columns.customer')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.orders')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.totalRevenue')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.averageOrder')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.openBalance')}</th>
                </tr>
              </thead>
              <tbody>
                {data.customers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="reports-empty-cell">
                      {t('reports.commercial.noCustomerOrders')}
                    </td>
                  </tr>
                ) : (
                  data.customers.map((row) => (
                    <tr key={row.customerId}>
                      <td>
                        <Link to={`/contacts/${row.customerId}`}>{row.customerName}</Link>
                      </td>
                      <td className="numeric-cell">{row.orderCount}</td>
                      <td className="numeric-cell">
                        <strong>{formatMoneyLocalized(row.totalRevenue, currency, 2)}</strong>
                      </td>
                      <td className="numeric-cell">
                        {formatMoneyLocalized(row.averageOrderValue, currency, 2)}
                      </td>
                      <td className="numeric-cell">
                        {Number(row.openBalance) > 0 ? (
                          <Badge tone="warning">
                            {formatMoneyLocalized(row.openBalance, currency, 2)}
                          </Badge>
                        ) : (
                          formatMoneyLocalized(row.openBalance, currency, 2)
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title={t('reports.commercial.suppliersTitle')}
          description={t('reports.commercial.suppliersDescription')}
          actions={
            <Button
              type="button"
              variant="secondary"
              disabled={data.suppliers.length === 0}
              onClick={exportSuppliers}
            >
              {t('common.actions.exportCsv')}
            </Button>
          }
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.commercial.columns.supplier')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.orders')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.totalSpend')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.openCommitments')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.commercial.columns.fillRate')}</th>
                </tr>
              </thead>
              <tbody>
                {data.suppliers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="reports-empty-cell">
                      {t('reports.commercial.noSupplierOrders')}
                    </td>
                  </tr>
                ) : (
                  data.suppliers.map((row) => (
                    <tr key={row.supplierId}>
                      <td>
                        <Link to={`/contacts/${row.supplierId}`}>{row.supplierName}</Link>
                      </td>
                      <td className="numeric-cell">{row.orderCount}</td>
                      <td className="numeric-cell">
                        <strong>{formatMoneyLocalized(row.totalSpend, currency, 2)}</strong>
                      </td>
                      <td className="numeric-cell">
                        {formatMoneyLocalized(row.openCommitments, currency, 2)}
                      </td>
                      <td className="numeric-cell">
                        <Badge tone={fillRateTone(row.fillRatePercent)}>
                          {row.fillRatePercent !== null ? `${row.fillRatePercent}%` : '—'}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
