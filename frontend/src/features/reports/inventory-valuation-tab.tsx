import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { Badge, Button, Card, ErrorState, Select, Skeleton } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { csvLines, downloadCsv } from '../../lib/csv';
import { getInventoryValuation, getStockHealth } from '../../services/reports-client';

export function InventoryValuationTab() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const [slowDays, setSlowDays] = useState(60);

  const valuationQuery = useQuery({
    queryKey: ['reports', 'inventory-valuation', slowDays],
    queryFn: ({ signal }) => getInventoryValuation(slowDays, signal),
  });
  const healthQuery = useQuery({
    queryKey: ['reports', 'stock-health'],
    queryFn: ({ signal }) => getStockHealth(signal),
  });

  if (valuationQuery.isPending) {
    return (
      <Card title={t('reports.inventoryValuation.title')}>
        <Skeleton label={t('reports.loading')} />
      </Card>
    );
  }
  if (valuationQuery.isError) {
    return (
      <Card title={t('reports.inventoryValuation.title')}>
        <ErrorState
          message={valuationQuery.error.message}
          onRetry={() => void valuationQuery.refetch()}
        />
      </Card>
    );
  }

  const v = valuationQuery.data;
  const h = healthQuery.data;

  function exportSlowMoving() {
    const rows = v.slowMoving.map((row) => [
      row.sku,
      row.productName,
      row.categoryName,
      row.onHand,
      row.costValue,
      row.lastShippedAt ?? t('reports.inventoryValuation.neverShipped'),
    ]);
    downloadCsv(
      `nexuserp-slow-moving-stock-${slowDays}d.csv`,
      csvLines(
        [
          t('reports.inventoryValuation.columns.sku'),
          t('reports.inventoryValuation.columns.product'),
          t('reports.inventoryValuation.columns.category'),
          t('reports.inventoryValuation.columns.onHand'),
          t('reports.inventoryValuation.columns.costValue'),
          t('reports.inventoryValuation.columns.lastShipped'),
        ],
        rows,
      ),
    );
  }

  return (
    <div className="reports-tab-panel">
      <div className="reports-kpis">
        <Card className="reports-kpi" title={t('reports.inventoryValuation.kpis.costValue')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(v.totals.totalCostValue, currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {t('reports.inventoryValuation.skusInStock', { count: v.totals.totalSkuCount })}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.inventoryValuation.kpis.retailValue')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(v.totals.totalRetailValue, currency, 2)}
          </p>
          <p className="reports-kpi__change">
            {t('reports.inventoryValuation.unitsOnHand', { units: v.totals.totalUnitsOnHand })}
          </p>
        </Card>
        <Card className="reports-kpi" title={t('reports.inventoryValuation.kpis.potentialMargin')}>
          <p className="reports-kpi__value">
            {formatMoneyLocalized(v.totals.potentialMarginValue, currency, 2)}
          </p>
          <p className="reports-kpi__change">{t('reports.inventoryValuation.retailMinusCost')}</p>
        </Card>
        <Card className="reports-kpi" title={t('reports.inventoryValuation.kpis.stockAlerts')}>
          <p className="reports-kpi__value">
            {h ? String(h.lowStock + h.outOfStock) : '—'}
          </p>
          <p className="reports-kpi__change">
            {h
              ? t('reports.inventoryValuation.alertSplit', {
                  low: h.lowStock,
                  out: h.outOfStock,
                })
              : ''}
          </p>
        </Card>
      </div>

      <div className="reports-detail-grid">
        <Card
          title={t('reports.inventoryValuation.byWarehouseTitle')}
          actions={
            <Link className="reports-inline-link" to="/reports/stock-on-hand">
              {t('reports.directory.stockOnHand')}
            </Link>
          }
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.inventoryValuation.columns.warehouse')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.skus')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.onHand')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.costValue')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.retailValue')}</th>
                </tr>
              </thead>
              <tbody>
                {v.byWarehouse.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="reports-empty-cell">
                      {t('reports.inventoryValuation.noStock')}
                    </td>
                  </tr>
                ) : (
                  v.byWarehouse.map((row) => (
                    <tr key={row.warehouseId}>
                      <td>{row.warehouseName}</td>
                      <td className="numeric-cell">{row.skuCount}</td>
                      <td className="numeric-cell">{row.unitsOnHand}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.costValue, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.retailValue, currency, 2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t('reports.inventoryValuation.byCategoryTitle')}>
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.inventoryValuation.columns.category')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.skus')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.onHand')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.costValue')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.retailValue')}</th>
                </tr>
              </thead>
              <tbody>
                {v.byCategory.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="reports-empty-cell">
                      {t('reports.inventoryValuation.noStock')}
                    </td>
                  </tr>
                ) : (
                  v.byCategory.map((row) => (
                    <tr key={row.categoryId}>
                      <td>{row.categoryName}</td>
                      <td className="numeric-cell">{row.skuCount}</td>
                      <td className="numeric-cell">{row.unitsOnHand}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.costValue, currency, 2)}</td>
                      <td className="numeric-cell">{formatMoneyLocalized(row.retailValue, currency, 2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card
        title={t('reports.inventoryValuation.slowMovingTitle')}
        description={t('reports.inventoryValuation.slowMovingDescription', { days: slowDays })}
        actions={
          <div className="reports-inline-controls">
            <Select
              id="slow-moving-days"
              label={t('reports.inventoryValuation.inactivityWindow')}
              value={String(slowDays)}
              onChange={(e) => setSlowDays(Number(e.target.value) || 60)}
              options={[
                { value: '30', label: t('reports.inventoryValuation.days30') },
                { value: '60', label: t('reports.inventoryValuation.days60') },
                { value: '90', label: t('reports.inventoryValuation.days90') },
              ]}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={v.slowMoving.length === 0}
              onClick={exportSlowMoving}
            >
              {t('common.actions.exportCsv')}
            </Button>
          </div>
        }
      >
        <div className="reports-table-scroll">
          <table className="reports-table">
            <thead>
              <tr>
                <th scope="col">{t('reports.inventoryValuation.columns.product')}</th>
                <th scope="col">{t('reports.inventoryValuation.columns.category')}</th>
                <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.onHand')}</th>
                <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.tiedUpCapital')}</th>
                <th scope="col">{t('reports.inventoryValuation.columns.lastShipped')}</th>
              </tr>
            </thead>
            <tbody>
              {v.slowMoving.length === 0 ? (
                <tr>
                  <td colSpan={5} className="reports-empty-cell">
                    {t('reports.inventoryValuation.noSlowMoving')}
                  </td>
                </tr>
              ) : (
                v.slowMoving.map((row) => (
                  <tr key={row.productId}>
                    <td>
                      <Link to={`/products/${row.productId}`}>{row.productName}</Link>
                      <div className="reports-subtext" dir="ltr">{row.sku}</div>
                    </td>
                    <td>{row.categoryName}</td>
                    <td className="numeric-cell">{row.onHand}</td>
                    <td className="numeric-cell">
                      <strong>{formatMoneyLocalized(row.costValue, currency, 2)}</strong>
                    </td>
                    <td>
                      {row.lastShippedAt ?? (
                        <Badge tone="warning">{t('reports.inventoryValuation.neverShipped')}</Badge>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {h && h.lowStockProducts.length > 0 && (
        <Card
          title={t('reports.inventoryValuation.reorderTitle')}
          description={t('reports.inventoryValuation.reorderDescription')}
          actions={
            <Link className="reports-inline-link" to="/purchasing/new">
              {t('reports.inventoryValuation.createPurchaseOrder')}
            </Link>
          }
        >
          <div className="reports-table-scroll">
            <table className="reports-table">
              <thead>
                <tr>
                  <th scope="col">{t('reports.inventoryValuation.columns.product')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.available')}</th>
                  <th scope="col" className="numeric-cell">{t('reports.inventoryValuation.columns.threshold')}</th>
                </tr>
              </thead>
              <tbody>
                {h.lowStockProducts.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link to={`/products/${item.id}`}>{item.name}</Link>
                      <div className="reports-subtext" dir="ltr">{item.sku}</div>
                    </td>
                    <td className="numeric-cell">
                      <Badge tone="warning">{item.available}</Badge>
                    </td>
                    <td className="numeric-cell">{item.threshold ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
