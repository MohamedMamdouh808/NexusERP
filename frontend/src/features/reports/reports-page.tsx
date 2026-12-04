import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '../../components/shell/page-header';
import { hasPermission, useSession } from '../../services/auth-session';
import { isModuleEnabled } from '../../components/shell/module-availability';
import { REPORT_SECTION_MODULES } from './reports-section-modules';
import { Button } from '../../components/ui';
import { KpiCard, type KpiCardData } from './kpi-card';
import { DateRangeSelector, type DateRange } from './date-range-selector';
import { SalesOverviewCard } from './sales-overview-card';
import { SalesByCategoryCard } from './sales-by-category-card';
import { RecentReportsTable } from './recent-reports-table';
import { TopProductsTable } from './top-products-table';
import { getKpiSummary, type KpiEntry } from '../../services/reports-client';
import { listProducts } from '../../services/products-client';
import { csvLines, downloadCsv } from '../../lib/csv';

export function ReportsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const visible = (section: string) =>
    isModuleEnabled(session, REPORT_SECTION_MODULES[section] ?? 'products');
  const [range, setRange] = useState<DateRange>(() => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    return { start: toIso(start), end: toIso(now), preset: 'this-month' };
  });
  const exportId = 'reports-export-note';

  // The KPI summary is the page's figure source: four cards, one round trip
  // to /reports/kpi-summary (Feature 019, report budget: one query).
  const kpiSummary = useQuery({
    queryKey: ['reports', 'kpi-summary', range.start, range.end],
    queryFn: ({ signal }) => getKpiSummary(range.start, range.end, signal),
  });
  // The one product count the summary doesn't carry, from the products catalog
  // (the same count the dashboard's checklist reads).
  const products = useQuery({
    queryKey: ['reports', 'products', 'total'],
    queryFn: ({ signal }) => listProducts({ page: 1, pageSize: 1 }, signal),
  });
  const productsTotal = products.data?.ok === true ? products.data.data.total : null;

  const findKpi = (key: string): KpiEntry | undefined =>
    (kpiSummary.data?.kpis ?? []).find((entry) => entry.key === key);

  const toCardData = (entry: KpiEntry | undefined): KpiCardData | null => {
    if (entry === undefined) return null;
    return {
      value: entry.value,
      previousValue: entry.previousValue,
      change: entry.change,
      unit: entry.unit,
      asOf: entry.asOf,
    };
  };

  const retry = () => {
    void kpiSummary.refetch();
    void products.refetch();
  };

  const canReadReports = hasPermission(session, 'reports.read');
  const canExportSummary =
    canReadReports &&
    kpiSummary.isSuccess &&
    (!visible('totalProducts') || products.isSuccess);

  function exportSummary(): void {
    if (!kpiSummary.data || !canReadReports) return;

    const rows = kpiSummary.data.kpis
      .filter((entry) => {
        if (entry.key === 'salesTotal') return visible('totalSales');
        if (entry.key === 'salesOrderCount') return visible('totalOrders');
        if (entry.key === 'outstandingInvoiceCount') return visible('outstandingInvoices');
        return false;
      })
      .map((entry) => [
        entry.label,
        entry.value,
        entry.previousValue ?? '',
        entry.change ?? '',
        entry.unit,
        kpiSummary.data.filters.start,
        kpiSummary.data.filters.end,
        entry.asOf ?? '',
      ]);

    if (visible('totalProducts') && products.data?.ok) {
      rows.push([
        t('reports.page.kpis.totalProducts'),
        String(products.data.data.total),
        '',
        '',
        'count',
        '',
        '',
        new Date().toISOString().slice(0, 10),
      ]);
    }

    const filename = `nexuserp-report-summary-${range.start}-to-${range.end}.csv`;
    downloadCsv(
      filename,
      csvLines(
        [
          t('reports.page.exportColumns.metric'),
          t('reports.page.exportColumns.value'),
          t('reports.page.exportColumns.previousValue'),
          t('reports.page.exportColumns.change'),
          t('reports.page.exportColumns.unit'),
          t('reports.page.exportColumns.start'),
          t('reports.page.exportColumns.end'),
          t('reports.page.exportColumns.asOf'),
        ],
        rows,
      ),
    );
  }

  return (
    <section className="reports-page" aria-label={t('reports.title')}>
      <PageHeader
        title={t('reports.title')}
        description={t('reports.page.description')}
        primaryAction={(
          <Button
            variant="primary"
            disabled={!canExportSummary}
            title={canExportSummary ? undefined : t('reports.page.exportUnavailable')}
            aria-describedby={exportId}
            onClick={exportSummary}
          >
            {t('reports.page.exportReport')}
          </Button>
        )}
      />
      <div className="reports-toolbar">
        <DateRangeSelector value={range} onChange={setRange} />
      </div>
      {!canExportSummary && (
        <p id={exportId} className="reports-export-note">{t('reports.page.exportUnavailable')}</p>
      )}

      <div className="reports-kpis" aria-label={t('reports.title')}>
        {visible('totalSales') && (
          <KpiCard
            title={t('reports.page.kpis.totalSales')}
            data={toCardData(findKpi('salesTotal'))}
            loading={kpiSummary.isPending}
            error={kpiSummary.isError ? kpiSummary.error : null}
            onRetry={retry}
          />
        )}
        {visible('totalOrders') && (
          <KpiCard
            title={t('reports.page.kpis.totalOrders')}
            data={toCardData(findKpi('salesOrderCount'))}
            loading={kpiSummary.isPending}
            error={kpiSummary.isError ? kpiSummary.error : null}
            onRetry={retry}
          />
        )}
        {visible('totalProducts') && (
          <KpiCard
            title={t('reports.page.kpis.totalProducts')}
            data={productsTotal !== null ? { value: String(productsTotal), unit: 'count' } : null}
            loading={products.isPending}
            error={products.isError ? products.error : null}
            onRetry={() => void products.refetch()}
          />
        )}
        {visible('outstandingInvoices') && (
          <KpiCard
            title={t('reports.page.kpis.outstandingInvoices')}
            data={toCardData(findKpi('outstandingInvoiceCount'))}
            loading={kpiSummary.isPending}
            error={kpiSummary.isError ? kpiSummary.error : null}
            onRetry={retry}
          />
        )}
      </div>

      <div className="reports-charts">
        {visible('salesOverview') && <SalesOverviewCard range={range} />}
        {visible('salesByCategory') && <SalesByCategoryCard range={range} />}
      </div>

      <div className="reports-tables">
        <RecentReportsTable range={range} />
        {visible('topProducts') && <TopProductsTable range={range} />}
      </div>
    </section>
  );
}
