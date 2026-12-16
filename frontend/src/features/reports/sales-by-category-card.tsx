import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';

import { Card, ErrorState, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { getSalesByCategory } from '../../services/reports-client';
import type { DateRange } from './date-range-selector';
import { ChartFrame } from './chart-frame';

const CATEGORY_COLORS = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
];

export function SalesByCategoryCard({ range }: { readonly range: DateRange }) {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();

  const query = useQuery({
    queryKey: ['reports', 'sales-by-category', range.start, range.end],
    queryFn: () => getSalesByCategory(range.start, range.end),
  });

  const rows = query.data?.rows ?? [];
  const pieRows = rows.map((row) => ({ ...row, revenueNum: Number(row.revenue) || 0 }));
  const totalRevenue = pieRows.reduce((sum, row) => sum + row.revenueNum, 0);

  if (query.isPending) {
    return (
      <Card title={t('reports.page.salesByCategory')}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (query.isError) {
    return (
      <Card title={t('reports.page.salesByCategory')}>
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      </Card>
    );
  }

  const isEmpty = rows.length === 0;

  return (
    <ChartFrame
      title={t('reports.page.salesByCategory')}
      definition={t('reports.page.salesByCategoryDefinition')}
      summary={t('reports.page.salesByCategorySummary')}
      table={rows.map((row) => ({
        label: row.category,
        value: formatMoneyLocalized(row.revenue, currency, 2),
      }))}
      isEmpty={isEmpty}
      emptyTitle={t('reports.page.salesByCategoryEmptyTitle')}
      emptyDescription={t('reports.page.salesByCategoryEmptyDescription')}
      focusValues={rows.map((row) => ({ label: row.category, value: formatMoneyLocalized(row.revenue, currency, 2) }))}
      focusValuesLabel={t('reports.page.focusValuesLabel')}
    >
      <div className="sales-category-layout">
        <div className="sales-category-donut">
          <PieChart width={196} height={196}>
            <Pie
              data={pieRows}
              dataKey="revenueNum"
              nameKey="category"
              cx="50%"
              cy="50%"
              innerRadius={56}
              outerRadius={84}
              paddingAngle={pieRows.length > 1 ? 3 : 0}
              cornerRadius={6}
              stroke="none"
            >
              {pieRows.map((_, index) => (
                <Cell key={index} fill={CATEGORY_COLORS[index % CATEGORY_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-card)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-sm)',
                color: 'var(--color-foreground)',
                fontSize: '0.8125rem',
              }}
              labelStyle={{ color: 'var(--color-foreground)' }}
            />
          </PieChart>
          <div className="sales-category-donut__center" aria-hidden="true">
            <span className="sales-category-donut__total">
              {formatMoneyLocalized(totalRevenue.toFixed(2), currency, 2)}
            </span>
          </div>
        </div>

        <ul className="sales-category-list">
          {pieRows.map((row, index) => {
            const share = totalRevenue > 0 ? ((row.revenueNum / totalRevenue) * 100).toFixed(1) : '0.0';
            return (
              <li key={row.category} className="sales-category-list__row">
                <span className="sales-category-list__name">
                  <span
                    className={`sales-category-list__dot sales-category-list__dot--${(index % 5) + 1}`}
                    aria-hidden="true"
                  />
                  <span>{row.category}</span>
                </span>
                <span className="sales-category-list__share">{share}%</span>
                <strong className="sales-category-list__amount">
                  {formatMoneyLocalized(row.revenue, currency, 2)}
                </strong>
              </li>
            );
          })}
        </ul>
      </div>
    </ChartFrame>
  );
}
