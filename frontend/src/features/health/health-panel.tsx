import { useTranslation } from 'react-i18next';

import { Button, Card, Skeleton, StatusBadge } from '../../components/ui';
import { isRateLimited } from '../../lib/api-client';
import { useHealth } from './use-health';

function formatUptime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${secs}s`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

/**
 * The health status panel (T087).
 */
export function HealthPanel() {
  const { data, isPending, isFetching, isError, dataUpdatedAt, refetch } = useHealth();
  const { t } = useTranslation();

  if (isPending) {
    return (
      <Card>
        <Skeleton label={t('health.loading')} />
      </Card>
    );
  }

  if (isError || data === undefined) {
    return (
      <Card>
        <div className="health-panel__error" role="alert">
          <p>{t('health.loadError')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refetch()}>
          {t('health.tryAgain')}
        </Button>
      </Card>
    );
  }

  if (data.kind === 'failed') {
    const { failure } = data;

    return (
      <Card>
        <div className="health-panel__error" role="alert">
          <p>{failure.message}</p>

          {isRateLimited(failure) && failure.retryAfterSeconds !== null && (
            <p className="health-panel__retry-after">
              {t('health.retryAfter', { count: failure.retryAfterSeconds })}
            </p>
          )}

          <p className="health-panel__request-id">
            {t('health.requestId')}
            <span className="mono">{failure.requestId}</span> · HTTP {failure.status}
          </p>
        </div>

        <Button type="button" variant="secondary" onClick={() => void refetch()}>
          {t('health.tryAgain')}
        </Button>
      </Card>
    );
  }

  const { report } = data;
  const databaseOk = report.checks.database.status === 'ok';
  const appOk = report.checks.application.status === 'ok';
  const checkedAt = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : '—';

  return (
    <Card>
      <div className="health-panel__summary" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--spacing-md)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--spacing-sm)' }}>
          <StatusBadge tone="success">{t('health.healthy')}</StatusBadge>
          <span className="form-help-text">{checkedAt}</span>
        </div>
        <Button type="button" variant="secondary" loading={isFetching} onClick={() => void refetch()}>
          {t('health.tryAgain')}
        </Button>
      </div>

      <div className="invoice-metrics">
        <div className="invoice-metric-card">
          <span className="invoice-metric-card__label">{t('health.application')}</span>
          <strong className="invoice-metric-card__value">
            <StatusBadge tone={appOk ? 'success' : 'warning'}>
              {appOk ? 'OK' : report.checks.application.status.toUpperCase()}
            </StatusBadge>
          </strong>
        </div>
        <div className="invoice-metric-card">
          <span className="invoice-metric-card__label">{t('health.database')}</span>
          <strong className="invoice-metric-card__value numeric-cell">
            {databaseOk ? `${report.checks.database.latencyMs} ms` : t('health.unavailable')}
          </strong>
        </div>
        <div className="invoice-metric-card">
          <span className="invoice-metric-card__label">Uptime</span>
          <strong className="invoice-metric-card__value numeric-cell" title={t('health.uptime', { seconds: report.uptimeSeconds })}>
            {formatUptime(report.uptimeSeconds)}
          </strong>
          <span className="sr-only">{t('health.uptime', { seconds: report.uptimeSeconds })}</span>
        </div>
      </div>
    </Card>
  );
}