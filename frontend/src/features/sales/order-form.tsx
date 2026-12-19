import { useTranslation } from 'react-i18next';

import { useQueries } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Button, Input, LineItemsEditor, Select, Textarea, ToastStack, useToasts } from '../../components/ui';
import { QuickScanModal, useHardwareScanner } from '../../components/codes';
import { getProductByCode, type Product } from '../../services/products-client';
import { parseScannedCode, TAX_PERMISSIONS } from '@nexuserp/shared';
import type { LineField, LineEditorLine } from '../../components/ui';
import {
  addQuantities,
  compareQuantities,
  computePricedLineClient,
  sumDocumentTotalsClient,
} from '../../lib/quantity';
import { compactQuantity } from '../../lib/quantity';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { hasPermission, useSession } from '../../services/auth-session';
import { useTaxRates } from '../taxes/use-taxes';
import { useCreateSalesOrder, useUpdateSalesOrder } from './use-sales';
import { useContacts } from '../contacts/use-contacts';
import { useProducts } from '../products/use-products';
import { useStockBalances, useWarehouses } from '../inventory/use-inventory';
import * as inventoryClient from '../../services/inventory-client';
import type { CreateSalesOrderInput, SalesOrder } from '../../services/catalog-service';

/**
 * The create-and-edit sales order form, shared by /sales/new and
 * /sales/:id/edit. Plain local state with inline validation on blur and
 * on submit — the same pattern as the purchase order form, so every form in
 * the product behaves the same way. (The plan item named React Hook Form with
 * Zod; plain state was chosen deliberately, see the report.)
 *
 * A line total is quantity (3 decimals) times unit price (4 decimals) rounded
 * half-up to 2 decimals; it is always derived here, never typed. The shared
 * LineItemsEditor renders the grid, and the sales form adds one read-only
 * note column per line: the live availability in the shipping warehouse. The
 * note is advisory only — a draft saves even when the quantity exceeds it,
 * because the check that blocks happens at confirmation time.
 */
export interface OrderFormProps {
  /** Set when editing a draft; undefined when creating a new order. */
  readonly order?: SalesOrder;
  /** Label of the primary button: "Save draft" for both create and edit. */
  readonly submitLabel: string;
}

const QUANTITY_PATTERN = /^\d+(\.\d{1,3})?$/;
const PRICE_PATTERN = /^\d+(\.\d{1,4})?$/;
const PERCENT_PATTERN = /^\d+(\.\d{1,2})?$/;

interface LineForm {
  readonly productId: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discountPercent: string;
  readonly taxRateId: string;
}

interface FormState {
  readonly customerId: string;
  readonly warehouseId: string;
  readonly orderDate: string;
  readonly notes: string;
  readonly lines: readonly LineForm[];
}

/** The internal line state, in the neutral shape the shared editor consumes. */
function asLineEditorLine(line: LineForm): LineEditorLine {
  return {
    productId: line.productId,
    quantity: line.quantity,
    price: line.unitPrice,
    discountPercent: line.discountPercent,
    taxRateId: line.taxRateId || null,
  };
}

