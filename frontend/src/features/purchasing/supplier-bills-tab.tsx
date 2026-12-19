import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  AP_PERMISSIONS,
  type SupplierBillDto,
  type SupplierBillStatus,
  type ThreeWayMatchStatus,
  type VendorPaymentMethod,
} from '@nexuserp/shared';

import {
  Badge,
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  Textarea,
  ToastStack,
  useToasts,
  type Column,
  type StatusTone,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import * as apClient from '../../services/ap-client';
import { hasPermission, useSession } from '../../services/auth-session';
import * as purchasingClient from '../../services/purchasing-client';
import { useContacts } from '../contacts/use-contacts';
import { usePurchaseOrders } from './use-purchasing';

const PAGE_SIZE = 10;

const BILL_TONES: Record<SupplierBillStatus, StatusTone> = {
  DRAFT: 'neutral',
  POSTED: 'info',
  PARTIALLY_PAID: 'warning',
  PAID: 'success',
  VOID: 'destructive',
};

const MATCH_TONES: Record<ThreeWayMatchStatus, StatusTone> = {
  NOT_APPLICABLE: 'neutral',
  MATCHED: 'success',
  VARIANCE: 'warning',
};

interface BillLineForm {
  productId: string | null;
  description: string;
  quantity: string;
  unitCost: string;
  taxRateSnapshot: string;
}

export function SupplierBillsTab() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, AP_PERMISSIONS.read);
  const canWrite = hasPermission(session, AP_PERMISSIONS.write);
  const canPay = hasPermission(session, AP_PERMISSIONS.pay);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<SupplierBillStatus | ''>('');
  const [page, setPage] = useState(1);

  const today = new Date().toISOString().slice(0, 10);
  const [createOpen, setCreateOpen] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [purchaseOrderId, setPurchaseOrderId] = useState('');
  const [supplierInvoiceRef, setSupplierInvoiceRef] = useState('');
  const [billDate, setBillDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<BillLineForm[]>([
    { productId: null, description: '', quantity: '1', unitCost: '0', taxRateSnapshot: '0' },
  ]);
  const [formError, setFormError] = useState('');

  const [payBill, setPayBill] = useState<SupplierBillDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<VendorPaymentMethod>('BANK_TRANSFER');
  const [payDate, setPayDate] = useState(today);
  const [payRef, setPayRef] = useState('');
  const [payError, setPayError] = useState('');

  const [inspectBill, setInspectBill] = useState<SupplierBillDto | null>(null);

  const query = useQuery({
    queryKey: ['ap', 'bills', { search, status, page }],
    queryFn: async ({ signal }) => {
      const res = await apClient.listSupplierBills(
        { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canRead,
  });

  const { data: contactsData } = useContacts({ role: 'supplier', status: 'active', page: 1, pageSize: 100 });
  const suppliers = contactsData?.items ?? [];
  const { data: posData } = usePurchaseOrders({ page: 1, pageSize: 50 });
  const purchaseOrders = posData?.items ?? [];

  async function selectPo(poId: string) {
    setPurchaseOrderId(poId);
    if (!poId) return;
    const res = await purchasingClient.getPurchaseOrder(poId);
    if (res.ok) {
      setSupplierId(res.data.supplierId);
      setLines(
        res.data.lines.map((l) => ({
          productId: l.productId,
          description: `${l.productSku} — ${l.productName}`,
          quantity: l.quantity,
          unitCost: l.unitCost,
          taxRateSnapshot: l.taxRateSnapshot ?? '0',
        })),
      );
    }
  }

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['ap'] });
    void qc.invalidateQueries({ queryKey: ['approvals'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apClient.createSupplierBill({
        supplierId,
        purchaseOrderId: purchaseOrderId || null,
        supplierInvoiceRef: supplierInvoiceRef.trim(),
        billDate,
        dueDate,
        notes: notes.trim(),
        lines: lines.map((l) => ({
          productId: l.productId,
          description: l.description.trim(),
          quantity: l.quantity.trim(),
          unitCost: l.unitCost.trim(),
          taxRateSnapshot: l.taxRateSnapshot.trim() || '0',
        })),
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (created) => {
      invalidate();
      setCreateOpen(false);
      push('success', t('purchasing.bills.createdToast', { number: created.number }));
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : t('purchasing.bills.saveError')),
  });

  const postMutation = useMutation({
    mutationFn: async (bill: SupplierBillDto) => {
      const res = await apClient.postSupplierBill(bill.id, bill.version);
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (updated) => {
      invalidate();
      push('success', t('purchasing.bills.postedToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('purchasing.bills.saveError')),
  });

  const voidMutation = useMutation({
    mutationFn: async (bill: SupplierBillDto) => {
      const res = await apClient.voidSupplierBill(bill.id, bill.version);
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (updated) => {
      invalidate();
      push('success', t('purchasing.bills.voidedToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('purchasing.bills.saveError')),
  });

  const payMutation = useMutation({
    mutationFn: async () => {
      if (!payBill) throw new Error('Bill missing');
      const res = await apClient.recordVendorPayment({
        supplierBillId: payBill.id,
        amount: payAmount.trim(),
        paymentDate: payDate,
        method: payMethod,
        reference: payRef.trim(),
        notes: '',
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (payment) => {
      invalidate();
      setPayBill(null);
      push('success', t('purchasing.bills.paidToast', { number: payment.number }));
    },
    onError: (err) => setPayError(err instanceof Error ? err.message : t('purchasing.bills.saveError')),
  });

  function openCreate() {
    setSupplierId('');
    setPurchaseOrderId('');
    setSupplierInvoiceRef('');
    setBillDate(today);
    setDueDate(today);
    setNotes('');
    setLines([{ productId: null, description: '', quantity: '1', unitCost: '0', taxRateSnapshot: '0' }]);
    setFormError('');
    setCreateOpen(true);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!supplierId || !billDate || !dueDate || dueDate < billDate) {
      setFormError(t('purchasing.bills.validationError'));
      return;
    }
    if (lines.some((l) => !l.description.trim() || !/^\d+(\.\d{1,3})?$/.test(l.quantity.trim()) || !/^\d+(\.\d{1,4})?$/.test(l.unitCost.trim()))) {
      setFormError(t('purchasing.bills.lineInvalid'));
      return;
    }
    setFormError('');
    createMutation.mutate();
  }

  const columns: Column<SupplierBillDto>[] = [
    { key: 'number', header: t('purchasing.bills.columns.number'), render: (b) => <span className="doc-number">{b.number}</span> },
    { key: 'supplierName', header: t('purchasing.bills.columns.supplier') },
    { key: 'purchaseOrderNumber', header: t('purchasing.bills.columns.po'), render: (b) => b.purchaseOrderNumber ? <span className="doc-number">{b.purchaseOrderNumber}</span> : '—' },
    {
      key: 'threeWayStatus',
      header: t('purchasing.bills.columns.match'),
      render: (b) => (
        <div className="wave1-row-actions">
          <Badge tone={MATCH_TONES[b.threeWayStatus]} decorative>
            {t(`purchasing.bills.match.${b.threeWayStatus}`)}
          </Badge>
          {b.discrepancies.length > 0 && (
            <Button type="button" onClick={() => setInspectBill(b)}>
              {t('purchasing.bills.viewVariance', { count: b.discrepancies.length })}
            </Button>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: t('purchasing.bills.columns.status'),
      render: (b) => <Badge tone={BILL_TONES[b.status]} decorative>{t(`purchasing.bills.status.${b.status}`)}</Badge>,
    },
    { key: 'dueDate', header: t('purchasing.bills.columns.dueDate') },
    {
      key: 'total',
      header: t('purchasing.bills.columns.total'),
      numeric: true,
      render: (b) => formatMoneyLocalized(b.total, currency, 2),
    },
    {
      key: 'balance',
      header: t('purchasing.bills.columns.balance'),
      numeric: true,
      render: (b) => formatMoneyLocalized(b.balance, currency, 2),
    },
    {
      key: 'actions',
      header: t('purchasing.bills.columns.actions'),
      render: (b) => (
        <div className="wave1-row-actions">
          {canWrite && b.status === 'DRAFT' && (
            <Button type="button" variant="primary" disabled={postMutation.isPending} onClick={() => postMutation.mutate(b)}>
              {t('purchasing.bills.actions.post')}
            </Button>
          )}
          {canPay && ['POSTED', 'PARTIALLY_PAID'].includes(b.status) && (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setPayBill(b);
                setPayAmount(b.balance);
                setPayDate(today);
                setPayRef('');
                setPayError('');
              }}
            >
              {t('purchasing.bills.actions.pay')}
            </Button>
          )}
          {canWrite && ['DRAFT', 'POSTED'].includes(b.status) && Number(b.paidAmount) === 0 && (
            <Button type="button" disabled={voidMutation.isPending} onClick={() => voidMutation.mutate(b)}>
              {t('purchasing.bills.actions.void')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  if (!canRead) return <p>{t('purchasing.bills.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="bills-search"
          label={t('purchasing.bills.searchLabel')}
          placeholder={t('purchasing.bills.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="bills-status"
          label={t('purchasing.bills.statusFilter')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as SupplierBillStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: t('purchasing.bills.allStatuses') },
            { value: 'DRAFT', label: t('purchasing.bills.status.DRAFT') },
            { value: 'POSTED', label: t('purchasing.bills.status.POSTED') },
            { value: 'PARTIALLY_PAID', label: t('purchasing.bills.status.PARTIALLY_PAID') },
            { value: 'PAID', label: t('purchasing.bills.status.PAID') },
            { value: 'VOID', label: t('purchasing.bills.status.VOID') },
          ]}
        />
        {canWrite && (
          <div className="wave1-toolbar__cta">
            <Button type="button" variant="primary" onClick={openCreate}>
              {t('purchasing.bills.newBill')}
            </Button>
          </div>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('purchasing.bills.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('purchasing.bills.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('purchasing.bills.emptyTitle')}
          description={t('purchasing.bills.emptyDescription')}
          actionLabel={canWrite ? t('purchasing.bills.newBill') : undefined}
          onAction={canWrite ? openCreate : undefined}
        />
      ) : (
        <DataTable<SupplierBillDto>
          columns={columns}
          data={query.data?.items ?? []}
          total={query.data?.total ?? 0}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('purchasing.bills.createTitle')}
        actions={
          <>
            <Button type="button" onClick={() => setCreateOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button type="submit" form="bill-form" variant="primary" loading={createMutation.isPending} disabled={createMutation.isPending}>
              {t('purchasing.bills.createSubmit')}
            </Button>
          </>
        }
      >
        <form id="bill-form" onSubmit={handleSubmit} className="wave1-form" noValidate>
          <Select
            id="bill-po"
            label={t('purchasing.bills.fields.linkPo')}
            value={purchaseOrderId}
            onChange={(e) => void selectPo(e.target.value)}
            options={purchaseOrders.map((po) => ({ value: po.id, label: `${po.number} — ${po.supplierName}` }))}
            placeholder={t('purchasing.bills.fields.noPo')}
          />
          <Select
            id="bill-supplier"
            label={t('purchasing.bills.fields.supplier')}
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            options={suppliers.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }))}
            placeholder={t('purchasing.bills.fields.selectSupplier')}
            required
          />
          <Input
            id="bill-ref"
            label={t('purchasing.bills.fields.supplierRef')}
            value={supplierInvoiceRef}
            onChange={(e) => setSupplierInvoiceRef(e.target.value)}
          />
          <div className="wave2-two-col">
            <Input id="bill-date" type="date" label={t('purchasing.bills.fields.billDate')} value={billDate} onChange={(e) => setBillDate(e.target.value)} required />
            <Input id="bill-due" type="date" label={t('purchasing.bills.fields.dueDate')} min={billDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </div>
          <div className="wave1-line-list">
            {lines.map((line, idx) => (
              <div key={idx} className="wave2-bill-line">
                <Input
                  id={`bill-desc-${idx}`}
                  label={t('purchasing.bills.fields.description')}
                  value={line.description}
                  onChange={(e) => setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item)))}
                  required
                />
                <Input
                  id={`bill-qty-${idx}`}
                  label={t('ui.lineItems.columnQuantity')}
                  value={line.quantity}
                  onChange={(e) => setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, quantity: e.target.value } : item)))}
                  required
                />
                <Input
                  id={`bill-cost-${idx}`}
                  label={t('purchasing.form.unitCostLabel')}
                  value={line.unitCost}
                  onChange={(e) => setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, unitCost: e.target.value } : item)))}
                  required
                />
                <Input
                  id={`bill-tax-${idx}`}
                  label={t('ui.lineItems.columnTax')}
                  value={line.taxRateSnapshot}
                  onChange={(e) => setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, taxRateSnapshot: e.target.value } : item)))}
                />
              </div>
            ))}
            <Button type="button" onClick={() => setLines((prev) => [...prev, { productId: null, description: '', quantity: '1', unitCost: '0', taxRateSnapshot: '0' }])}>
              {t('ui.lineItems.addLine')}
            </Button>
          </div>
          <Textarea id="bill-notes" label={t('sales.form.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </form>
      </Dialog>

      <Dialog
        open={payBill !== null}
        onClose={() => setPayBill(null)}
        title={t('purchasing.bills.payTitle', { number: payBill?.number ?? '' })}
        actions={
          <>
            <Button type="button" onClick={() => setPayBill(null)}>{t('common.actions.cancel')}</Button>
            <Button type="button" variant="primary" loading={payMutation.isPending} disabled={payMutation.isPending} onClick={() => payMutation.mutate()}>
              {t('purchasing.bills.actions.recordPayment')}
            </Button>
          </>
        }
      >
        <div className="wave1-form">
          <Input id="vpay-amount" label={t('purchasing.bills.fields.amount')} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
          <Input id="vpay-date" type="date" label={t('purchasing.bills.fields.paymentDate')} value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
          <Select
            id="vpay-method"
            label={t('purchasing.bills.fields.method')}
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value as VendorPaymentMethod)}
            options={[
              { value: 'BANK_TRANSFER', label: t('invoicing.form.methodBankTransfer') },
              { value: 'CASH', label: t('invoicing.form.methodCash') },
              { value: 'CARD', label: t('invoicing.form.methodCard') },
              { value: 'OTHER', label: t('invoicing.form.methodOther') },
            ]}
          />
          <Input id="vpay-ref" label={t('purchasing.bills.fields.reference')} value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          {payError && <p className="form-error" role="alert">{payError}</p>}
        </div>
      </Dialog>

      <Dialog
        open={inspectBill !== null}
        onClose={() => setInspectBill(null)}
        title={t('purchasing.bills.varianceTitle', { number: inspectBill?.number ?? '' })}
        actions={<Button type="button" onClick={() => setInspectBill(null)}>{t('common.actions.close')}</Button>}
      >
        <div className="wave1-line-list">
          {(inspectBill?.discrepancies ?? []).map((d, idx) => (
            <div key={idx} className="wave2-variance-row">
              <strong>{d.description}</strong>
              <Badge tone="warning" decorative>{d.issue}</Badge>
              <span className="qty">
                PO: {d.orderedQty} @ {d.orderedUnitCost} · GRN: {d.receivedQty} · Bill: {d.billedQty} @ {d.billedUnitCost}
              </span>
            </div>
          ))}
        </div>
      </Dialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
