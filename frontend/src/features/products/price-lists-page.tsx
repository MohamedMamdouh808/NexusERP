import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { PRICELIST_PERMISSIONS, type PriceListDto } from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Input,
  Select,
  ToastStack,
  useToasts,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { hasPermission, useSession } from '../../services/auth-session';
import { listProducts, type Product } from '../../services/products-client';
import {
  assignContactPriceList,
  createPriceList,
  listCustomersForPriceLists,
  listPriceLists,
  removePriceListItem,
  upsertPriceListItem,
  type CustomerPriceListRow,
} from '../../services/pricelists-client';

export function PriceListsPage() {
  const { t } = useTranslation();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const currency = useOrganizationCurrency() ?? 'USD';
  const canManage = hasPermission(session, PRICELIST_PERMISSIONS.manage);

  const [lists, setLists] = useState<PriceListDto[]>([]);
  const [customers, setCustomers] = useState<CustomerPriceListRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isDefault, setIsDefault] = useState(false);

  const [selectedListId, setSelectedListId] = useState<string>('');
  const [itemProductId, setItemProductId] = useState('');
  const [itemMinQty, setItemMinQty] = useState('1');
  const [itemPrice, setItemPrice] = useState('0.00');

  const loadAll = useCallback(async () => {
    const [lRes, cRes, pRes] = await Promise.all([
      listPriceLists(),
      listCustomersForPriceLists(),
      listProducts({ status: 'active', page: 1, pageSize: 100 }),
    ]);
    if (lRes.ok) {
      setLists([...lRes.data.items]);
      setSelectedListId((prev) => prev || lRes.data.items[0]?.id || '');
    }
    if (cRes.ok) setCustomers([...cRes.data.items]);
    if (pRes.ok) {
      setProducts([...pRes.data.items]);
      setItemProductId((prev) => prev || pRes.data.items[0]?.id || '');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateList(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await createPriceList({
      name: name.trim(),
      description: description.trim(),
      isDefault,
      items: [],
    });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setLists((prev) => [res.data, ...prev]);
    setSelectedListId(res.data.id);
    setCreateOpen(false);
    setName('');
    setDescription('');
    setIsDefault(false);
    push('success', t('products.priceLists.savedToast'));
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedListId || !itemProductId) return;
    const res = await upsertPriceListItem(selectedListId, {
      productId: itemProductId,
      minQuantity: itemMinQty.trim() || '1',
      unitPrice: itemPrice.trim() || '0.00',
    });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    await loadAll();
    push('success', t('products.priceLists.savedToast'));
  }

  async function handleRemoveItem(listId: string, itemId: string) {
    const res = await removePriceListItem(listId, itemId);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    await loadAll();
  }

  async function handleAssign(contactId: string, priceListId: string) {
    const res = await assignContactPriceList(contactId, priceListId || null);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    await loadAll();
    push('success', t('products.priceLists.savedToast'));
  }

  const activeList = lists.find((l) => l.id === selectedListId) ?? null;

  return (
    <section className="wave3-page" aria-label={t('products.priceLists.title')}>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title={t('products.priceLists.title')}
        description={t('products.priceLists.description')}
        primaryAction={
          canManage ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>{t('products.priceLists.newList')}</span>
            </Button>
          ) : undefined
        }
      />

      {lists.length === 0 ? (
        <Card>
          <EmptyState
            title={t('products.priceLists.empty')}
            description={t('products.priceLists.description')}
            actionLabel={canManage ? t('products.priceLists.newList') : undefined}
            onAction={canManage ? () => setCreateOpen(true) : undefined}
          />
        </Card>
      ) : (
        <div className="pricelists-grid">
          <Card>
            <div className="pricelist-tabs">
              {lists.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={l.id === selectedListId ? 'invoice-chip invoice-chip--active' : 'invoice-chip'}
                  onClick={() => setSelectedListId(l.id)}
                >
                  {l.name}
                  {l.isDefault && <Badge tone="success">{t('products.priceLists.defaultList')}</Badge>}
                </button>
              ))}
            </div>

            {activeList && (
              <>
                {canManage && (
                  <form className="pricelist-add-row" onSubmit={(e) => void handleAddItem(e)}>
                    <Select
                      id="pl-product"
                      label={t('products.priceLists.product')}
                      value={itemProductId}
                      options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))}
                      onChange={(e) => setItemProductId(e.target.value)}
                    />
                    <Input
                      id="pl-min-qty"
                      label={t('products.priceLists.minQuantity')}
                      value={itemMinQty}
                      onChange={(e) => setItemMinQty(e.target.value)}
                    />
                    <Input
                      id="pl-unit-price"
                      label={t('products.priceLists.unitPrice')}
                      value={itemPrice}
                      onChange={(e) => setItemPrice(e.target.value)}
                    />
                    <Button variant="primary" type="submit">
                      {t('products.priceLists.addItem')}
                    </Button>
                  </form>
                )}

                {activeList.items.length === 0 ? (
                  <p className="pos-muted">{t('products.priceLists.emptyItems')}</p>
                ) : (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t('products.priceLists.product')}</th>
                          <th className="numeric-cell">{t('products.priceLists.minQuantity')}</th>
                          <th className="numeric-cell">{t('products.priceLists.unitPrice')}</th>
                          {canManage && <th>{t('common.actions.delete')}</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {activeList.items.map((item) => (
                          <tr key={item.id}>
                            <td>{item.productName} ({item.productSku})</td>
                            <td className="numeric-cell">{item.minQuantity}+</td>
                            <td className="numeric-cell">{formatMoneyLocalized(item.unitPrice, currency)}</td>
                            {canManage && (
                              <td>
                                <Button
                                  variant="default"
                                  onClick={() => void handleRemoveItem(activeList.id, item.id)}
                                >
                                  <Trash2 size={14} aria-hidden="true" />
                                </Button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </Card>

          <Card>
            <h2>{t('products.priceLists.assignmentsTitle')}</h2>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('contacts.list.columns.name')}</th>
                    <th>{t('products.priceLists.title')}</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((c) => (
                    <tr key={c.id}>
                      <td>{c.name} ({c.code})</td>
                      <td>
                        <select
                          className="crm-stage-select"
                          disabled={!canManage}
                          value={c.priceListId ?? ''}
                          onChange={(e) => void handleAssign(c.id, e.target.value)}
                        >
                          <option value="">{t('products.priceLists.basePrice')}</option>
                          {lists.map((l) => (
                            <option key={l.id} value={l.id}>{l.name}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <Dialog
        open={createOpen}
        title={t('products.priceLists.newList')}
        onClose={() => setCreateOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button variant="primary" disabled={!name.trim()} onClick={(e) => void handleCreateList(e)}>
              {t('products.priceLists.create')}
            </Button>
          </>
        }
      >
        <form className="wave3-form" onSubmit={(e) => void handleCreateList(e)}>
          <Input id="pl-name" label={t('products.priceLists.name')} required value={name} onChange={(e) => setName(e.target.value)} />
          <Input id="pl-desc" label={t('products.priceLists.descriptionLabel')} value={description} onChange={(e) => setDescription(e.target.value)} />
          <label className="wave3-checkbox">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            <span>{t('products.priceLists.defaultList')}</span>
          </label>
        </form>
      </Dialog>
    </section>
  );
}
