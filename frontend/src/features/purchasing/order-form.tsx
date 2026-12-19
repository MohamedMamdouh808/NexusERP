import { useTranslation } from 'react-i18next';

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
import { hasPermission, useSession } from '../../services/auth-session';
import { useTaxRates } from '../taxes/use-taxes';
import { useCreatePurchaseOrder, useUpdatePurchaseOrder } from './use-purchasing';
import { useContacts } from '../contacts/use-contacts';
import { useProducts } from '../products/use-products';
import { useWarehouses } from '../inventory/use-inventory';
import type { CreatePurchaseOrderInput, PurchaseOrder } from '../../services/catalog-service';

/**
 * The create-and-edit purchase order form, shared by /purchasing/new and
 * /purchasing/:id/edit. Plain local state with inline validation on blur and
 * on submit — the same pattern as the Products and Contacts forms, so every
 * form in the product behaves the same way.
 *
 * A line total is quantity (3 decimals) times unit cost (4 decimals) rounded
 * half-up to 2 decimals; it is always derived here, never typed. The line
 * items grid itself is the shared LineItemsEditor, so the sales order form
 * renders the same one (Purchasing supplies no extra note cell).
 */
export interface OrderFormProps {
  /** Set when editing a draft; undefined when creating a new order. */
  readonly order?: PurchaseOrder;
  /** Label of the primary button: "Save draft" for both create and edit. */
  readonly submitLabel: string;
}

const QUANTITY_PATTERN = /^\d+(\.\d{1,3})?$/;
const COST_PATTERN = /^\d+(\.\d{1,4})?$/;
const PERCENT_PATTERN = /^\d+(\.\d{1,2})?$/;

interface LineForm {
  readonly productId: string;
  readonly quantity: string;
  readonly unitCost: string;
  readonly discountPercent: string;
  readonly taxRateId: string;
}

interface FormState {
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly orderDate: string;
  readonly expectedDate: string;
  readonly notes: string;
  readonly lines: readonly LineForm[];
}

