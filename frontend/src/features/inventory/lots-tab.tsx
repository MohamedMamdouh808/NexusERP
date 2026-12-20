import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { LOTS_PERMISSIONS, type InventoryLotDto } from '@nexuserp/shared';

import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Input,
  Select,
  ToastStack,
  useToasts,
} from '../../components/ui';
import { hasPermission, useSession } from '../../services/auth-session';
import { listProducts, type Product } from '../../services/products-client';
import { listWarehouses, type InventoryWarehouse } from '../../services/inventory-client';
import { consumeLot, createLot, listLots, toggleLotRecall } from '../../services/wave4-client';

export function LotsTab() {
  const { t } = useTranslation();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const canWrite = hasPermission(session, LOTS_PERMISSIONS.write);

  const [lots, setLots] = useState<InventoryLotDto[]>([]);
  const [filter, setFilter] = useState<'all' | 'expiring' | 'recalled'>('all');
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [createOpen, setCreateOpen] = useState(false);

  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [isSerial, setIsSerial] = useState(false);
  const [expiryDate, setExpiryDate] = useState('');

  const loadLots = useCallback(async (f: 'all' | 'expiring' | 'recalled') => {
    const res = await listLots(f);
    if (res.ok) setLots([...res.data.items]);
  }, []);

  useEffect(() => {
    void loadLots(filter);
  }, [filter, loadLots]);

  useEffect(() => {
    void Promise.all([
      listWarehouses(),
      listProducts({ status: 'active', page: 1, pageSize: 100 }),
    ]).then(([wRes, pRes]) => {
      if (wRes.ok) {
        const active = wRes.data.items.filter((w) => w.isActive);
        setWarehouses(active);
        setWarehouseId(active[0]?.id ?? '');
      }
      if (pRes.ok) {
        setProducts([...pRes.data.items]);
        setProductId(pRes.data.items[0]?.id ?? '');
      }
    });
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!warehouseId || !productId || !lotNumber.trim()) return;
    const res = await createLot({
      warehouseId,
      productId,
      lotNumber: lotNumber.trim(),
      quantity: isSerial ? '1' : quantity.trim() || '1',
      isSerial,
      expiryDate: expiryDate.trim() || null,
      manufactureDate: null,
      notes: '',
    });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setCreateOpen(false);
    setLotNumber('');
    setQuantity('1');
    setExpiryDate('');
    setIsSerial(false);
    push('success', t('inventory.lots.saved'));
    await loadLots(filter);
  }

  async function handleRecall(lot: InventoryLotDto) {
    const res = await toggleLotRecall(lot.id, { recalled: lot.status !== 'RECALLED', version: lot.version });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    await loadLots(filter);
  }

  async function handleConsumeOne(lot: InventoryLotDto) {
    const res = await consumeLot(lot.id, { quantity: '1', version: lot.version });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    await loadLots(filter);
  }

  return (
    <div className="wave1-tab">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <div className="wave4-toolbar">
        <div className="invoice-status-chips">
          {(['all', 'expiring', 'recalled'] as const).map((key) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'invoice-chip invoice-chip--active' : 'invoice-chip'}
              onClick={() => setFilter(key)}
            >
              {t(`inventory.lots.filters.${key}`)}
            </button>
          ))}
        </div>
        {canWrite && (
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            <span>{t('inventory.lots.newLot')}</span>
          </Button>
        )}
      </div>

      {lots.length === 0 ? (
        <EmptyState
          title={t('inventory.lots.empty')}
          description={t('inventory.lots.description')}
          actionLabel={canWrite ? t('inventory.lots.newLot') : undefined}
          onAction={canWrite ? () => setCreateOpen(true) : undefined}
        />
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('inventory.lots.lotNumber')}</th>
                <th>{t('inventory.lots.product')}</th>
                <th>{t('inventory.lots.warehouse')}</th>
                <th className="numeric-cell">{t('inventory.lots.qty')}</th>
                <th>{t('inventory.lots.expiry')}</th>
                <th>{t('inventory.transfers.columns.status')}</th>
                {canWrite && <th>{t('inventory.transfers.columns.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {lots.map((lot) => (
                <tr key={lot.id}>
                  <td><strong>{lot.lotNumber}</strong> {lot.isSerial && <Badge tone="info">SN</Badge>}</td>
                  <td>{lot.productName} ({lot.productSku})</td>
                  <td>{lot.warehouseName}</td>
                  <td className="numeric-cell">{lot.quantity}</td>
                  <td>{lot.expiryDate ?? '—'}</td>
                  <td>
                    <Badge
                      tone={
                        lot.status === 'RECALLED' || lot.status === 'EXPIRED'
                          ? 'destructive'
                          : lot.status === 'DEPLETED'
                            ? 'warning'
                            : 'success'
                      }
                    >
                      {t(`inventory.lots.status.${lot.status}`)}
                    </Badge>
                  </td>
                  {canWrite && (
                    <td>
                      <div className="wave1-row-actions">
                        {lot.status === 'AVAILABLE' && Number(lot.quantity) >= 1 && (
                          <Button variant="default" onClick={() => void handleConsumeOne(lot)}>
                            -1
                          </Button>
                        )}
                        <Button variant="secondary" onClick={() => void handleRecall(lot)}>
                          {lot.status === 'RECALLED' ? t('inventory.lots.restore') : t('inventory.lots.recall')}
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={createOpen}
        title={t('inventory.lots.newLot')}
        onClose={() => setCreateOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button variant="primary" disabled={!lotNumber.trim()} onClick={(e) => void handleCreate(e)}>
              {t('common.actions.save')}
            </Button>
          </>
        }
      >
        <form className="wave3-form" onSubmit={(e) => void handleCreate(e)}>
          <Select id="lot-wh" label={t('inventory.lots.warehouse')} value={warehouseId} options={warehouses.map((w) => ({ value: w.id, label: w.name }))} onChange={(e) => setWarehouseId(e.target.value)} />
          <Select id="lot-prod" label={t('inventory.lots.product')} value={productId} options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))} onChange={(e) => setProductId(e.target.value)} />
          <Input id="lot-num" label={t('inventory.lots.lotNumber')} required value={lotNumber} onChange={(e) => setLotNumber(e.target.value)} />
          <label className="wave3-checkbox">
            <input type="checkbox" checked={isSerial} onChange={(e) => setIsSerial(e.target.checked)} />
            <span>{t('inventory.lots.isSerial')}</span>
          </label>
          {!isSerial && (
            <Input id="lot-qty" label={t('inventory.lots.qty')} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          )}
          <Input id="lot-exp" type="date" label={t('inventory.lots.expiry')} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </form>
      </Dialog>
    </div>
  );
}
