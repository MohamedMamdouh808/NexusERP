import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { MANUFACTURING_PERMISSIONS, type BomDto, type WorkOrderDto } from '@nexuserp/shared';

import {
  Badge,
  Button,
  Dialog,
  Input,
  Select,
  ToastStack,
  useToasts,
} from '../../components/ui';
import { hasPermission, useSession } from '../../services/auth-session';
import { listProducts, type Product } from '../../services/products-client';
import { listWarehouses, type InventoryWarehouse } from '../../services/inventory-client';
import {
  completeWorkOrder,
  createBom,
  createWorkOrder,
  listBoms,
  listWorkOrders,
} from '../../services/wave4-client';

export function ManufacturingTab() {
  const { t } = useTranslation();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const canWrite = hasPermission(session, MANUFACTURING_PERMISSIONS.write);

  const [boms, setBoms] = useState<BomDto[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderDto[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);

  const [bomOpen, setBomOpen] = useState(false);
  const [woOpen, setWoOpen] = useState(false);

  const [bomName, setBomName] = useState('');
  const [finishedId, setFinishedId] = useState('');
  const [compId, setCompId] = useState('');
  const [compQty, setCompQty] = useState('1');

  const [woBomId, setWoBomId] = useState('');
  const [woWhId, setWoWhId] = useState('');
  const [woQty, setWoQty] = useState('1');

  const loadAll = useCallback(async () => {
    const [bRes, wRes, pRes, whRes] = await Promise.all([
      listBoms(),
      listWorkOrders(),
      listProducts({ status: 'active', page: 1, pageSize: 100 }),
      listWarehouses(),
    ]);
    if (bRes.ok) {
      setBoms([...bRes.data.items]);
      setWoBomId((prev) => prev || bRes.data.items[0]?.id || '');
    }
    if (wRes.ok) setWorkOrders([...wRes.data.items]);
    if (pRes.ok) {
      setProducts([...pRes.data.items]);
      setFinishedId((prev) => prev || pRes.data.items[0]?.id || '');
      setCompId((prev) => prev || pRes.data.items[0]?.id || '');
    }
    if (whRes.ok) {
      const active = whRes.data.items.filter((w) => w.isActive);
      setWarehouses(active);
      setWoWhId((prev) => prev || active[0]?.id || '');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateBom(e: React.FormEvent) {
    e.preventDefault();
    if (!bomName.trim() || !finishedId || !compId) return;
    const res = await createBom({
      name: bomName.trim(),
      finishedProductId: finishedId,
      yieldQuantity: '1',
      notes: '',
      components: [{ componentProductId: compId, quantity: compQty.trim() || '1' }],
    });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setBomOpen(false);
    setBomName('');
    push('success', t('inventory.mfg.bomSaved'));
    await loadAll();
  }

  async function handleCreateWo(e: React.FormEvent) {
    e.preventDefault();
    if (!woBomId || !woWhId) return;
    const res = await createWorkOrder({
      bomId: woBomId,
      warehouseId: woWhId,
      targetQuantity: woQty.trim() || '1',
      notes: '',
    });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setWoOpen(false);
    push('success', t('inventory.mfg.woSaved', { number: res.data.number }));
    await loadAll();
  }

  async function handleComplete(wo: WorkOrderDto) {
    const res = await completeWorkOrder(wo.id, wo.version);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    push('success', t('inventory.mfg.woCompleted', { number: res.data.number }));
    await loadAll();
  }

  return (
    <div className="wave1-tab">
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      {canWrite && (
        <div className="wave4-toolbar">
          <Button variant="secondary" onClick={() => setBomOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            <span>{t('inventory.mfg.newBom')}</span>
          </Button>
          <Button variant="primary" disabled={boms.length === 0} onClick={() => setWoOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            <span>{t('inventory.mfg.newWo')}</span>
          </Button>
        </div>
      )}

      <h3>{t('inventory.mfg.bomsTitle')}</h3>
      {boms.length === 0 ? (
        <p className="pos-muted">{t('inventory.mfg.noBoms')}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('inventory.mfg.bomName')}</th>
                <th>{t('inventory.mfg.finishedProduct')}</th>
                <th>{t('inventory.mfg.components')}</th>
              </tr>
            </thead>
            <tbody>
              {boms.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.name}</strong></td>
                  <td>{b.finishedName} ({b.finishedSku})</td>
                  <td>{b.components.map((c) => `${c.componentSku} × ${c.quantity}`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>{t('inventory.mfg.workOrdersTitle')}</h3>
      {workOrders.length === 0 ? (
        <p className="pos-muted">{t('inventory.mfg.noWorkOrders')}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('inventory.transfers.columns.number')}</th>
                <th>{t('inventory.mfg.bomName')}</th>
                <th className="numeric-cell">{t('inventory.lots.qty')}</th>
                <th>{t('inventory.transfers.columns.status')}</th>
                {canWrite && <th>{t('inventory.transfers.columns.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {workOrders.map((wo) => (
                <tr key={wo.id}>
                  <td><strong>{wo.number}</strong></td>
                  <td>{wo.bomName} → {wo.finishedSku}</td>
                  <td className="numeric-cell">{wo.targetQuantity}</td>
                  <td>
                    <Badge tone={wo.status === 'COMPLETED' ? 'success' : wo.status === 'CANCELLED' ? 'destructive' : 'info'}>
                      {wo.status}
                    </Badge>
                  </td>
                  {canWrite && (
                    <td>
                      {wo.status === 'DRAFT' && (
                        <Button variant="primary" onClick={() => void handleComplete(wo)}>
                          {t('inventory.mfg.complete')}
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={bomOpen}
        title={t('inventory.mfg.newBom')}
        onClose={() => setBomOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setBomOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button variant="primary" disabled={!bomName.trim()} onClick={(e) => void handleCreateBom(e)}>{t('common.actions.save')}</Button>
          </>
        }
      >
        <form className="wave3-form" onSubmit={(e) => void handleCreateBom(e)}>
          <Input id="bom-name" label={t('inventory.mfg.bomName')} required value={bomName} onChange={(e) => setBomName(e.target.value)} />
          <Select id="bom-fin" label={t('inventory.mfg.finishedProduct')} value={finishedId} options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))} onChange={(e) => setFinishedId(e.target.value)} />
          <Select id="bom-comp" label={t('inventory.mfg.components')} value={compId} options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))} onChange={(e) => setCompId(e.target.value)} />
          <Input id="bom-cqty" label={t('inventory.lots.qty')} value={compQty} onChange={(e) => setCompQty(e.target.value)} />
        </form>
      </Dialog>

      <Dialog
        open={woOpen}
        title={t('inventory.mfg.newWo')}
        onClose={() => setWoOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setWoOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button variant="primary" disabled={!woBomId} onClick={(e) => void handleCreateWo(e)}>{t('common.actions.save')}</Button>
          </>
        }
      >
        <form className="wave3-form" onSubmit={(e) => void handleCreateWo(e)}>
          <Select id="wo-bom" label={t('inventory.mfg.bomName')} value={woBomId} options={boms.map((b) => ({ value: b.id, label: b.name }))} onChange={(e) => setWoBomId(e.target.value)} />
          <Select id="wo-wh" label={t('inventory.lots.warehouse')} value={woWhId} options={warehouses.map((w) => ({ value: w.id, label: w.name }))} onChange={(e) => setWoWhId(e.target.value)} />
          <Input id="wo-qty" label={t('inventory.lots.qty')} value={woQty} onChange={(e) => setWoQty(e.target.value)} />
        </form>
      </Dialog>
    </div>
  );
}
