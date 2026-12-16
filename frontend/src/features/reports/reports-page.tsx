import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { PageHeader } from '../../components/shell/page-header';
import { hasPermission, useSession } from '../../services/auth-session';
import { isModuleEnabled } from '../../components/shell/module-availability';
import { REPORT_SECTION_MODULES } from './reports-section-modules';
import { Button, Card, Skeleton, TabStrip, type TabDefinition } from '../../components/ui';
import { KpiCard, type KpiCardData } from './kpi-card';
import { DateRangeSelector, type DateRange } from './date-range-selector';
import { DeferredChart } from './deferred-chart';
import { RecentReportsTable } from './recent-reports-table';
import { TopProductsTable } from './top-products-table';
import { getKpiSummary, type KpiEntry } from '../../services/reports-client';
import { listProducts } from '../../services/products-client';
import { csvLines, downloadCsv } from '../../lib/csv';

const SalesOverviewCard = lazy(() =>
  import('./sales-overview-card').then((m) => ({ default: m.SalesOverviewCard })),
);
const SalesByCategoryCard = lazy(() =>
  import('./sales-by-category-card').then((m) => ({ default: m.SalesByCategoryCard })),
);
const FinancialTab = lazy(() =>
  import('./financial-tab').then((m) => ({ default: m.FinancialTab })),
);
const ReceivablesTab = lazy(() =>
  import('./receivables-tab').then((m) => ({ default: m.ReceivablesTab })),
);
const InventoryValuationTab = lazy(() =>
  import('./inventory-valuation-tab').then((m) => ({ default: m.InventoryValuationTab })),
);
const CommercialTab = lazy(() =>
  import('./commercial-tab').then((m) => ({ default: m.CommercialTab })),
);

type ReportTabKey = 'overview' | 'financial' | 'receivables' | 'inventory' | 'commercial';

const VALID_TABS: readonly ReportTabKey[] = [
  'overview',
  'financial',
  'receivables',
  'inventory',
  'commercial',
];

