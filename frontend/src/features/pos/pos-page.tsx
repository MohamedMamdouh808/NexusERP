import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Minus, Plus, Printer, ScanLine, Trash2 } from 'lucide-react';
import {
  POS_PAYMENT_METHODS,
  POS_PERMISSIONS,
  type PosPaymentMethod,
  type PosSaleDto,
} from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  ToastStack,
  useToasts,
} from '../../components/ui';
import { QuickScanModal, useHardwareScanner } from '../../components/codes';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { computePricedLineClient, sumDocumentTotalsClient } from '../../lib/quantity';
import { hasPermission, useSession } from '../../services/auth-session';
import { getProductByCode, listProducts, type Product } from '../../services/products-client';
import { listContacts, type Contact } from '../../services/contacts-client';
import { listWarehouses, type InventoryWarehouse } from '../../services/inventory-client';
import { listTaxRates, type TaxRateDto } from '../../services/taxes-client';
import { resolveTierPrice } from '../../services/pricelists-client';
import { checkoutPosSale, listPosSales } from '../../services/pos-client';

interface CartItem {
  readonly product: Product;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discountPercent: string;
  readonly taxRateId: string | null;
  readonly taxRatePercent: string;
  readonly priceListName: string | null;
}

export function PosPage() {
  const { t } = useTranslation();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const currency = useOrganizationCurrency() ?? 'USD';
  const canSell = hasPermission(session, POS_PERMISSIONS.sell);

  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [customers, setCustomers] = useState<Contact[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [recentSales, setRecentSales] = useState<PosSaleDto[]>([]);

  const [search, setSearch] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('CASH');
  const [cashTendered, setCashTendered] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [scanOpen, setScanOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptSale, setReceiptSale] = useState<PosSaleDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultTax = useMemo(
    () => taxRates.find((r) => r.isDefault && r.isActive) ?? null,
    [taxRates],
  );

  const loadBootstrap = useCallback(async () => {
    const [pRes, wRes, cRes, tRes, sRes] = await Promise.all([
      listProducts({ status: 'active', page: 1, pageSize: 100 }),
      listWarehouses(),
      listContacts({ role: 'customer', status: 'active', page: 1, pageSize: 100 }),
      listTaxRates(true),
      listPosSales(),
    ]);
    if (pRes.ok) setProducts([...pRes.data.items]);
    if (wRes.ok) {
      const active = wRes.data.items.filter((w) => w.isActive);
      setWarehouses(active);
      setWarehouseId((prev) => prev || active[0]?.id || '');
    }
    if (cRes.ok) setCustomers([...cRes.data.items]);
    if (tRes.ok) setTaxRates([...tRes.data.items]);
    if (sRes.ok) setRecentSales([...sRes.data.items]);
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const addProductToCart = useCallback(
    async (product: Product) => {
      if (product.isArchived) {
        push('failure', t('products.codes.archivedScanBlocked', { name: product.name }));
        return;
      }

      const existing = cart.find((item) => item.product.id === product.id);
      const nextQty = existing ? String(Number(existing.quantity) + 1) : '1';

      let unitPrice = product.sellingPrice;
      let priceListName: string | null = null;
      const tierRes = await resolveTierPrice({
        productId: product.id,
        contactId: customerId || null,
        quantity: nextQty,
      });
      if (tierRes.ok && tierRes.data.source === 'PRICE_LIST') {
        unitPrice = tierRes.data.unitPrice;
        priceListName = tierRes.data.priceListName;
      }

      setCart((prev) => {
        const idx = prev.findIndex((item) => item.product.id === product.id);
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx
              ? { ...item, quantity: nextQty, unitPrice, priceListName }
              : item,
          );
        }
        return [
          ...prev,
          {
            product,
            quantity: '1',
            unitPrice,
            discountPercent: '0',
            taxRateId: defaultTax?.id ?? null,
            taxRatePercent: defaultTax?.rate ?? '0',
            priceListName,
          },
        ];
      });
      setErrorMsg(null);
    },
    [cart, customerId, defaultTax, push, t],
  );

  // USB / Bluetooth HID barcode scanner burst handler
  useHardwareScanner({
    enabled: !scanOpen && !receiptSale,
    onScan: (code) => {
      void getProductByCode(code).then((res) => {
        if (res.ok) {
          void addProductToCart(res.data);
        } else {
          push('failure', `Barcode not found: ${code}`);
        }
      });
    },
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products.slice(0, 24);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)),
      )
      .slice(0, 24);
  }, [products, search]);

  const pricedLines = useMemo(
    () =>
      cart.map((item) =>
        computePricedLineClient(item.quantity, item.unitPrice, item.discountPercent, item.taxRatePercent),
      ),
    [cart],
  );

  const totals = useMemo(() => sumDocumentTotalsClient(pricedLines), [pricedLines]);

  const changeDueDisplay = useMemo(() => {
    const totalNum = Number(totals.total);
    const tenderedNum = Number(cashTendered || '0');
    if (paymentMethod !== 'CASH' || tenderedNum <= totalNum) return '0.00';
    return (tenderedNum - totalNum).toFixed(2);
  }, [cashTendered, paymentMethod, totals.total]);

  async function updateLineQty(productId: string, delta: number) {
    const item = cart.find((c) => c.product.id === productId);
    if (!item) return;
    const next = Math.max(0, Number(item.quantity) + delta);
    if (next <= 0) {
      setCart((prev) => prev.filter((c) => c.product.id !== productId));
      return;
    }
    const nextQty = String(next);
    let unitPrice = item.unitPrice;
    let priceListName = item.priceListName;
    const tierRes = await resolveTierPrice({
      productId,
      contactId: customerId || null,
      quantity: nextQty,
    });
    if (tierRes.ok) {
      unitPrice = tierRes.data.unitPrice;
      priceListName = tierRes.data.source === 'PRICE_LIST' ? tierRes.data.priceListName : null;
    }
    setCart((prev) =>
      prev.map((c) =>
        c.product.id === productId ? { ...c, quantity: nextQty, unitPrice, priceListName } : c,
      ),
    );
  }

  async function handleCheckout() {
    if (!warehouseId || cart.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);
    const res = await checkoutPosSale({
      warehouseId,
      customerId: customerId || null,
      paymentMethod,
      cashTendered: paymentMethod === 'CASH' && cashTendered.trim() ? cashTendered.trim() : totals.total,
      notes: '',
      lines: cart.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxRateId: item.taxRateId,
      })),
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.failure.message);
      return;
    }

    push('success', t('sales.pos.saleSaved', { number: res.data.number }));
    setReceiptSale(res.data);
    setRecentSales((prev) => [res.data, ...prev].slice(0, 50));
    setCart([]);
    setCashTendered('');
  }

  return (
    <section className="wave3-page" aria-label={t('sales.pos.title')}>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <div className="no-print">
        <PageHeader
          title={t('sales.pos.title')}
          description={t('sales.pos.description')}
          secondaryActions={[
            <Button key="scan" variant="secondary" onClick={() => setScanOpen(true)}>
              <ScanLine size={16} aria-hidden="true" />
              <span>{t('sales.pos.scanBarcode')}</span>
            </Button>,
          ]}
        />
      </div>

      {receiptSale && (
        <Card className="pos-receipt-card">
          <div className="pos-receipt-header">
            <div>
              <h2>{t('sales.pos.receiptTitle')} · {receiptSale.number}</h2>
              <p className="pos-muted">
                {receiptSale.warehouseName} · {receiptSale.customerName ?? t('sales.pos.walkIn')} ·{' '}
                {new Date(receiptSale.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="pos-receipt-actions no-print">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer size={16} aria-hidden="true" />
                <span>{t('sales.pos.printReceipt')}</span>
              </Button>
              <Button variant="primary" onClick={() => setReceiptSale(null)}>
                {t('common.actions.close')}
              </Button>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('products.list.columns.name')}</th>
                  <th className="numeric-cell">{t('sales.lines.quantity')}</th>
                  <th className="numeric-cell">{t('sales.lines.unitPrice')}</th>
                  <th className="numeric-cell">{t('sales.pos.total')}</th>
                </tr>
              </thead>
              <tbody>
                {receiptSale.lines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.productName} ({line.productSku})</td>
                    <td className="numeric-cell">{line.quantity}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(line.unitPrice, currency)}</td>
                    <td className="numeric-cell">{formatMoneyLocalized(line.lineTotal, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pos-totals-summary">
            <div><span>{t('sales.pos.subtotal')}</span><strong className="numeric-cell">{formatMoneyLocalized(receiptSale.subtotal, currency)}</strong></div>
            {Number(receiptSale.taxAmount) > 0 && (
              <div><span>{t('sales.pos.tax')}</span><strong className="numeric-cell">{formatMoneyLocalized(receiptSale.taxAmount, currency)}</strong></div>
            )}
            <div className="pos-totals-summary__grand"><span>{t('sales.pos.total')}</span><strong className="numeric-cell">{formatMoneyLocalized(receiptSale.total, currency)}</strong></div>
            <div><span>{t('sales.pos.cashTendered')}</span><span className="numeric-cell">{formatMoneyLocalized(receiptSale.cashTendered, currency)}</span></div>
            <div><span>{t('sales.pos.changeDue')}</span><span className="numeric-cell">{formatMoneyLocalized(receiptSale.changeDue, currency)}</span></div>
          </div>
        </Card>
      )}

      <div className="pos-grid no-print">
        <div className="pos-catalog">
          <Card>
            <Input
              id="pos-search"
              label={t('products.list.filters.search')}
              placeholder={t('sales.pos.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div className="pos-product-grid">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="pos-product-tile"
                  onClick={() => void addProductToCart(p)}
                  disabled={!canSell}
                >
                  <span className="pos-product-tile__sku">{p.sku}</span>
                  <strong className="pos-product-tile__name">{p.name}</strong>
                  <span className="pos-product-tile__price numeric-cell">
                    {formatMoneyLocalized(p.sellingPrice, currency)}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        </div>

        <div className="pos-cart-col">
          <Card>
            <div className="pos-cart-header">
              <h2>{t('sales.pos.cartTitle')} ({cart.length})</h2>
              {cart.length > 0 && (
                <Button variant="default" onClick={() => setCart([])}>
                  {t('sales.pos.clearCart')}
                </Button>
              )}
            </div>

            <div className="pos-controls">
              <Select
                id="pos-warehouse"
                label={t('sales.pos.warehouse')}
                value={warehouseId}
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
                onChange={(e) => setWarehouseId(e.target.value)}
              />
              <Select
                id="pos-customer"
                label={t('sales.pos.customer')}
                value={customerId}
                placeholder={t('sales.pos.walkIn')}
                options={customers.map((c) => ({ value: c.id, label: c.name }))}
                onChange={(e) => setCustomerId(e.target.value)}
              />
            </div>

            {cart.length === 0 ? (
              <EmptyState title={t('sales.pos.cartEmpty')} description={t('products.codes.handheldScannerReady')} />
            ) : (
              <div className="pos-cart-list">
                {cart.map((item, idx) => (
                  <div key={item.product.id} className="pos-cart-row">
                    <div className="pos-cart-row__info">
                      <strong>{item.product.name}</strong>
                      <div className="pos-cart-row__meta">
                        <span className="numeric-cell">{formatMoneyLocalized(item.unitPrice, currency)}</span>
                        {item.priceListName && (
                          <Badge tone="info">{t('sales.pos.tierApplied')}: {item.priceListName}</Badge>
                        )}
                      </div>
                    </div>
                    <div className="pos-qty-stepper">
                      <button
                        type="button"
                        className="pos-icon-btn"
                        aria-label="Decrease quantity"
                        onClick={() => void updateLineQty(item.product.id, -1)}
                      >
                        <Minus size={14} />
                      </button>
                      <span className="numeric-cell">{item.quantity}</span>
                      <button
                        type="button"
                        className="pos-icon-btn"
                        aria-label="Increase quantity"
                        onClick={() => void updateLineQty(item.product.id, 1)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                    <div className="pos-cart-row__total numeric-cell">
                      {formatMoneyLocalized(pricedLines[idx]?.lineTotal ?? '0.00', currency)}
                    </div>
                    <button
                      type="button"
                      className="pos-icon-btn"
                      aria-label="Remove item"
                      onClick={() => setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="pos-totals-summary">
              <div><span>{t('sales.pos.subtotal')}</span><strong className="numeric-cell">{formatMoneyLocalized(totals.subtotal, currency)}</strong></div>
              <div><span>{t('sales.pos.tax')}</span><strong className="numeric-cell">{formatMoneyLocalized(totals.taxAmount, currency)}</strong></div>
              <div className="pos-totals-summary__grand"><span>{t('sales.pos.total')}</span><strong className="numeric-cell">{formatMoneyLocalized(totals.total, currency)}</strong></div>
            </div>

            <div className="pos-controls">
              <Select
                id="pos-payment-method"
                label={t('sales.pos.paymentMethod')}
                value={paymentMethod}
                options={POS_PAYMENT_METHODS.map((m) => ({
                  value: m,
                  label: t(`sales.pos.methods.${m}`),
                }))}
                onChange={(e) => setPaymentMethod(e.target.value as PosPaymentMethod)}
              />
              {paymentMethod === 'CASH' && (
                <Input
                  id="pos-cash-tendered"
                  label={t('sales.pos.cashTendered')}
                  placeholder={totals.total}
                  value={cashTendered}
                  onChange={(e) => setCashTendered(e.target.value)}
                />
              )}
            </div>

            {paymentMethod === 'CASH' && Number(changeDueDisplay) > 0 && (
              <div className="pos-change-banner">
                <span>{t('sales.pos.changeDue')}</span>
                <strong className="numeric-cell">{formatMoneyLocalized(changeDueDisplay, currency)}</strong>
              </div>
            )}

            {errorMsg && <p className="pos-error" role="alert">{errorMsg}</p>}

            <Button
              variant="primary"
              disabled={!canSell || cart.length === 0 || !warehouseId || submitting}
              onClick={() => void handleCheckout()}
            >
              {submitting ? t('sales.pos.completing') : `${t('sales.pos.completeSale')} · ${formatMoneyLocalized(totals.total, currency)}`}
            </Button>
          </Card>
        </div>
      </div>

      {recentSales.length > 0 && (
        <Card className="no-print">
          <h2>{t('sales.pos.recentSales')}</h2>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('sales.returns.columns.number')}</th>
                  <th>{t('sales.pos.customer')}</th>
                  <th>{t('sales.pos.paymentMethod')}</th>
                  <th className="numeric-cell">{t('sales.pos.total')}</th>
                  <th>{t('sales.returns.columns.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {recentSales.slice(0, 10).map((sale) => (
                  <tr key={sale.id}>
                    <td><strong>{sale.number}</strong></td>
                    <td>{sale.customerName ?? t('sales.pos.walkIn')}</td>
                    <td><Badge tone="info">{t(`sales.pos.methods.${sale.paymentMethod}`)}</Badge></td>
                    <td className="numeric-cell">{formatMoneyLocalized(sale.total, currency)}</td>
                    <td>
                      <Button variant="default" onClick={() => setReceiptSale(sale)}>
                        {t('sales.pos.printReceipt')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <QuickScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        mode="product"
        title={t('products.codes.scanToAdd')}
        onProductResolved={(product) => {
          void addProductToCart(product);
          setScanOpen(false);
        }}
      />
    </section>
  );
}
