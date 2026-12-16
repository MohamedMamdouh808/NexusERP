import { useEffect, useRef, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const SALES_ORDER_STATUS_COLOURS: Record<string, string> = {
  DRAFT: 'var(--color-chart-status-draft)',
  CONFIRMED: 'var(--color-chart-status-confirmed)',
  SHIPPED: 'var(--color-chart-status-shipped)',
  CANCELLED: 'var(--color-chart-status-cancelled)',
};

const AGING_COLOURS = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
];

const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: 'var(--color-card)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-md)',
  boxShadow: 'var(--shadow-md, var(--shadow-sm))',
  color: 'var(--color-foreground)',
  fontSize: '0.8125rem',
};

interface SalesChartRow {
  readonly label: string;
  readonly value: string;
  readonly trend: number;
}

interface StatusChartRow {
  readonly status: string;
  readonly count: number;
}

interface AgingChartRow {
  readonly key: string;
  readonly label: string;
  readonly count: number;
}

function formatCompactValue(value: string, language: string): string {
  const number = Number(value);
  if (Number.isNaN(number)) return value;
  return new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 }).format(number);
}

/** Measures the chart container width reliably without Recharts v3 ResponsiveContainer height collapse. */
function useMeasuredWidth(fallback = 420) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}

export function SalesTrendChart({ rows, language, trendLabel, valueLabel }: {
  readonly rows: readonly SalesChartRow[];
  readonly language: string;
  readonly trendLabel: string;
  readonly valueLabel: string;
}) {
  const { ref, width } = useMeasuredWidth(480);
  const numericRows = rows.map((row) => ({
    label: row.label,
    value: Number(row.value) || 0,
    trend: Number(row.trend) || 0,
  }));

  return (
    <div className="dashboard-chart-box">
      <div className="reports-overview__legend">
        <span>
          <span className="reports-legend-chip reports-legend-chip--current" aria-hidden="true" />
          {valueLabel}
        </span>
        <span>
          <span className="reports-legend-chip reports-legend-chip--previous" aria-hidden="true" />
          {trendLabel}
        </span>
      </div>
      <div className="dashboard-chart-box__canvas" ref={ref}>
        <ComposedChart
          width={width}
          height={230}
          data={numericRows}
          margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
        >
          <defs>
            <linearGradient id="overviewSalesAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.24} />
              <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            stroke="var(--color-muted-foreground)"
            fontSize={12}
          />
          <YAxis
            width={52}
            axisLine={false}
            tickLine={false}
            stroke="var(--color-muted-foreground)"
            fontSize={12}
            tickFormatter={(value) => formatCompactValue(String(value), language)}
          />
          <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} />
          <Area
            type="monotone"
            dataKey="value"
            name={valueLabel}
            stroke="var(--color-chart-1)"
            strokeWidth={2.5}
            fill="url(#overviewSalesAreaGrad)"
            dot={{ r: 3, fill: 'var(--color-chart-1)', strokeWidth: 0 }}
            activeDot={{ r: 5, fill: 'var(--color-chart-1)', stroke: 'var(--color-card)', strokeWidth: 2 }}
          />
          <Line
            type="monotone"
            dataKey="trend"
            name={trendLabel}
            stroke="var(--color-chart-5)"
            strokeWidth={1.75}
            strokeDasharray="4 4"
            dot={false}
          />
        </ComposedChart>
      </div>
    </div>
  );
}

export function DocumentStatusChart({ rows }: { readonly rows: readonly StatusChartRow[] }) {
  const { ref, width } = useMeasuredWidth(420);

  return (
    <div className="dashboard-chart-box__canvas" ref={ref}>
      <BarChart
        width={width}
        height={230}
        data={rows as StatusChartRow[]}
        margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
      >
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--color-border)" />
        <XAxis
          dataKey="status"
          axisLine={false}
          tickLine={false}
          stroke="var(--color-muted-foreground)"
          fontSize={12}
        />
        <YAxis
          width={38}
          allowDecimals={false}
          axisLine={false}
          tickLine={false}
          stroke="var(--color-muted-foreground)"
          fontSize={12}
        />
        <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} cursor={{ fill: 'var(--color-muted)', opacity: 0.6 }} />
        <Bar dataKey="count" radius={[8, 8, 0, 0]} maxBarSize={44}>
          {rows.map((entry) => (
            <Cell key={entry.status} fill={SALES_ORDER_STATUS_COLOURS[entry.status] ?? 'var(--color-chart-5)'} />
          ))}
        </Bar>
      </BarChart>
    </div>
  );
}

export function ReceivablesAgingChart({ rows }: { readonly rows: readonly AgingChartRow[] }) {
  const { ref, width } = useMeasuredWidth(240);
  const size = Math.min(260, Math.max(180, width));

  return (
    <div className="dashboard-chart-box__canvas dashboard-chart-box__canvas--donut" ref={ref}>
      <PieChart width={size} height={210}>
        <Pie
          data={rows as AgingChartRow[]}
          dataKey="count"
          nameKey="label"
          cx="50%"
          cy="50%"
          innerRadius={52}
          outerRadius={84}
          paddingAngle={3}
          cornerRadius={5}
          stroke="none"
        >
          {rows.map((entry, index) => (
            <Cell key={entry.key} fill={AGING_COLOURS[index % AGING_COLOURS.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} />
      </PieChart>
    </div>
  );
}
