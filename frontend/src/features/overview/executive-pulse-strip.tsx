import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../components/ui';
import { formatMoneyLocalized } from '../../lib/i18n-format';
import type { KpiHighlights } from '../../services/reports-client';

export interface ExecutivePulseStripProps {
  readonly highlights: KpiHighlights;
  readonly currency: string;
  readonly periodLabel: string;
}

function marginTone(marginPercent: string | null): 'success' | 'warning' | 'destructive' | 'neutral' {
  if (marginPercent === null) return 'neutral';
  const n = Number(marginPercent);
  if (Number.isNaN(n)) return 'neutral';
  if (n >= 25) return 'success';
  if (n >= 5) return 'warning';
  return 'destructive';
}

/**
 * Executive Financial Pulse strip on the Overview page.
 *
 * Surfaces operational profitability, cash collection efficiency, live inventory
 * valuation, and top commercial performers in a single scannable row powered by
 * the existing `/reports/kpi-summary` round trip (zero extra HTTP requests).
 */
export function ExecutivePulseStrip({
  highlights,
  currency,
  periodLabel,
}: ExecutivePulseStripProps) {
  const { t } = useTranslation();

  const collectionRateNum =
    highlights.collectionRatePercent !== null
      ? Math.min(100, Math.max(0, Number(highlights.collectionRatePercent) || 0))
      : 0;

  return (
    <section className="overview-pulse" aria-label={t('dashboard.pulse.ariaLabel')}>
      <div className="overview-pulse__header">
        <div>
          <h2 className="overview-page__section-title">{t('dashboard.pulse.title')}</h2>
          <p className="overview-pulse__subtitle">
            {t('dashboard.pulse.subtitle', { period: periodLabel })}
          </p>
        </div>
        <Link className="reports-inline-link" to="/reports?tab=financial">
          {t('dashboard.pulse.openReports')}
        </Link>
      </div>

      <div className="overview-pulse__grid">
        <Link className="pulse-card pulse-card--link" to="/reports?tab=financial">
          <div className="pulse-card__top">
            <span className="pulse-card__label">{t('dashboard.pulse.grossProfit')}</span>
            <Badge tone={marginTone(highlights.grossMarginPercent)}>
              {highlights.grossMarginPercent !== null
                ? `${highlights.grossMarginPercent}%`
                : t('dashboard.pulse.noMargin')}
            </Badge>
          </div>
          <strong className="pulse-card__value">
            {formatMoneyLocalized(highlights.estimatedGrossProfit, currency, 2)}
          </strong>
          <span className="pulse-card__meta">
            {t('dashboard.pulse.estCost', {
              cost: formatMoneyLocalized(highlights.estimatedCost, currency, 2),
            })}
          </span>
        </Link>

        <Link className="pulse-card pulse-card--link" to="/reports?tab=receivables">
          <div className="pulse-card__top">
            <span className="pulse-card__label">{t('dashboard.pulse.collectionRate')}</span>
            <span className="pulse-card__tag">{periodLabel}</span>
          </div>
          <strong className="pulse-card__value">
            {highlights.collectionRatePercent !== null
              ? `${highlights.collectionRatePercent}%`
              : '—'}
          </strong>
          <div className="pulse-meter" aria-hidden="true">
            <div
              className="pulse-meter__fill"
              style={{ width: `${collectionRateNum}%` }}
            />
          </div>
          <span className="pulse-card__meta">{t('dashboard.pulse.collectionHint')}</span>
        </Link>

        <Link className="pulse-card pulse-card--link" to="/reports?tab=inventory">
          <div className="pulse-card__top">
            <span className="pulse-card__label">{t('dashboard.pulse.inventoryValue')}</span>
            <span className="pulse-card__tag">
              {t('dashboard.pulse.skusCount', { count: highlights.inventorySkuCount })}
            </span>
          </div>
          <strong className="pulse-card__value">
            {formatMoneyLocalized(highlights.inventoryCostValue, currency, 2)}
          </strong>
          <span className="pulse-card__meta">
            {t('dashboard.pulse.retailValue', {
              retail: formatMoneyLocalized(highlights.inventoryRetailValue, currency, 2),
            })}
          </span>
        </Link>

        <div className="pulse-card">
          <div className="pulse-card__top">
            <span className="pulse-card__label">{t('dashboard.pulse.topPerformers')}</span>
            <Link className="pulse-card__mini-link" to="/reports?tab=commercial">
              {t('dashboard.pulse.details')}
            </Link>
          </div>
          <div className="pulse-leaders">
            <div className="pulse-leaders__row">
              <span className="pulse-leaders__role">{t('dashboard.pulse.topCustomer')}</span>
              {highlights.topCustomer ? (
                <Link
                  className="pulse-leaders__name"
                  to={`/contacts/${highlights.topCustomer.customerId}`}
                >
                  {highlights.topCustomer.customerName}
                </Link>
              ) : (
                <span className="pulse-leaders__empty">—</span>
              )}
              {highlights.topCustomer && (
                <span className="pulse-leaders__amount">
                  {formatMoneyLocalized(highlights.topCustomer.revenue, currency, 2)}
                </span>
              )}
            </div>
            <div className="pulse-leaders__row">
              <span className="pulse-leaders__role">{t('dashboard.pulse.topProduct')}</span>
              {highlights.topProduct ? (
                <Link
                  className="pulse-leaders__name"
                  to={`/products/${highlights.topProduct.productId}`}
                >
                  {highlights.topProduct.productName}
                </Link>
              ) : (
                <span className="pulse-leaders__empty">—</span>
              )}
              {highlights.topProduct && (
                <span className="pulse-leaders__amount">
                  {formatMoneyLocalized(highlights.topProduct.revenue, currency, 2)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
