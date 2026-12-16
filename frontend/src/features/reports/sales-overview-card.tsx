import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Card, ErrorState, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import {
  getPaymentsReceivedOverTime,
  getPurchasesOverTime,
  getSalesOverTime,
  type OverTimeResponse,
} from '../../services/reports-client';
import type { DateRange } from './date-range-selector';
import { ChartFrame } from './chart-frame';

type Segment = 'sales' | 'orders' | 'invoices';

const SEGMENTS: readonly Segment[] = ['sales', 'orders', 'invoices'];

/** Shape of the over-time responses the chart reads. */
interface OverTimeLike {
  readonly label: string;
  readonly value: string;
  readonly count: number;
}

/** A bucket label rendered the way people read dates ("Nov 19"), never a raw timestamp. */
function formatBucketLabel(label: string, language: string): string {
  const date = new Date(label);
  if (Number.isNaN(date.getTime())) return label;
  return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(date);
}

/** A value compacted for an axis: thousands collapse to a readable scale. */
function formatCompactValue(value: string, language: string): string {
  const number = Number(value);
  if (Number.isNaN(number)) return value;
  return new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 }).format(number);
}

function allZero(buckets: readonly OverTimeLike[]): boolean {
  // An empty series is an empty chart too: show the informative state rather
  // than axes with nothing drawn on them.
  return buckets.every((bucket) => Number(bucket.value) === 0);
}

/** A three-point moving average, drawn as the trend of a noisy series. */
function movingAverages(values: readonly string[]): number[] {
  const numbers = values.map(Number);
  return numbers.map((_, index) => {
    const window = numbers.slice(Math.max(0, index - 1), Math.min(numbers.length, index + 2));
    return window.reduce((sum, value) => (Number.isFinite(value) ? sum + value : sum), 0) / window.length;
  });
}

/** The source each segment reads: three distinct server streams. */
async function segmentQuery(segment: Segment, start: string, end: string, signal: AbortSignal): Promise<OverTimeResponse> {
  if (segment === 'sales') return getSalesOverTime(start, end, signal);
  if (segment === 'orders') return getPurchasesOverTime(start, end, signal);
  return getPaymentsReceivedOverTime(start, end, signal);
}

export function SalesOverviewCard({ range }: { readonly range: DateRange }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const currency = useOrganizationCurrency();
  const [segment, setSegment] = useState<Segment>('sales');

  const query = useQuery({
    queryKey: ['reports', 'sales-overview', segment, range.start, range.end],
    queryFn: ({ signal }) => segmentQuery(segment, range.start, range.end, signal),
  });

  const buckets = query.data?.buckets ?? [];
  const empty = buckets.length === 0 || allZero(buckets);
  const trend = movingAverages(buckets.map((bucket) => bucket.value));
  const chartRows = buckets.map((bucket, index) => ({
    label: formatBucketLabel(String(bucket.label), language),
    // Recharts v3 computes its Y domain from these values; strings collapse
    // the axis to zero height, so pass numbers.
    value: Number(bucket.value) || 0,
    trend: trend[index],
  }));

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const update = () => {
      const next = Math.round(canvas.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [query.isSuccess, segment]);

  const chartWidth = width > 0 ? width : 640;

  const segmentSwitch = (
    <SalesOverviewSegments segment={segment} setSegment={setSegment} />
  );

  if (query.isPending) {
    return (
      <Card title={t('reports.page.salesOverview')} actions={segmentSwitch}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (query.isError) {
    return (
      <Card title={t('reports.page.salesOverview')} actions={segmentSwitch}>
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      </Card>
    );
  }

  return (
    <ChartFrame
      title={t('reports.page.salesOverview')}
      actions={segmentSwitch}
      definition={t('reports.page.salesOverviewDefinition')}
      summary={t('reports.page.salesOverviewSummary', { segment: t(`reports.page.segments.${segment}`) })}
      table={buckets.map((bucket) => ({
        label: formatBucketLabel(String(bucket.label), language),
        value: formatMoneyLocalized(String(bucket.value), currency, 2),
      }))}
      isEmpty={empty}
      emptyTitle={t('reports.page.salesOverviewEmptyTitle')}
      emptyDescription={t('reports.page.salesOverviewEmptyDescription')}
      focusValues={chartRows.map((row) => ({ label: row.label, value: formatMoneyLocalized(String(row.value), currency, 2) }))}
      focusValuesLabel={t('reports.page.focusValuesLabel')}
    >
      <div className="dashboard-chart-box">
        <div className="reports-overview__legend">
          <span>
            <span className="reports-legend-chip reports-legend-chip--current" aria-hidden="true" />
            {t(`reports.page.segments.${segment}`)}
          </span>
          <span>
            <span className="reports-legend-chip reports-legend-chip--previous" aria-hidden="true" />
            {t('reports.page.salesOverviewTrend')}
          </span>
        </div>
        <div className="dashboard-chart-box__canvas" ref={canvasRef}>
          <ComposedChart
            key={segment}
            width={chartWidth}
            height={230}
            data={chartRows}
            margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
          >
            <defs>
              <linearGradient id="reportsSalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.24} />
                <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--color-border)" />
            <XAxis
              dataKey="label"
              minTickGap={24}
              axisLine={false}
              tickLine={false}
              stroke="var(--color-muted-foreground)"
              fontSize={12}
            />
            <YAxis
              width={54}
              axisLine={false}
              tickLine={false}
              stroke="var(--color-muted-foreground)"
              fontSize={12}
              tickFormatter={(value) => formatCompactValue(String(value), language)}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--color-card)',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-sm)',
                color: 'var(--color-foreground)',
                fontSize: '0.8125rem',
              }}
            />
            <Area
              type="monotone"
              dataKey="value"
              name={t(`reports.page.segments.${segment}`)}
              stroke="var(--color-chart-1)"
              strokeWidth={2.5}
              fill="url(#reportsSalesAreaGrad)"
              dot={{ r: 3, fill: 'var(--color-chart-1)', strokeWidth: 0 }}
              activeDot={{ r: 5, fill: 'var(--color-chart-1)', stroke: 'var(--color-card)', strokeWidth: 2 }}
            />
            <Line
              type="monotone"
              dataKey="trend"
              name={t('reports.page.salesOverviewTrend')}
              stroke="var(--color-chart-5)"
              strokeWidth={1.75}
              strokeDasharray="4 4"
              dot={false}
            />
          </ComposedChart>
        </div>
      </div>
    </ChartFrame>
  );
}

/** The segment switch for the sales overview: sales, orders and invoices. */
export function SalesOverviewSegments({
  segment,
  setSegment,
}: {
  segment: Segment;
  setSegment: (segment: Segment) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="reports-segmented" role="tablist" aria-label={t('reports.page.salesOverview')}>
      {SEGMENTS.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={segment === value}
          className={['reports-segmented__button', segment === value && 'is-active'].filter(Boolean).join(' ')}
          onClick={() => setSegment(value)}
        >
          {t(`reports.page.segments.${value}`)}
        </button>
      ))}
    </div>
  );
}
