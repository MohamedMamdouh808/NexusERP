import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AP_PERMISSIONS, EXPENSE_PERMISSIONS } from '@nexuserp/shared';

import { Card, ErrorState, Input, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import * as apClient from '../../services/ap-client';
import { hasPermission, useSession } from '../../services/auth-session';
import * as expensesClient from '../../services/expenses-client';

export function PnlApPanel() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const canReadPnl = hasPermission(session, EXPENSE_PERMISSIONS.read);
  const canReadAp = hasPermission(session, AP_PERMISSIONS.read);

  const now = new Date();
  const [from, setFrom] = useState(
    `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`,
  );
  const [to, setTo] = useState(now.toISOString().slice(0, 10));

  const pnlQuery = useQuery({
    queryKey: ['expenses', 'pnl', from, to],
    queryFn: async () => {
      const res = await expensesClient.getPnlReport(from, to);
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canReadPnl && Boolean(from) && Boolean(to) && to >= from,
  });

  const agingQuery = useQuery({
    queryKey: ['ap', 'aging'],
    queryFn: async () => {
      const res = await apClient.getApAging();
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canReadAp,
  });

  if (!canReadPnl && !canReadAp) return null;

  return (
    <div className="wave2-reports-grid">
      {canReadPnl && (
        <Card title={t('reports.pnl.title')} description={t('reports.pnl.description')}>
          <div className="wave2-two-col">
            <Input id="pnl-from" type="date" label={t('reports.pnl.from')} value={from} onChange={(e) => setFrom(e.target.value)} />
            <Input id="pnl-to" type="date" label={t('reports.pnl.to')} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {pnlQuery.isPending ? (
            <Skeleton label={t('reports.pnl.loading')} />
          ) : pnlQuery.isError || !pnlQuery.data ? (
            <ErrorState message={t('reports.pnl.loadError')} onRetry={() => void pnlQuery.refetch()} />
          ) : (
            <dl className="wave2-pnl-list">
              <div><dt>{t('reports.pnl.grossRevenue')}</dt><dd className="qty">{formatMoneyLocalized(pnlQuery.data.grossRevenue, currency, 2)}</dd></div>
              <div><dt>{t('reports.pnl.creditNotes')}</dt><dd className="qty">-{formatMoneyLocalized(pnlQuery.data.creditNotes, currency, 2)}</dd></div>
              <div><dt>{t('reports.pnl.netRevenue')}</dt><dd className="qty">{formatMoneyLocalized(pnlQuery.data.netRevenue, currency, 2)}</dd></div>
              <div><dt>{t('reports.pnl.estimatedCogs')}</dt><dd className="qty">-{formatMoneyLocalized(pnlQuery.data.estimatedCogs, currency, 2)}</dd></div>
              <div><dt>{t('reports.pnl.grossProfit')}</dt><dd className="qty">{formatMoneyLocalized(pnlQuery.data.grossProfit, currency, 2)} ({pnlQuery.data.grossMarginPercent}%)</dd></div>
              <div><dt>{t('reports.pnl.operatingExpenses')}</dt><dd className="qty">-{formatMoneyLocalized(pnlQuery.data.operatingExpenses, currency, 2)}</dd></div>
              <div className="wave2-pnl-net"><dt>{t('reports.pnl.netProfit')}</dt><dd className="qty">{formatMoneyLocalized(pnlQuery.data.netProfit, currency, 2)} ({pnlQuery.data.netMarginPercent}%)</dd></div>
            </dl>
          )}
        </Card>
      )}

      {canReadAp && (
        <Card title={t('reports.apAging.title')} description={t('reports.apAging.description')}>
          {agingQuery.isPending ? (
            <Skeleton label={t('reports.apAging.loading')} />
          ) : agingQuery.isError || !agingQuery.data ? (
            <ErrorState message={t('reports.apAging.loadError')} onRetry={() => void agingQuery.refetch()} />
          ) : (
            <dl className="wave2-pnl-list">
              <div><dt>{t('reports.apAging.current')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.current, currency, 2)}</dd></div>
              <div><dt>{t('reports.apAging.days1To30')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.days1To30, currency, 2)}</dd></div>
              <div><dt>{t('reports.apAging.days31To60')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.days31To60, currency, 2)}</dd></div>
              <div><dt>{t('reports.apAging.days61To90')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.days61To90, currency, 2)}</dd></div>
              <div><dt>{t('reports.apAging.days90Plus')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.days90Plus, currency, 2)}</dd></div>
              <div className="wave2-pnl-net"><dt>{t('reports.apAging.totalPayable')}</dt><dd className="qty">{formatMoneyLocalized(agingQuery.data.totalPayable, currency, 2)}</dd></div>
            </dl>
          )}
        </Card>
      )}
    </div>
  );
}
