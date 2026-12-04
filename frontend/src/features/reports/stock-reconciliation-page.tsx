import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../components/shell/page-header';
import { Card, ErrorState, Skeleton } from '../../components/ui';
import { formatQuantityLocalized } from '../../lib/i18n-format';
import { getStockReconciliation, type ReconciliationResponse } from '../../services/reports-client';

export function StockReconciliationPage() {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<ReconciliationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { setData(await getStockReconciliation()); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  return (
    <section aria-label={t('reports.reconciliation.sectionAria')}>
      <PageHeader title={t('reports.reconciliation.title')} />
      <Card title={t('reports.reconciliation.title')}>
        {loading ? <Skeleton label={t('reports.loading')} /> :
          error ? <ErrorState message={error} onRetry={() => void load()} /> :
          !data || data.items.length === 0 ? <p>{t('reports.reconciliation.clean', { time: data ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.checkedAt)) : '' })}</p> :
          <>
            <p role="status">{t('reports.reconciliation.issueCount', { count: data.total })}</p>
            <div className="table-container table-container--fixed">
              <div className="table-scroll">
                <table className="data-table" aria-label={t('reports.reconciliation.title')}>
                  <thead><tr>
                    <th scope="col">{t('reports.reconciliation.warehouse')}</th>
                    <th scope="col">{t('reports.reconciliation.product')}</th>
                    <th scope="col" className="numeric-cell">{t('reports.reconciliation.onHand')}</th>
                    <th scope="col" className="numeric-cell">{t('reports.reconciliation.movementTotal')}</th>
                    <th scope="col" className="numeric-cell">{t('reports.reconciliation.reserved')}</th>
                    <th scope="col" className="numeric-cell">{t('reports.reconciliation.reservationTotal')}</th>
                    <th scope="col">{t('reports.reconciliation.issue')}</th>
                  </tr></thead>
                  <tbody>{data.items.map((row) => <ReconciliationTableRow key={`${row.warehouseId}:${row.productId}`} row={row} language={i18n.language === 'ar' ? 'ar' : 'en'} />)}</tbody>
                </table>
              </div>
            </div>
          </>}
      </Card>
    </section>
  );
}

function ReconciliationTableRow({ row, language }: { readonly row: ReconciliationResponse['items'][number]; readonly language: 'en' | 'ar' }) {
  const { t } = useTranslation();
  return <tr>
    <td>{row.warehouseName}</td>
    <td>{row.productName} <span className="text-muted">({row.unitOfMeasure})</span></td>
    <td className="numeric-cell">{formatQuantityLocalized(row.onHand, language)}</td>
    <td className="numeric-cell">{formatQuantityLocalized(row.movementSum, language)}</td>
    <td className="numeric-cell">{formatQuantityLocalized(row.reserved, language)}</td>
    <td className="numeric-cell">{formatQuantityLocalized(row.reservationSum, language)}</td>
    <td>{row.kinds.map((kind) => t(`reports.reconciliation.kinds.${kind}`, { defaultValue: kind })).join(', ')}</td>
  </tr>;
}
