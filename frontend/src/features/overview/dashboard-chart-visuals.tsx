import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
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

export function SalesTrendChart({ rows, language, trendLabel, valueLabel }: {
  readonly rows: readonly SalesChartRow[];
  readonly language: string;
  readonly trendLabel: string;
  readonly valueLabel: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={rows}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="label" />
        <YAxis width={56} tickFormatter={(value) => formatCompactValue(String(value), language)} />
        <Tooltip />
        <Legend verticalAlign="bottom" />
        <Line type="monotone" dataKey="trend" name={trendLabel} stroke="var(--color-chart-5)" strokeDasharray="4 4" dot={false} />
        <Line type="monotone" dataKey="value" name={valueLabel} stroke="var(--color-chart-1)" />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function DocumentStatusChart({ rows }: { readonly rows: readonly StatusChartRow[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={rows}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="status" />
        <YAxis width={40} allowDecimals={false} />
        <Tooltip />
        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
          {rows.map((entry) => (
            <Cell key={entry.status} fill={SALES_ORDER_STATUS_COLOURS[entry.status] ?? 'var(--color-chart-5)'} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ReceivablesAgingChart({ rows }: { readonly rows: readonly AgingChartRow[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <PieChart>
        <Pie data={rows} dataKey="count" nameKey="label" outerRadius={90}>
          {rows.map((entry, index) => (
            <Cell key={entry.key} fill={AGING_COLOURS[index % AGING_COLOURS.length]} />
          ))}
        </Pie>
        <Legend layout="vertical" align="right" />
      </PieChart>
    </ResponsiveContainer>
  );
}
