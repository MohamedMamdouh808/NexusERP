import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Badge, Button, Card, ErrorState, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { csvLines, downloadCsv } from '../../lib/csv';
import {
  getFinancialSummary,
  getPaymentsReceivedOverTime,
  getPurchasesOverTime,
  getSalesOverTime,
} from '../../services/reports-client';
import type { DateRange } from './date-range-selector';
import { ChartEmptyState } from './chart-empty-state';
import { PnlApPanel } from './pnl-ap-panel';

function marginTone(marginPercent: string | null): 'success' | 'warning' | 'destructive' | 'neutral' {
  if (marginPercent === null) return 'neutral';
  const value = Number(marginPercent);
  if (Number.isNaN(value)) return 'neutral';
  if (value >= 25) return 'success';
  if (value >= 5) return 'warning';
  return 'destructive';
}

export function FinancialTab({ range }: { readonly range: DateRange }) {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(720);

  const summaryQuery = useQuery({
    queryKey: ['reports', 'financial-summary', range.start, range.end],
    queryFn: ({ signal }) => getFinancialSummary(range.start, range.end, signal),
  });

  const salesSeries = useQuery({
    queryKey: ['reports', 'sales-over-time', range.start, range.end],
    queryFn: ({ signal }) => getSalesOverTime(range.start, range.end, signal),
  });
  const cashSeries = useQuery({
    queryKey: ['reports', 'payments-received-over-time', range.start, range.end],
    queryFn: ({ signal }) => getPaymentsReceivedOverTime(range.start, range.end, signal),
  });
  const purchaseSeries = useQuery({
    queryKey: ['reports', 'purchases-over-time', range.start, range.end],
    queryFn: ({ signal }) => getPurchasesOverTime(range.start, range.end, signal),
  });

  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setChartWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [summaryQuery.isSuccess, salesSeries.isSuccess, cashSeries.isSuccess, purchaseSeries.isSuccess]);

  if (summaryQuery.isPending) {
    return (
      <Card title={t('reports.financial.title')}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (summaryQuery.isError) {
    return (
      <Card title={t('reports.financial.title')}>
        <ErrorState
          message={summaryQuery.error.message}
          onRetry={() => void summaryQuery.refetch()}
        />
      </Card>
    );
  }

  const data = summaryQuery.data;
  const s = data.summary;

  // Merge time-series buckets by ISO date (YYYY-MM-DD) for the Revenue vs Cash vs Spend chart.
  const bucketMap = new Map<
    string,
    { label: string; revenue: number; cash: number; purchasing: number }
  >();
  const shortDate = (raw: string) => raw.slice(0, 10);
  for (const b of salesSeries.data?.buckets ?? []) {
    const key = shortDate(b.label);
    const entry = bucketMap.get(key) ?? { label: key, revenue: 0, cash: 0, purchasing: 0 };
    entry.revenue = Number(b.value) || 0;
    bucketMap.set(key, entry);
  }
  for (const b of cashSeries.data?.buckets ?? []) {
    const key = shortDate(b.label);
    const entry = bucketMap.get(key) ?? { label: key, revenue: 0, cash: 0, purchasing: 0 };
    entry.cash = Number(b.value) || 0;
    bucketMap.set(key, entry);
  }
  for (const b of purchaseSeries.data?.buckets ?? []) {
    const key = shortDate(b.label);
    const entry = bucketMap.get(key) ?? { label: key, revenue: 0, cash: 0, purchasing: 0 };
    entry.purchasing = Number(b.value) || 0;
    bucketMap.set(key, entry);
  }
  const trendData = Array.from(bucketMap.values()).sort((a, b) => a.label.localeCompare(b.label));
  const hasTrendActivity = trendData.some((d) => d.revenue > 0 || d.cash > 0 || d.purchasing > 0);

  function exportProductMargins() {
    const rows = data.byProduct.map((row) => [
      row.sku,
      row.productName,
      row.categoryName,
      row.unitsSold,
      row.revenue,
      row.estimatedCost,
      row.estimatedProfit,
      row.marginPercent !== null ? `${row.marginPercent}%` : '',
    ]);
    downloadCsv(
      `nexuserp-financial-margins-${range.start}-to-${range.end}.csv`,
      csvLines(
        [
          t('reports.financial.columns.sku'),
          t('reports.financial.columns.product'),
          t('reports.financial.columns.category'),
          t('reports.financial.columns.unitsSold'),
          t('reports.financial.columns.revenue'),
          t('reports.financial.columns.estimatedCost'),
          t('reports.financial.columns.estimatedProfit'),
          t('reports.financial.columns.margin'),
        ],
        rows,
      ),
    );
  }

  return (
    <div className="reports-tab-panel">
      <div className="reports-notice" role="note">
        <strong>{t('reports.financial.disclaimerTitle')}</strong>{' '}
        <span>{t('reports.financial.disclaimerBody')}</span>
      </div>

      <div className="reports-kpis reports-kpis--five">
        <Card className="reports-kpi" title={t('reports.financial.kpis.invoicedRevenue')}>
          <p className="reports-kpi__value">{formatMoneyLocalized(s.invoicedRevenue, currency, 2)}</p>
          <p className="reports-kpi__change">
            {s.invoicedRevenueChange !== null
              ? t('reports.financial.deltaPrevious', { delta: s.invoicedRevenueChange })
              : t('reports.financial.noPriorBaseline')}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.financial.kpis.cashCollected')}>
          <p className="reports-kpi__value">{formatMoneyLocalized(s.cashCollected, currency, 2)}</p>
          <p className="reports-kpi__change">
            {s.collectionRatePercent !== null
              ? t('reports.financial.collectionRate', { rate: s.collectionRatePercent })
              : t('reports.financial.noInvoicedYet')}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.financial.kpis.purchasingSpend')}>
          <p className="reports-kpi__value">{formatMoneyLocalized(s.purchasingSpend, currency, 2)}</p>
          <p className="reports-kpi__change">
            {s.purchasingSpendChange !== null
              ? t('reports.financial.deltaPrevious', { delta: s.purchasingSpendChange })
              : t('reports.financial.noPriorBaseline')}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.financial.kpis.estimatedProfit')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(s.estimatedGrossProfit, currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {t('reports.financial.estimatedCostNote', {
              cost: formatMoneyLocalized(s.estimatedCost, currency, 2),
            })}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.financial.kpis.grossMargin')}>
          <p className="reports-kpi__value">
            {s.grossMarginPercent !== null ? `${s.grossMarginPercent}%` : '—'}
          </p>
          <div>
            <Badge tone={marginTone(s.grossMarginPercent)}>
              {s.grossMarginPercent !== null
                ? Number(s.grossMarginPercent) >= 25
                  ? t('reports.financial.marginHealthy')
                  : Number(s.grossMarginPercent) >= 5
                    ? t('reports.financial.marginWatch')
                    : t('reports.financial.marginLow')
                : t('reports.financial.noData')}
            </Badge>
          </div>
        </Card>
      </div>

      <Card
        title={t('reports.financial.trendTitle')}
        description={t('reports.financial.trendDescription')}
      >
        {hasTrendActivity ? (
          <>
            <div className="reports-overview__legend" aria-label={t('reports.financial.trendTitle')}>
              <span>
                <span className="reports-legend-chip reports-legend-chip--current" aria-hidden="true" />
                {t('reports.financial.series.revenue')}
              </span>
              <span>
                <span className="reports-legend-chip reports-legend-chip--cash" aria-hidden="true" />
                {t('reports.financial.series.cash')}
              </span>
              <span>
                <span className="reports-legend-chip reports-legend-chip--purchasing" aria-hidden="true" />
                {t('reports.financial.series.purchasing')}
              </span>
            </div>
            <div className="reports-trend-canvas" ref={chartBoxRef}>
              <LineChart
                width={chartWidth}
                height={260}
                data={trendData}
                margin={{ top: 12, right: 20, left: 8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                <XAxis dataKey="label" stroke="var(--color-muted-foreground)" fontSize={12} />
                <YAxis width={56} stroke="var(--color-muted-foreground)" fontSize={12} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name={t('reports.financial.series.revenue')}
                  stroke="var(--color-chart-1)"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="cash"
                  name={t('reports.financial.series.cash')}
                  stroke="var(--color-chart-2)"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="purchasing"
                  name={t('reports.financial.series.purchasing')}
                  stroke="var(--color-chart-4)"
                  strokeWidth={2}
                />
              </LineChart>
            </div>
          </>
        ) : (
          <ChartEmptyState
            title={t('reports.financial.trendEmptyTitle')}
            description={t('reports.financial.trendEmptyDescription')}
          />
        )}
      </Card>

      <div className="reports-stack">
        <Card
          title={t('reports.financial.productMarginsTitle')}
          description={t('reports.financial.productMarginsDescription')}
          actions={
            <Button
              type="button"
              variant="secondary"
              disabled={data.byProduct.length === 0}
              onClick={exportProductMargins}
            >
              {t('common.actions.exportCsv')}
            </Button>
          }
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.financial.columns.product')}</th>
                  <th scope="col">{t('reports.financial.columns.category')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.unitsSold')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.revenue')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.estimatedCost')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.estimatedProfit')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.margin')}</th>
                </tr>
              </thead>
              <tbody>
                {data.byProduct.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="reports-empty-cell">
                      {t('reports.financial.noInvoicedLines')}
                    </td>
                  </tr>
                ) : (
                  data.byProduct.map((row) => (
                    <tr key={row.productId}>
                      <td>
                        <Link to={`/products/${row.productId}`}>{row.productName}</Link>
                        <div className="reports-subtext" dir="ltr">{row.sku}</div>
                      </td>
                      <td>{row.categoryName}</td>
                      <td className="numeric-cell">{row.unitsSold}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.revenue, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.estimatedCost, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.estimatedProfit, currency, 2)}</td>
                      <td className="numeric-cell">
                        <Badge tone={marginTone(row.marginPercent)}>
                          {row.marginPercent !== null ? `${row.marginPercent}%` : '—'}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title={t('reports.financial.categoryMarginsTitle')}
          description={t('reports.financial.categoryMarginsDescription')}
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.financial.columns.category')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.revenue')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.estimatedCost')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.estimatedProfit')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.financial.columns.margin')}</th>
                </tr>
              </thead>
              <tbody>
                {data.byCategory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="reports-empty-cell">
                      {t('reports.financial.noInvoicedLines')}
                    </td>
                  </tr>
                ) : (
                  data.byCategory.map((row) => (
                    <tr key={row.categoryId}>
                      <td>{row.categoryName}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.revenue, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.estimatedCost, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.estimatedProfit, currency, 2)}</td>
                      <td className="numeric-cell">
                        <Badge tone={marginTone(row.marginPercent)}>
                          {row.marginPercent !== null ? `${row.marginPercent}%` : '—'}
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
      <PnlApPanel />
    </div>
  );
}
