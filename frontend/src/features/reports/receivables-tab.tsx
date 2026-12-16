import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { Badge, Button, Card, ErrorState, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { csvLines, downloadCsv } from '../../lib/csv';
import { getCashFlowSummary, getReceivablesAging } from '../../services/reports-client';
import type { DateRange } from './date-range-selector';

export function ReceivablesTab({ range }: { readonly range: DateRange }) {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();

  const cashFlowQuery = useQuery({
    queryKey: ['reports', 'cash-flow-summary', range.start, range.end],
    queryFn: ({ signal }) => getCashFlowSummary(range.start, range.end, signal),
  });
  const agingQuery = useQuery({
    queryKey: ['reports', 'receivables-aging'],
    queryFn: ({ signal }) => getReceivablesAging(signal),
  });

  if (cashFlowQuery.isPending || agingQuery.isPending) {
    return (
      <Card title={t('reports.receivables.title')}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (cashFlowQuery.isError) {
    return (
      <Card title={t('reports.receivables.title')}>
        <ErrorState
          message={cashFlowQuery.error.message}
          onRetry={() => void cashFlowQuery.refetch()}
        />
      </Card>
    );
  }

  const cf = cashFlowQuery.data;
  const aging = agingQuery.data?.aging;

  const agingBuckets = aging
    ? [
        { key: 'current', label: t('reports.receivables.buckets.current'), ...aging.current, tone: 'success' as const },
        { key: 'd1_30', label: t('reports.receivables.buckets.d1_30'), ...aging.d1_30, tone: 'info' as const },
        { key: 'd31_60', label: t('reports.receivables.buckets.d31_60'), ...aging.d31_60, tone: 'warning' as const },
        { key: 'd61_90', label: t('reports.receivables.buckets.d61_90'), ...aging.d61_90, tone: 'warning' as const },
        { key: 'over90', label: t('reports.receivables.buckets.over90'), ...aging.over90, tone: 'destructive' as const },
      ]
    : [];

  const totalOpenAr = agingBuckets.reduce((sum, b) => sum + (Number(b.balance) || 0), 0);
  const totalOverdueAr = agingBuckets
    .filter((b) => b.key !== 'current')
    .reduce((sum, b) => sum + (Number(b.balance) || 0), 0);

  function exportCustomerExposure() {
    const rows = cf.customerReceivables.map((c) => [
      c.customerName,
      String(c.openInvoiceCount),
      c.totalOpenBalance,
      c.currentBalance,
      c.d1_30,
      c.d31_60,
      c.d61_90,
      c.over90,
      String(c.maxDaysOverdue),
    ]);
    downloadCsv(
      `nexuserp-receivables-by-customer-${range.end}.csv`,
      csvLines(
        [
          t('reports.receivables.columns.customer'),
          t('reports.receivables.columns.openInvoices'),
          t('reports.receivables.columns.totalOpen'),
          t('reports.receivables.buckets.current'),
          t('reports.receivables.buckets.d1_30'),
          t('reports.receivables.buckets.d31_60'),
          t('reports.receivables.buckets.d61_90'),
          t('reports.receivables.buckets.over90'),
          t('reports.receivables.columns.maxOverdue'),
        ],
        rows,
      ),
    );
  }

  return (
    <div className="reports-tab-panel">
      <div className="reports-kpis">
        <Card className="reports-kpi" title={t('reports.receivables.kpis.netCollected')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(cf.totals.netCollected, currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {t('reports.receivables.paymentsCount', { count: cf.totals.paymentCount })}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.receivables.kpis.reversedPayments')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(cf.totals.reversedAmount, currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {t('reports.receivables.reversalsCount', { count: cf.totals.reversedCount })}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.receivables.kpis.totalOpenAr')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(totalOpenAr.toFixed(2), currency, 2)}
          </p>
          <p className="reports-kpi__change">
            <Link to="/reports/outstanding-invoices">{t('reports.receivables.openDetailLink')}</Link>
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.receivables.kpis.overdueAr')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(totalOverdueAr.toFixed(2), currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {totalOpenAr > 0
              ? t('reports.receivables.overdueShare', {
                  rate: ((totalOverdueAr / totalOpenAr) * 100).toFixed(1),
                })
              : t('reports.receivables.allCurrent')}
          </p>
        </Card>
      </div>

      <div className="reports-detail-grid">
        <Card
          title={t('reports.receivables.agingTitle')}
          description={t('reports.receivables.agingDescription')}
          actions={
            <Link className="reports-inline-link" to="/reports/outstanding-invoices">
              {t('reports.receivables.viewAllInvoices')}
            </Link>
          }
        >
          <div className="reports-aging-grid">
            {agingBuckets.map((bucket) => (
              <div className="reports-aging-card" key={bucket.key}>
                <div className="reports-aging-card__top">
                  <span>{bucket.label}</span>
                  <Badge tone={bucket.tone}>{bucket.count}</Badge>
                </div>
                <strong className="reports-aging-card__amount">
                  {formatMoneyLocalized(bucket.balance, currency, 2)}
                </strong>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title={t('reports.receivables.methodsTitle')}
          description={t('reports.receivables.methodsDescription')}
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.receivables.columns.method')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.receivables.columns.count')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.receivables.columns.amount')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.receivables.columns.share')}</th>
                </tr>
              </thead>
              <tbody>
                {cf.byMethod.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="reports-empty-cell">
                      {t('reports.receivables.noPaymentsPeriod')}
                    </td>
                  </tr>
                ) : (
                  cf.byMethod.map((m) => (
                    <tr key={m.method}>
                      <td>{m.method}</td>
                      <td className="numeric-cell">{m.count}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(m.total, currency, 2)}</td>
                      <td className="numeric-cell">{m.sharePercent !== null ? `${m.sharePercent}%` : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card
        title={t('reports.receivables.customerExposureTitle')}
        description={t('reports.receivables.customerExposureDescription')}
        actions={
          <Button
            type="button"
            variant="secondary"
            disabled={cf.customerReceivables.length === 0}
            onClick={exportCustomerExposure}
          >
            {t('common.actions.exportCsv')}
          </Button>
        }
      >
        <div className="reports-table-scroll">
          <table className="reports-table">
            <thead>
              <tr>
                <th scope="col">{t('reports.receivables.columns.customer')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.columns.openInvoices')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.columns.totalOpen')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.buckets.current')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.buckets.d1_30')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.buckets.d31_60')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.buckets.d61_90')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.buckets.over90')}</th>
                <th scope="col" className="numeric-cell">{t('reports.receivables.columns.maxOverdue')}</th>
              </tr>
            </thead>
            <tbody>
              {cf.customerReceivables.length === 0 ? (
                <tr>
                  <td colSpan={9} className="reports-empty-cell">
                    {t('reports.receivables.noOpenReceivables')}
                  </td>
                </tr>
              ) : (
                cf.customerReceivables.map((row) => (
                  <tr key={row.customerId}>
                    <td>
                      <Link to={`/contacts/${row.customerId}`}>{row.customerName}</Link>
                    </td>
                    <td className="numeric-cell">{row.openInvoiceCount}</td>
                    <td className="numeric-cell">
                      <strong>{formatMoneyLocalized(row.totalOpenBalance, currency, 2)}</strong>
                    </td>
                    <td className="numeric-cell">{formatMoneyLocalized(row.currentBalance, currency, 2)}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(row.d1_30, currency, 2)}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(row.d31_60, currency, 2)}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(row.d61_90, currency, 2)}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(row.over90, currency, 2)}</td>
                    <td className="numeric-cell">
                      {row.maxDaysOverdue > 0 ? (
                        <Badge tone={row.maxDaysOverdue > 60 ? 'destructive' : 'warning'}>
                          {row.maxDaysOverdue}d
                        </Badge>
                      ) : (
                        <Badge tone="success">{t('reports.receivables.buckets.current')}</Badge>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
