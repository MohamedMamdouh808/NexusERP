import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  RETURNS_PERMISSIONS,
  type SalesReturnDto,
  type SalesReturnStatus,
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
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { hasPermission, useSession } from '../../services/auth-session';
import * as returnsClient from '../../services/returns-client';
import * as salesClient from '../../services/sales-client';
import { useSalesOrders } from './use-sales';

const PAGE_SIZE = 10;

const RETURN_TONES: Record<SalesReturnStatus, StatusTone> = {
  DRAFT: 'neutral',
  RECEIVED: 'success',
  CANCELLED: 'destructive',
};

interface ReturnLineDraft {
  productId: string;
  sku: string;
  name: string;
  maxQty: string;
  quantity: string;
}

export function ReturnsTab() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, RETURNS_PERMISSIONS.read);
  const canProcess = hasPermission(session, RETURNS_PERMISSIONS.process);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<SalesReturnStatus | ''>('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [receiveImmediately, setReceiveImmediately] = useState(true);
  const [issueCreditNote, setIssueCreditNote] = useState(true);
  const [lineDrafts, setLineDrafts] = useState<readonly ReturnLineDraft[]>([]);
  const [loadingLines, setLoadingLines] = useState(false);
  const [formError, setFormError] = useState('');

  const query = useQuery({
    queryKey: ['sales-returns', { search, status, page }],
    queryFn: async ({ signal }) => {
      const result = await returnsClient.listSalesReturns(
        { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    enabled: canRead,
  });

  const shippedOrders = useSalesOrders({ status: 'SHIPPED', page: 1, pageSize: 100 });

  async function selectSalesOrder(nextOrderId: string) {
    setSalesOrderId(nextOrderId);
    setLineDrafts([]);
    setFormError('');
    if (!nextOrderId) return;
    setLoadingLines(true);
    const res = await salesClient.getSalesOrder(nextOrderId);
    setLoadingLines(false);
    if (res.ok) {
      setLineDrafts(
        res.data.lines.map((line) => ({
          productId: line.productId,
          sku: line.productSku,
          name: line.productName,
          maxQty: line.quantity,
          quantity: line.quantity,
        })),
      );
    }
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const selectedLines = lineDrafts
        .filter((l) => l.quantity.trim() !== '' && Number(l.quantity) > 0)
        .map((l) => ({ productId: l.productId, quantity: l.quantity.trim() }));
      const result = await returnsClient.createSalesReturn({
        salesOrderId,
        reason: reason.trim(),
        notes: notes.trim(),
        receiveImmediately,
        issueCreditNote: receiveImmediately ? issueCreditNote : false,
        lines: selectedLines,
      });
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: ['sales-returns'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['invoicing'] });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      setCreateOpen(false);
      push('success', t('sales.returns.createdToast', { number: created.number }));
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : t('sales.returns.saveError')),
  });

  const receiveMutation = useMutation({
    mutationFn: async ({ row, withCredit }: { row: SalesReturnDto; withCredit: boolean }) => {
      const result = await returnsClient.receiveSalesReturn(row.id, row.version, withCredit);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: ['sales-returns'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['invoicing'] });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      push('success', t('sales.returns.receivedToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.returns.saveError')),
  });

  const cancelMutation = useMutation({
    mutationFn: async (row: SalesReturnDto) => {
      const result = await returnsClient.cancelSalesReturn(row.id, row.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: ['sales-returns'] });
      push('success', t('sales.returns.cancelledToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.returns.saveError')),
  });

  function openCreate() {
    setSalesOrderId('');
    setReason('');
    setNotes('');
    setLineDrafts([]);
    setReceiveImmediately(true);
    setIssueCreditNote(true);
    setFormError('');
    setCreateOpen(true);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!salesOrderId || !reason.trim()) {
      setFormError(t('sales.returns.validationError'));
      return;
    }
    const chosen = lineDrafts.filter((l) => l.quantity.trim() !== '' && Number(l.quantity) > 0);
    if (chosen.length === 0) {
      setFormError(t('sales.returns.atLeastOneLine'));
      return;
    }
    setFormError('');
    createMutation.mutate();
  }

  const columns: Column<SalesReturnDto>[] = [
    { key: 'number', header: t('sales.returns.columns.number'), render: (r) => <span className="doc-number">{r.number}</span> },
    {
      key: 'salesOrderNumber',
      header: t('sales.returns.columns.order'),
      render: (r) => <Link className="doc-number" to={`/sales/${r.salesOrderId}`}>{r.salesOrderNumber}</Link>,
    },
    { key: 'customerName', header: t('sales.returns.columns.customer') },
    { key: 'warehouseName', header: t('sales.returns.columns.warehouse') },
    {
      key: 'status',
      header: t('sales.returns.columns.status'),
      render: (r) => <Badge tone={RETURN_TONES[r.status]} decorative>{t(`sales.returns.status.${r.status}`)}</Badge>,
    },
    { key: 'reason', header: t('sales.returns.columns.reason') },
    {
      key: 'actions',
      header: t('sales.returns.columns.actions'),
      render: (row) => (
        <div className="wave1-row-actions">
          {canProcess && row.status === 'DRAFT' && (
            <>
              <Button
                type="button"
                variant="primary"
                disabled={receiveMutation.isPending}
                onClick={() => receiveMutation.mutate({ row, withCredit: true })}
              >
                {t('sales.returns.actions.receive')}
              </Button>
              <Button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(row)}
              >
                {t('common.actions.cancel')}
              </Button>
            </>
          )}
          {row.creditNoteId && (
            <Link className="doc-number" to="/invoicing/credit-notes">
              {t('sales.returns.viewCreditNote')}
            </Link>
          )}
        </div>
      ),
    },
  ];

  if (!canRead) return <p>{t('sales.returns.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="returns-search"
          label={t('sales.returns.searchLabel')}
          placeholder={t('sales.returns.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="returns-status"
          label={t('sales.returns.statusFilter')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as SalesReturnStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: t('sales.returns.allStatuses') },
            { value: 'DRAFT', label: t('sales.returns.status.DRAFT') },
            { value: 'RECEIVED', label: t('sales.returns.status.RECEIVED') },
            { value: 'CANCELLED', label: t('sales.returns.status.CANCELLED') },
          ]}
        />
        {canProcess && (
          <div className="wave1-toolbar__cta">
            <Button type="button" variant="primary" onClick={openCreate}>
              {t('sales.returns.newReturn')}
            </Button>
          </div>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('sales.returns.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('sales.returns.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('sales.returns.emptyTitle')}
          description={t('sales.returns.emptyDescription')}
          actionLabel={canProcess ? t('sales.returns.newReturn') : undefined}
          onAction={canProcess ? openCreate : undefined}
        />
      ) : (
        <DataTable<SalesReturnDto>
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
        title={t('sales.returns.createTitle')}
        actions={
          <>
            <Button type="button" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              type="submit"
              form="sales-return-form"
              variant="primary"
              loading={createMutation.isPending}
              disabled={createMutation.isPending}
            >
              {t('sales.returns.createSubmit')}
            </Button>
          </>
        }
      >
        <form id="sales-return-form" onSubmit={handleSubmit} className="wave1-form" noValidate>
          <Select
            id="rma-order"
            label={t('sales.returns.fields.shippedOrder')}
            value={salesOrderId}
            onChange={(e) => void selectSalesOrder(e.target.value)}
            options={(shippedOrders.data?.items ?? []).map((o) => ({
              value: o.id,
              label: `${o.number} — ${o.customerName}`,
            }))}
            placeholder={t('sales.returns.fields.selectOrder')}
            required
          />
          <Textarea
            id="rma-reason"
            label={t('sales.returns.fields.reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
          />
          {loadingLines ? (
            <Skeleton label={t('sales.returns.loadingLines')} />
          ) : lineDrafts.length > 0 ? (
            <div className="wave1-line-list">
              {lineDrafts.map((line, idx) => (
                <div key={line.productId} className="wave1-line-item">
                  <span className="wave1-line-item__name">
                    <span className="doc-number">{line.sku}</span> — {line.name}
                  </span>
                  <Input
                    id={`rma-qty-${idx}`}
                    label={t('sales.returns.fields.returnQty')}
                    helpText={t('sales.returns.fields.maxQty', { max: line.maxQty })}
                    value={line.quantity}
                    onChange={(e) =>
                      setLineDrafts((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, quantity: e.target.value } : item)),
                      )
                    }
                  />
                </div>
              ))}
            </div>
          ) : null}
          <label className="wave1-checkbox">
            <input
              type="checkbox"
              checked={receiveImmediately}
              onChange={(e) => setReceiveImmediately(e.target.checked)}
            />
            <span>{t('sales.returns.fields.receiveImmediately')}</span>
          </label>
          {receiveImmediately && (
            <label className="wave1-checkbox">
              <input
                type="checkbox"
                checked={issueCreditNote}
                onChange={(e) => setIssueCreditNote(e.target.checked)}
              />
              <span>{t('sales.returns.fields.issueCreditNote')}</span>
            </label>
          )}
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </form>
      </Dialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