export function ReportsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const visible = (section: string) =>
    isModuleEnabled(session, REPORT_SECTION_MODULES[section] ?? 'products');

  const rawTab = searchParams.get('tab') as ReportTabKey | null;
  const activeTab: ReportTabKey =
    rawTab !== null && VALID_TABS.includes(rawTab) ? rawTab : 'overview';

  const [range, setRange] = useState<DateRange>(() => {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    return { start: toIso(start), end: toIso(now), preset: 'this-month' };
  });
  const exportId = 'reports-export-note';

  const tabs: readonly TabDefinition[] = [
    { key: 'overview', label: t('reports.tabs.overview'), path: '/reports' },
    ...(visible('financial')
      ? [{ key: 'financial', label: t('reports.tabs.financial'), path: '/reports?tab=financial' }]
      : []),
    ...(visible('receivables')
      ? [{ key: 'receivables', label: t('reports.tabs.receivables'), path: '/reports?tab=receivables' }]
      : []),
    ...(visible('inventory')
      ? [{ key: 'inventory', label: t('reports.tabs.inventory'), path: '/reports?tab=inventory' }]
      : []),
    ...(visible('commercial')
      ? [{ key: 'commercial', label: t('reports.tabs.commercial'), path: '/reports?tab=commercial' }]
      : []),
  ];

  function selectTab(key: string) {
    if (key === 'overview') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: key }, { replace: true });
    }
  }

  // The KPI summary is the overview tab's figure source: four cards, one round trip
  // to /reports/kpi-summary (Feature 019, report budget: one query).
  const kpiSummary = useQuery({
    queryKey: ['reports', 'kpi-summary', range.start, range.end],
    queryFn: ({ signal }) => getKpiSummary(range.start, range.end, signal),
    enabled: activeTab === 'overview',
  });
  const products = useQuery({
    queryKey: ['reports', 'products', 'total'],
    queryFn: ({ signal }) => listProducts({ page: 1, pageSize: 1 }, signal),
    enabled: activeTab === 'overview',
  });
  const productsTotal =
    products.data?.ok === true
      ? products.data.data.total
      : (kpiSummary.data?.highlights?.inventorySkuCount ?? null);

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
  const canExportSummary = canReadReports && kpiSummary.isSuccess;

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

  const directoryLinks = [
    ...(visible('receivables')
      ? [
          {
            to: '/reports/outstanding-invoices',
            title: t('reports.directory.outstandingInvoices'),
            description: t('reports.directory.outstandingInvoicesDesc'),
          },
        ]
      : []),
    ...(visible('inventory')
      ? [
          {
            to: '/reports/stock-on-hand',
            title: t('reports.directory.stockOnHand'),
            description: t('reports.directory.stockOnHandDesc'),
          },
          {
            to: '/reports/stock-movements',
            title: t('reports.directory.stockMovements'),
            description: t('reports.directory.stockMovementsDesc'),
          },
          {
            to: '/reports/stock-reconciliation',
            title: t('reports.directory.stockReconciliation'),
            description: t('reports.directory.stockReconciliationDesc'),
          },
        ]
      : []),
    {
      to: '/reports/document-statuses',
      title: t('reports.directory.documentStatuses'),
      description: t('reports.directory.documentStatusesDesc'),
    },
  ];

  return (
    <section className="reports-page" aria-label={t('reports.title')}>
      <PageHeader
        title={t('reports.title')}
        description={t('reports.page.description')}
        secondaryActions={[
          <Button
            key="print"
            type="button"
            variant="secondary"
            className="no-print"
            onClick={() => window.print()}
          >
            {t('reports.page.printReport')}
          </Button>,
        ]}
        primaryAction={
          activeTab === 'overview' ? (
            <Button
              variant="primary"
              disabled={!canExportSummary}
              title={canExportSummary ? undefined : t('reports.page.exportUnavailable')}
              aria-describedby={exportId}
              onClick={exportSummary}
            >
              {t('reports.page.exportReport')}
            </Button>
          ) : undefined
        }
      />

      <div className="reports-tabs-bar no-print">
        <TabStrip tabs={tabs} activeKey={activeTab} onSelect={selectTab} />
      </div>

      {activeTab !== 'inventory' && (
        <div className="reports-toolbar no-print">
          <DateRangeSelector value={range} onChange={setRange} />
        </div>
      )}

      {activeTab === 'overview' && (
        <>
          {!canExportSummary && (
            <p id={exportId} className="reports-export-note">
              {t('reports.page.exportUnavailable')}
            </p>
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
            {visible('salesOverview') && (
              <DeferredChart>
                <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
                  <SalesOverviewCard range={range} />
                </Suspense>
              </DeferredChart>
            )}
            {visible('salesByCategory') && (
              <DeferredChart>
                <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
                  <SalesByCategoryCard range={range} />
                </Suspense>
              </DeferredChart>
            )}
          </div>

          <Card
            title={t('reports.directory.title')}
            description={t('reports.directory.description')}
          >
            <div className="reports-directory">
              {directoryLinks.map((item) => (
                <Link key={item.to} to={item.to} className="reports-directory__item">
                  <strong className="reports-directory__title">{item.title}</strong>
                  <span className="reports-directory__desc">{item.description}</span>
                </Link>
              ))}
            </div>
          </Card>

          <div className="reports-tables">
            <RecentReportsTable range={range} />
            {visible('topProducts') && <TopProductsTable range={range} />}
          </div>
        </>
      )}

      {activeTab === 'financial' && visible('financial') && (
        <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
          <FinancialTab range={range} />
        </Suspense>
      )}

      {activeTab === 'receivables' && visible('receivables') && (
        <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
          <ReceivablesTab range={range} />
        </Suspense>
      )}

      {activeTab === 'inventory' && visible('inventory') && (
        <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
          <InventoryValuationTab />
        </Suspense>
      )}

      {activeTab === 'commercial' && visible('commercial') && (
        <Suspense fallback={<Skeleton label={t('reports.loading')} />}>
          <CommercialTab range={range} />
        </Suspense>
      )}
    </section>
  );
}
