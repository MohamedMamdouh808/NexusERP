import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { TAX_PERMISSIONS } from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Button,
  Card,
  Input,
  LineItemsEditor,
  Select,
  Textarea,
  ToastStack,
  useToasts,
  type LineEditorLine,
  type LineField,
} from '../../components/ui';
import {
  compareQuantities,
  computePricedLineClient,
  sumDocumentTotalsClient,
} from '../../lib/quantity';
import { hasPermission, useSession } from '../../services/auth-session';
import * as quotesClient from '../../services/quotes-client';
import { useContacts } from '../contacts/use-contacts';
import { useWarehouses } from '../inventory/use-inventory';
import { useProducts } from '../products/use-products';
import { useTaxRates } from '../taxes/use-taxes';

const QUANTITY_PATTERN = /^\d+(\.\d{1,3})?$/;
const PRICE_PATTERN = /^\d+(\.\d{1,4})?$/;
const PERCENT_PATTERN = /^\d+(\.\d{1,2})?$/;

interface QuoteLineForm {
  productId: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRateId: string;
}

export function QuoteNewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const canReadTaxes = hasPermission(session, TAX_PERMISSIONS.read);

  const today = new Date().toISOString().slice(0, 10);
  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [quoteDate, setQuoteDate] = useState(today);
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<readonly QuoteLineForm[]>([]);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const { data: contactsData } = useContacts({ role: 'customer', status: 'active', page: 1, pageSize: 100 });
  const customers = contactsData?.items ?? [];

  const { data: warehousesData } = useWarehouses();
  const warehouses = (warehousesData?.items ?? []).filter((w) => w.isActive);

  const { data: productsData } = useProducts({ status: 'active', page: 1, pageSize: 100 });
  const products = useMemo(() => productsData?.items ?? [], [productsData]);

  const { data: taxRatesData } = useTaxRates(true, canReadTaxes);
  const taxRates = useMemo(() => taxRatesData ?? [], [taxRatesData]);
  const taxRateById = useMemo(
    () => new Map(taxRates.map((r) => [r.id, r.rate])),
    [taxRates],
  );
  const taxRateOptions = useMemo(
    () => taxRates.map((r) => ({ value: r.id, label: `${r.code} (${r.rate}%)` })),
    [taxRates],
  );
  const defaultTaxRateId = useMemo(() => taxRates.find((r) => r.isDefault)?.id ?? '', [taxRates]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const result = await quotesClient.createQuotation({
        customerId,
        warehouseId,
        quoteDate,
        validUntil: validUntil || null,
        notes,
        lines: lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent.trim() || '0',
          taxRateId: line.taxRateId || null,
        })),
      });
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      navigate(`/sales/quotes/${created.id}`, {
        state: { notice: t('sales.quotes.createdToast', { number: created.number }) },
      });
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.quotes.saveError')),
  });

  function priceLine(line: LineEditorLine) {
    if (!line.quantity || !line.price) return undefined;
    if (!QUANTITY_PATTERN.test(line.quantity) || !PRICE_PATTERN.test(line.price)) return undefined;
    const disc = (line.discountPercent ?? '0').trim();
    const safeDisc = disc !== '' && PERCENT_PATTERN.test(disc) && Number(disc) <= 100 ? disc : '0';
    const taxRate = line.taxRateId ? taxRateById.get(line.taxRateId) ?? '0' : '0';
    return computePricedLineClient(line.quantity, line.price, safeDisc, taxRate);
  }

  const docTotals = useMemo(() => {
    const priced = lines
      .map((l) =>
        priceLine({
          productId: l.productId,
          quantity: l.quantity,
          price: l.unitPrice,
          discountPercent: l.discountPercent,
          taxRateId: l.taxRateId || null,
        }),
      )
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);
    return sumDocumentTotalsClient(priced);
  }, [lines, taxRateById]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!customerId || !warehouseId || !quoteDate) {
      push('failure', t('sales.quotes.headerRequired'));
      return;
    }
    if (validUntil && validUntil < quoteDate) {
      push('failure', t('sales.quotes.validUntilError'));
      return;
    }
    if (lines.length === 0) {
      push('failure', t('sales.form.linesEmpty'));
      return;
    }
    for (const line of lines) {
      if (
        !line.productId ||
        !QUANTITY_PATTERN.test(line.quantity) ||
        compareQuantities(line.quantity, '0.000') <= 0 ||
        !PRICE_PATTERN.test(line.unitPrice)
      ) {
        push('failure', t('sales.quotes.lineInvalid'));
        return;
      }
      const disc = line.discountPercent.trim();
      if (disc !== '' && (!PERCENT_PATTERN.test(disc) || Number(disc) > 100)) {
        push('failure', t('ui.lineItems.discountInvalid'));
        return;
      }
    }
    createMutation.mutate();
  }

  function updateLine(index: number, patch: Partial<QuoteLineForm>) {
    setLines((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  return (
    <section className="sales-page" aria-label={t('sales.quotes.newQuote')}>
      <PageHeader
        title={t('sales.quotes.newQuote')}
        description={t('sales.quotes.newQuoteDescription')}
      />
      <Card>
        <form onSubmit={handleSubmit} className="order-form" noValidate>
          <div className="order-form__header-fields">
            <Select
              id="qt-customer"
              label={t('sales.detail.fields.customer')}
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              options={customers.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }))}
              placeholder={t('sales.form.customerPlaceholder')}
              required
            />
            <Select
              id="qt-warehouse"
              label={t('sales.quotes.columns.warehouse')}
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              placeholder={t('sales.form.shippingPlaceholder')}
              required
            />
            <Input
              id="qt-date"
              label={t('sales.quotes.fields.quoteDate')}
              type="date"
              value={quoteDate}
              onChange={(e) => setQuoteDate(e.target.value)}
              required
            />
            <Input
              id="qt-valid-until"
              label={t('sales.quotes.fields.validUntil')}
              type="date"
              min={quoteDate}
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
            <Textarea
              id="qt-notes"
              label={t('sales.form.notes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
            />
          </div>

          <LineItemsEditor
            lines={lines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              price: l.unitPrice,
              discountPercent: l.discountPercent,
              taxRateId: l.taxRateId || null,
            }))}
            productOptions={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))}
            taxRateOptions={canReadTaxes ? taxRateOptions : undefined}
            priceLabel={t('sales.form.unitPriceLabel')}
            quantityHelpText={t('sales.form.quantityHelp')}
            priceHelpText={t('sales.form.unitPriceHelp')}
            idPrefix="qt-line"
            disabled={createMutation.isPending}
            fieldError={(idx, field: LineField) =>
              touched[`${idx}.${field}`] && field === 'discountPercent' && lines[idx]?.discountPercent
                ? !PERCENT_PATTERN.test(lines[idx].discountPercent) || Number(lines[idx].discountPercent) > 100
                  ? t('ui.lineItems.discountInvalid')
                  : undefined
                : undefined
            }
            onPickProduct={(idx, productId) => {
              const p = products.find((item) => item.id === productId);
              updateLine(idx, { productId, unitPrice: p?.sellingPrice ?? '' });
            }}
            onChange={(idx, field, value) => {
              if (field === 'price') updateLine(idx, { unitPrice: value });
              else updateLine(idx, { [field]: value });
            }}
            onBlur={(idx, field) => setTouched((prev) => ({ ...prev, [`${idx}.${field}`]: true }))}
            onAdd={() =>
              setLines((prev) => [
                ...prev,
                { productId: '', quantity: '1', unitPrice: '', discountPercent: '0', taxRateId: defaultTaxRateId },
              ])
            }
            onRemove={(idx) => setLines((prev) => prev.filter((_, i) => i !== idx))}
            lineTotal={(line) => priceLine(line)?.lineTotal}
            subtotal={docTotals.subtotal}
            discountAmount={docTotals.discountAmount}
            taxAmount={docTotals.taxAmount}
            total={docTotals.total}
          />

          <div className="order-form__actions">
            <Button type="submit" variant="primary" loading={createMutation.isPending} disabled={createMutation.isPending}>
              {t('sales.quotes.saveDraft')}
            </Button>
            <Button type="button" onClick={() => navigate('/sales/quotes')}>
              {t('common.actions.cancel')}
            </Button>
          </div>
        </form>
      </Card>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