/** The internal line state, in the neutral shape the shared editor consumes. */
function asLineEditorLine(line: LineForm): LineEditorLine {
  return {
    productId: line.productId,
    quantity: line.quantity,
    price: line.unitCost,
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
      ? { supplierId: '', warehouseId: '', orderDate: '', expectedDate: '', notes: '', lines: [] }
      : {
          supplierId: order.supplierId,
          warehouseId: order.warehouseId,
          orderDate: order.orderDate,
          expectedDate: order.expectedDate ?? '',
          notes: order.notes,
          lines: order.lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            unitCost: line.unitCost,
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
            unitCost: product.purchasePrice,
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

  const createMutation = useCreatePurchaseOrder();
  const updateMutation = useUpdatePurchaseOrder();

  // Suppliers: non-archived contacts with the SUPPLIER role.
  const { data: contactsData } = useContacts({ role: 'supplier', status: 'active', page: 1, pageSize: 100 });
  const suppliers = contactsData?.items ?? [];

  // Destination warehouses: the real list, active warehouses only.
  const { data: warehousesData } = useWarehouses();
  const warehouses = (warehousesData?.items ?? []).filter((warehouse) => warehouse.isActive);

  // Line products: the real catalogue, active products only - the service
  // refuses archived products outright.
  const { data: productsData } = useProducts({ status: 'active', page: 1, pageSize: 100 });
  const products = productsData?.items ?? [];


  function changeForm(patch: Partial<FormState>) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  function changeLine(index: number, patch: Partial<LineForm>) {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    }));
  }

  /** Picking a product defaults the unit cost to the product's purchase price, still editable. */
  function pickProduct(index: number, productId: string) {
    const product = products.find((p) => p.id === productId);
    changeLine(index, { productId, unitCost: product?.purchasePrice ?? '' });
  }

  function addLine() {
    changeForm({
      lines: [
        ...form.lines,
        { productId: '', quantity: '', unitCost: '', discountPercent: '0', taxRateId: defaultTaxRateId },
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
    if (field === 'supplierId') {
      return state.supplierId === '' ? t('purchasing.form.supplierRequired') : undefined;
    }
    if (field === 'warehouseId') {
      return state.warehouseId === '' ? t('purchasing.form.destinationWarehouseRequired') : undefined;
    }
    if (field === 'orderDate') {
      return state.orderDate === '' ? t('purchasing.form.orderDateRequired') : undefined;
    }
    if (field === 'expectedDate') {
      if (state.expectedDate !== '' && state.orderDate !== '' && state.expectedDate < state.orderDate) {
        return t('purchasing.form.expectedBeforeOrder');
      }
      return undefined;
    }

    const match = /^lines\.(\d+)\.(productId|quantity|unitCost|discountPercent)$/.exec(field);
    if (match === null) return undefined;

    const index = Number.parseInt(match[1], 10);
    const line = state.lines[index];
    if (line === undefined) return undefined;

    if (match[2] === 'productId') {
      return line.productId === '' ? t('purchasing.form.selectProduct') : undefined;
    }
    if (match[2] === 'quantity') {
      if (line.quantity === '') return t('purchasing.form.quantityRequired');
      if (!QUANTITY_PATTERN.test(line.quantity)) return t('purchasing.form.quantityDecimals');
      if (compareQuantities(line.quantity, '0.000') <= 0) return t('purchasing.form.quantityPositive');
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
    // unitCost
    if (!COST_PATTERN.test(line.unitCost)) return t('purchasing.form.unitCostDecimals');
    if (compareQuantities(line.unitCost, '0.0000') < 0) return t('purchasing.form.unitCostNonNegative');
    return undefined;
  }

  const duplicateProductIndex = useMemo(
    () =>
      form.lines.findIndex(
        (line, index) => line.productId !== '' && form.lines.some((other, i) => i !== index && other.productId === line.productId),
      ),
    [form.lines],
  );

  function errorFor(field: string): string | undefined {
    if (touched[field] !== true) return undefined;
    const message = validateField(field, form);
    if (message !== undefined) return message;
    if (field.endsWith('.productId')) {
      const index = Number.parseInt(/^lines\.(\d+)\./.exec(field)?.[1] ?? '-1', 10);
      const line = form.lines[index];
      if (line !== undefined && line.productId !== '' && form.lines.some((other, i) => i !== index && other.productId === line.productId)) {
        return t('purchasing.form.duplicateLine');
      }
    }
    return undefined;
  }

  const priceLine = (line: LineEditorLine) => {
    if (line.quantity === '' || line.price === '') return undefined;
    if (!QUANTITY_PATTERN.test(line.quantity) || !COST_PATTERN.test(line.price)) return undefined;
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

  function validateAll(): string[] {
    const fields = ['supplierId', 'warehouseId', 'orderDate', 'expectedDate'];
    form.lines.forEach((_line, index) => {
      fields.push(`lines.${index}.productId`, `lines.${index}.quantity`, `lines.${index}.unitCost`);
    });

    const errors: string[] = [];
    for (const field of fields) {
      const message = validateField(field, form);
      if (message !== undefined) {
        errors.push(message);
      }
    }
    if (duplicateProductIndex !== -1) {
      errors.push(t('purchasing.form.duplicateLine'));
    }
    // An order with no lines is a valid draft: the service accepts it and the
    // caller comes back to fill the lines in.
    return errors;
  }

  function markAllTouched() {
    const state = { ...touched };
    state.supplierId = true;
    state.warehouseId = true;
    state.orderDate = true;
    state.expectedDate = true;
    form.lines.forEach((_line, index) => {
      state[`lines.${index}.productId`] = true;
      state[`lines.${index}.quantity`] = true;
      state[`lines.${index}.unitCost`] = true;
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

    const input: CreatePurchaseOrderInput = {
      supplierId: form.supplierId,
      warehouseId: form.warehouseId,
      orderDate: form.orderDate,
      expectedDate: form.expectedDate === '' ? null : form.expectedDate,
      notes: form.notes,
      lines: form.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitCost: line.unitCost,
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
            navigate(`/purchasing/${order.id}`, {
              state: { notice: t('purchasing.form.savedToast', { number: result.number }) },
            });
          },
          onError: (mutationError) => {
            pushToast('failure', mutationError instanceof Error ? mutationError.message : t('purchasing.form.saveError'));
            setSaving(false);
          },
        },
      );
    } else {
      createMutation.mutate(input, {
        onSuccess: (result) => {
          navigate(`/purchasing/${result.id}`, {
            state: { notice: t('purchasing.form.createdToast', { number: result.number }) },
          });
        },
        onError: (mutationError) => {
          pushToast('failure', mutationError instanceof Error ? mutationError.message : t('purchasing.form.createError'));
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
          id="po-supplier"
          label={t('purchasing.form.supplier')}
          options={suppliers.map((supplier) => ({ value: supplier.id, label: `${supplier.code} — ${supplier.name}` }))}
          value={form.supplierId}
          onChange={(event) => changeForm({ supplierId: event.target.value })}
          onBlur={() => touch('supplierId')}
          error={errorFor('supplierId')}
          required
          placeholder={t('purchasing.form.supplierPlaceholder')}
          helpText={t('purchasing.form.supplierHelp')}
        />
        <Select
          id="po-warehouse"
          label={t('purchasing.form.destinationWarehouse')}
          options={warehouses.map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))}
          value={form.warehouseId}
          onChange={(event) => changeForm({ warehouseId: event.target.value })}
          onBlur={() => touch('warehouseId')}
          error={errorFor('warehouseId')}
          required
          placeholder={t('purchasing.form.destinationPlaceholder')}
          helpText={t('purchasing.form.destinationHelp')}
        />
        <Input
          id="po-order-date"
          label={t('purchasing.form.orderDate')}
          type="date"
          error={errorFor('orderDate')}
          value={form.orderDate}
          onChange={(event) => changeForm({ orderDate: event.target.value })}
          onBlur={() => touch('orderDate')}
          required
        />
        <Input
          id="po-expected-date"
          label={t('purchasing.form.expectedDate')}
          type="date"
          error={errorFor('expectedDate')}
          value={form.expectedDate}
          onChange={(event) => changeForm({ expectedDate: event.target.value })}
          onBlur={() => touch('expectedDate')}
          helpText={t('purchasing.form.expectedBeforeOrderHelp')}
        />
        <Textarea
          id="po-notes"
          label={t('purchasing.form.notes')}
          value={form.notes}
          onChange={(event) => changeForm({ notes: event.target.value })}
          rows={2}
          placeholder={t('purchasing.form.optional')}
        />
      </div>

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
        priceLabel={t('purchasing.form.unitCostLabel')}
        quantityHelpText={t('purchasing.form.quantityHelp')}
        priceHelpText={t('purchasing.form.unitCostHelp')}
        idPrefix="po-line"
        disabled={busy}
        fieldError={(index, field: LineField) =>
          errorFor(`lines.${index}.${field === 'price' ? 'unitCost' : field}`)
        }
        onPickProduct={pickProduct}
        onChange={(index, field, value) =>
          changeLine(index, { [field === 'price' ? 'unitCost' : field]: value })
        }
        onBlur={(index, field) =>
          touch(`lines.${index}.${field === 'price' ? 'unitCost' : field}`)
        }
        onAdd={addLine}
        onRemove={removeLine}
        lineTotal={(line) => priceLine(line)?.lineTotal}
        subtotal={docTotals.subtotal}
        discountAmount={docTotals.discountAmount}
        taxAmount={docTotals.taxAmount}
        total={docTotals.total}
      />

      <div className="order-form__actions">
        <Button type="submit" variant="primary" disabled={busy} loading={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="default" onClick={() => navigate(isEdit ? `/purchasing/${order.id}` : '/purchasing')} disabled={busy}>
          {t('common.actions.cancel')}
        </Button>
      </div>
    </form>
  );
}