export function OrderForm({ order, submitLabel }: OrderFormProps) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const isEdit = order !== undefined;

  const [form, setForm] = useState<FormState>(() =>
    order === undefined
      ? { customerId: '', warehouseId: '', orderDate: '', notes: '', lines: [] }
      : {
          customerId: order.customerId,
          warehouseId: order.warehouseId,
          orderDate: order.orderDate,
          notes: order.notes,
          lines: order.lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent ?? '0',
            taxRateId: line.taxRateId ?? '',
          })),
        },
  );
  const session = useSession();
  const canReadTaxes = hasPermission(session, TAX_PERMISSIONS.read);
  const { data: taxRatesData } = useTaxRates(true, canReadTaxes);
  const taxRates = useMemo(() => taxRatesData ?? [], [taxRatesData]);
  const taxRateById = useMemo(
    () => new Map(taxRates.map((rate) => [rate.id, rate.rate])),
    [taxRates],
  );
  const taxRateOptions = useMemo(
    () => taxRates.map((rate) => ({ value: rate.id, label: `${rate.code} (${rate.rate}%)` })),
    [taxRates],
  );
  const defaultTaxRateId = useMemo(
    () => taxRates.find((rate) => rate.isDefault)?.id ?? '',
    [taxRates],
  );
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [scannedExtra, setScannedExtra] = useState<readonly Product[]>([]);
  const { toasts, push: pushToast, dismiss: dismissToast } = useToasts();

  function addScannedProduct(product: Product) {
    if (product.isArchived) {
      pushToast('failure', t('products.codes.archivedScanBlocked', { name: product.name }));
      return;
    }
    setScannedExtra((prev) => (prev.some((p) => p.id === product.id) ? prev : [...prev, product]));
    setForm((prev) => {
      const idx = prev.lines.findIndex((line) => line.productId === product.id);
      if (idx >= 0) {
        const current = prev.lines[idx]!;
        const nextQty = addQuantities(current.quantity || '0', '1');
        return {
          ...prev,
          lines: prev.lines.map((line, i) => (i === idx ? { ...line, quantity: nextQty } : line)),
        };
      }
      return {
        ...prev,
        lines: [
          ...prev.lines,
          {
            productId: product.id,
            quantity: '1',
            unitPrice: product.sellingPrice,
            discountPercent: '0',
            taxRateId: defaultTaxRateId,
          },
        ],
      };
    });
    pushToast('success', t('products.codes.scannedAddedToast', { name: product.name }));
  }

  useHardwareScanner({
    enabled: !scanOpen,
    onScan: (raw) => {
      const parsed = parseScannedCode(raw);
      const code = parsed?.kind === 'product' ? parsed.code : raw;
      void getProductByCode(code).then((res) => {
        if (res.ok) addScannedProduct(res.data);
        else pushToast('failure', t('common.codes.notFound', { code }));
      });
    },
  });

  const createMutation = useCreateSalesOrder();
  const updateMutation = useUpdateSalesOrder();

  // Customers: non-archived contacts with the CUSTOMER role.
  const { data: contactsData } = useContacts({ role: 'customer', status: 'active', page: 1, pageSize: 100 });
  const customers = contactsData?.items ?? [];

  // Shipping warehouses: the organization's active warehouses.
  const { data: warehousesData } = useWarehouses();
  const warehouses = (warehousesData?.items ?? []).filter((warehouse) => warehouse.isActive);

  // Line products: type to search the whole catalogue, not just the first page.
  const [productSearch, setProductSearch] = useState('');
  const debouncedProductSearch = useDebouncedValue(productSearch);
  const { data: productsData } = useProducts({
    status: 'active',
    page: 1,
    pageSize: 100,
    search: debouncedProductSearch.trim() || undefined,
  });
  const products = useMemo(() => productsData?.items ?? [], [productsData]);

  // Live availability in the chosen warehouse, from the real balance rows the
  // organization holds. Page 1 keeps the common case cheap; for products beyond
  // that page the per-line queries below fill the gaps (the API caps pages at
  // 100, so a single bulk fetch could silently omit products).
  const { data: balancesData } = useStockBalances(
    {
      warehouseId: form.warehouseId === '' ? undefined : form.warehouseId,
      page: 1,
      pageSize: 100,
    },
    { enabled: form.warehouseId !== '' },
  );
  const bulkAvailability = useMemo(
    () =>
      new Map(
        (balancesData?.items ?? [])
          .filter((balance) => form.warehouseId === '' || balance.warehouseId === form.warehouseId)
          .map((balance) => [balance.productId, balance.available]),
      ),
    [balancesData, form.warehouseId],
  );

  // One tiny query per selected product that the first page did not cover.
  // These are advisory only — confirmOrder re-checks stock authoritatively.
  const selectedProductIds = useMemo(
    () => Array.from(new Set(form.lines.map((line) => line.productId).filter(Boolean))),
    [form.lines],
  );
  const missingProductIds = useMemo(
    () => selectedProductIds.filter((id) => !bulkAvailability.has(id)),
    [selectedProductIds, bulkAvailability],
  );
  const extraBalances = useQueries({
    queries: missingProductIds.map((productId) => ({
      queryKey: ['inventory', 'stockBalances', 'product', productId, form.warehouseId],
      queryFn: async () => {
        const result = await inventoryClient.listStockBalances({
          productId,
          warehouseId: form.warehouseId === '' ? undefined : form.warehouseId,
          page: 1,
          pageSize: 1,
        });
        if (!result.ok) throw new Error(result.failure.message);
        return result.data;
      },
      enabled: form.warehouseId !== '',
      staleTime: 30_000,
    })),
  });
  const availableByProduct = useMemo(() => {
    const map = new Map(bulkAvailability);
    missingProductIds.forEach((id, index) => {
      const row = extraBalances[index]?.data?.items?.[0];
      if (row !== undefined) map.set(id, row.available);
    });
    return map;
  }, [bulkAvailability, missingProductIds, extraBalances]);


  function changeForm(patch: Partial<FormState>) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  function changeLine(index: number, patch: Partial<LineForm>) {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    }));
  }

  /** Picking a product defaults the unit price to the product's selling price, still editable. */
  function pickProduct(index: number, productId: string) {
    const product = products.find((p) => p.id === productId);
    changeLine(index, { productId, unitPrice: product?.sellingPrice ?? '' });
  }

  function addLine() {
    changeForm({
      lines: [
        ...form.lines,
        { productId: '', quantity: '', unitPrice: '', discountPercent: '0', taxRateId: defaultTaxRateId },
      ],
    });
  }

  function removeLine(index: number) {
    changeForm({ lines: form.lines.filter((_, i) => i !== index) });
  }

  function touch(field: string) {
    setTouched((prev) => ({ ...prev, [field]: true }));
  }

  function validateField(field: string, state: FormState): string | undefined {
    if (field === 'customerId') {
      return state.customerId === '' ? t('sales.form.customerRequired') : undefined;
    }
    if (field === 'warehouseId') {
      return state.warehouseId === '' ? t('sales.form.shippingWarehouseRequired') : undefined;
    }
    if (field === 'orderDate') {
      return state.orderDate === '' ? t('sales.form.orderDateRequired') : undefined;
    }

    const match = /^lines\.(\d+)\.(productId|quantity|unitPrice|discountPercent)$/.exec(field);
    if (match === null) return undefined;

    const index = Number.parseInt(match[1], 10);
    const line = state.lines[index];
    if (line === undefined) return undefined;

    if (match[2] === 'productId') {
      return line.productId === '' ? t('sales.form.selectProduct') : undefined;
    }
    if (match[2] === 'quantity') {
      if (line.quantity === '') return t('sales.form.quantityRequired');
      if (!QUANTITY_PATTERN.test(line.quantity)) return t('sales.form.quantityDecimals');
      if (compareQuantities(line.quantity, '0.000') <= 0) return t('sales.form.quantityPositive');
      return undefined;
    }
    if (match[2] === 'discountPercent') {
      const value = line.discountPercent.trim();
      if (value === '') return undefined;
      if (!PERCENT_PATTERN.test(value) || Number(value) < 0 || Number(value) > 100) {
        return t('ui.lineItems.discountInvalid');
      }
      return undefined;
    }
    // unitPrice
    if (!PRICE_PATTERN.test(line.unitPrice)) return t('sales.form.unitPriceDecimals');
    if (compareQuantities(line.unitPrice, '0.0000') < 0) return t('sales.form.unitPriceNonNegative');
    return undefined;
  }

  const duplicateProductIndex = useMemo(
    () =>
      form.lines.findIndex(
        (line, index) => line.productId !== '' && form.lines.some((other, i) => i !== index && other.productId === line.productId),
      ),
    [form.lines],
  );

  const linesEmptyError = form.lines.length === 0 ? t('sales.form.linesEmpty') : undefined;

  function errorFor(field: string): string | undefined {
    if (touched[field] !== true) return undefined;
    const message = validateField(field, form);
    if (message !== undefined) return message;
    if (field.endsWith('.productId')) {
      const index = Number.parseInt(/^lines\.(\d+)\./.exec(field)?.[1] ?? '-1', 10);
      const line = form.lines[index];
      if (line !== undefined && line.productId !== '' && form.lines.some((other, i) => i !== index && other.productId === line.productId)) {
        return t('sales.form.duplicateLine');
      }
    }
    return undefined;
  }

  const priceLine = (line: LineEditorLine) => {
    if (line.quantity === '' || line.price === '') return undefined;
    if (!QUANTITY_PATTERN.test(line.quantity) || !PRICE_PATTERN.test(line.price)) return undefined;
    const disc = (line.discountPercent ?? '0').trim();
    const safeDisc = disc !== '' && PERCENT_PATTERN.test(disc) && Number(disc) <= 100 ? disc : '0';
    const taxRate = line.taxRateId ? taxRateById.get(line.taxRateId) ?? '0' : '0';
    return computePricedLineClient(line.quantity, line.price, safeDisc, taxRate);
  };

  const docTotals = useMemo(() => {
    const pricedLines = form.lines
      .map((line) => priceLine(asLineEditorLine(line)))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
    return sumDocumentTotalsClient(pricedLines);
  }, [form.lines, taxRateById]);

  /** The per-line note cell content: live availability, or the over-order warning. */
  function availabilityNote(index: number) {
    const line = form.lines[index];
    if (line === undefined) return null;

    if (form.warehouseId === '') {
      // No warehouse chosen yet: there is nothing to show a quantity against,
      // so the note cell renders empty rather than a placeholder.
      return null;
    }

    const quantity = line.quantity;
    const over = QUANTITY_PATTERN.test(quantity) && compareQuantities(quantity, '0.000') > 0;
    if (!over) {
      return (
        <span className="line-items-editor__note">
          {t('sales.form.available', { quantity: compactQuantity(availableByProduct.get(line.productId) ?? '0.000') })}
        </span>
      );
    }

    const available = availableByProduct.get(line.productId) ?? '0.000';
    if (compareQuantities(quantity, available) > 0) {
      return <span className="line-items-editor__note line-items-editor__note--warning">{t('sales.form.onlyAvailable', { quantity: compactQuantity(available) })}</span>;
    }
    return <span className="line-items-editor__note">{t('sales.form.available', { quantity: compactQuantity(available) })}</span>;
  }

  function validateAll(): string[] {
    const fields = ['customerId', 'warehouseId', 'orderDate'];
    form.lines.forEach((_line, index) => {
      fields.push(`lines.${index}.productId`, `lines.${index}.quantity`, `lines.${index}.unitPrice`);
    });

    const errors: string[] = [];
    for (const field of fields) {
      const message = validateField(field, form);
      if (message !== undefined) {
        errors.push(message);
      }
    }
    if (duplicateProductIndex !== -1) {
      errors.push(t('sales.form.duplicateLine'));
    }
    if (linesEmptyError !== undefined) {
      errors.push(linesEmptyError);
    }
    return errors;
  }

  function markAllTouched() {
    const state = { ...touched };
    state.customerId = true;
    state.warehouseId = true;
    state.orderDate = true;
    form.lines.forEach((_line, index) => {
      state[`lines.${index}.productId`] = true;
      state[`lines.${index}.quantity`] = true;
      state[`lines.${index}.unitPrice`] = true;
    });
    setTouched(state);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    markAllTouched();

    const errors = validateAll();
    if (errors.length > 0) {
      pushToast('failure', errors[0]);
      return;
    }

    const input: CreateSalesOrderInput = {
      customerId: form.customerId,
      warehouseId: form.warehouseId,
      orderDate: form.orderDate,
      notes: form.notes,
      lines: form.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent.trim() || '0',
        taxRateId: line.taxRateId || null,
      })),
    };

    setSaving(true);
    if (isEdit) {
      updateMutation.mutate(
        { ...input, id: order.id, version: order.version },
        {
          onSuccess: (result) => {
            // The detail page shows the named success notice from navigation state.
            navigate(`/sales/${order.id}`, {
              state: { notice: t('sales.form.savedToast', { number: result.number }) },
            });
          },
          onError: (mutationError) => {
            pushToast('failure', mutationError instanceof Error ? mutationError.message : t('sales.form.saveError'));
            setSaving(false);
          },
        },
      );
    } else {
      createMutation.mutate(input, {
        onSuccess: (result) => {
          navigate(`/sales/${result.id}`, {
            state: { notice: t('sales.form.createdToast', { number: result.number }) },
          });
        },
        onError: (mutationError) => {
          pushToast('failure', mutationError instanceof Error ? mutationError.message : t('sales.form.createError'));
          setSaving(false);
        },
      });
    }
  }

  const busy = saving || createMutation.isPending || updateMutation.isPending;

  return (
    <form onSubmit={handleSubmit} className="order-form" noValidate>
      <QuickScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        mode="product"
        title={t('products.codes.scanToAdd')}
        onProductResolved={addScannedProduct}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      <div className="order-form__header-fields">
        <Select
          id="so-customer"
          label={t('sales.form.customer')}
          options={customers.map((customer) => ({ value: customer.id, label: `${customer.code} — ${customer.name}` }))}
          value={form.customerId}
          onChange={(event) => changeForm({ customerId: event.target.value })}
          onBlur={() => touch('customerId')}
          error={errorFor('customerId')}
          required
          placeholder={t('sales.form.customerPlaceholder')}
          helpText={t('sales.form.customerHelp')}
        />
        <Select
          id="so-warehouse"
          label={t('sales.form.shippingWarehouse')}
          options={warehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))}
          value={form.warehouseId}
          onChange={(event) => changeForm({ warehouseId: event.target.value })}
          onBlur={() => touch('warehouseId')}
          error={errorFor('warehouseId')}
          required
          placeholder={t('sales.form.shippingPlaceholder')}
          helpText={t('sales.form.shippingHelp')}
        />
        <Input
          id="so-order-date"
          label={t('sales.form.orderDate')}
          type="date"
          error={errorFor('orderDate')}
          value={form.orderDate}
          onChange={(event) => changeForm({ orderDate: event.target.value })}
          onBlur={() => touch('orderDate')}
          required
        />
        <Textarea
          id="so-notes"
          label={t('sales.form.notes')}
          value={form.notes}
          onChange={(event) => changeForm({ notes: event.target.value })}
          rows={2}
          placeholder={t('sales.form.optional')}
        />
      </div>

      <Input
        id="so-product-search"
        label={t('sales.form.productSearchLabel')}
        placeholder={t('sales.form.productSearchPlaceholder')}
        value={productSearch}
        onChange={(event) => setProductSearch(event.target.value)}
      />

      <div className="order-scan-bar">
        <Button type="button" variant="secondary" onClick={() => setScanOpen(true)}>
          {t('products.codes.scanToAdd')}
        </Button>
        <span className="form-help-text">{t('products.codes.handheldScannerReady')}</span>
      </div>

      <LineItemsEditor
        lines={form.lines.map(asLineEditorLine)}
        productOptions={[
          ...products,
          ...scannedExtra.filter((extra) => !products.some((p) => p.id === extra.id)),
        ].map((product) => ({ value: product.id, label: `${product.sku} — ${product.name}` }))}
        taxRateOptions={canReadTaxes ? taxRateOptions : undefined}
        priceLabel={t('sales.form.unitPriceLabel')}
        quantityHelpText={t('sales.form.quantityHelp')}
        priceHelpText={t('sales.form.unitPriceHelp')}
        idPrefix="so-line"
        disabled={busy}
        fieldError={(index, field: LineField) =>
          errorFor(`lines.${index}.${field === 'price' ? 'unitPrice' : field}`)
        }
        onPickProduct={pickProduct}
        onChange={(index, field, value) =>
          changeLine(index, { [field === 'price' ? 'unitPrice' : field]: value })
        }
        onBlur={(index, field) =>
          touch(`lines.${index}.${field === 'price' ? 'unitPrice' : field}`)
        }
        onAdd={addLine}
        onRemove={removeLine}
        lineTotal={(line) => priceLine(line)?.lineTotal}
        subtotal={docTotals.subtotal}
        discountAmount={docTotals.discountAmount}
        taxAmount={docTotals.taxAmount}
        total={docTotals.total}
        renderNote={availabilityNote}
      />

      {linesEmptyError && (
        <p className="form-error" role="alert">
          {linesEmptyError}
        </p>
      )}

      <div className="order-form__actions">
        <Button type="submit" variant="primary" disabled={busy} loading={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="default" onClick={() => navigate(isEdit ? `/sales/${order.id}` : '/sales')} disabled={busy}>
          {t('common.actions.cancel')}
        </Button>
      </div>
    </form>
  );
}
