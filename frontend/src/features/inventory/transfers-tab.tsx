import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  TRANSFER_PERMISSIONS,
  type StockTransferDto,
  type StockTransferStatus,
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
import * as transfersClient from '../../services/transfers-client';
import { useProducts } from '../products/use-products';
import { useWarehouses } from './use-inventory';

const PAGE_SIZE = 10;

const TRANSFER_TONES: Record<StockTransferStatus, StatusTone> = {
  DRAFT: 'neutral',
  IN_TRANSIT: 'warning',
  RECEIVED: 'success',
  CANCELLED: 'destructive',
};

interface TransferLineForm {
  productId: string;
  quantity: string;
}

export function TransfersTab() {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, TRANSFER_PERMISSIONS.read);
  const canWrite = hasPermission(session, TRANSFER_PERMISSIONS.write);
  const canReceive = hasPermission(session, TRANSFER_PERMISSIONS.receive);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<StockTransferStatus | ''>('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [sourceWarehouseId, setSourceWarehouseId] = useState('');
  const [destinationWarehouseId, setDestinationWarehouseId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<readonly TransferLineForm[]>([{ productId: '', quantity: '1' }]);
  const [formError, setFormError] = useState('');

  const { data: warehousesData } = useWarehouses();
  const warehouses = (warehousesData?.items ?? []).filter((w) => w.isActive);
  const { data: productsData } = useProducts({ status: 'active', page: 1, pageSize: 100 });
  const products = productsData?.items ?? [];

  const query = useQuery({
    queryKey: ['stock-transfers', { search, status, page }],
    queryFn: async ({ signal }) => {
      const result = await transfersClient.listStockTransfers(
        { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    enabled: canRead,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['stock-transfers'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const result = await transfersClient.createStockTransfer({
        sourceWarehouseId,
        destinationWarehouseId,
        notes: notes.trim(),
        lines: lines.map((l) => ({ productId: l.productId, quantity: l.quantity.trim() })),
      });
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (created) => {
      invalidateAll();
      setCreateOpen(false);
      push('success', t('inventory.transfers.createdToast', { number: created.number }));
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : t('inventory.transfers.saveError')),
  });

  const dispatchMutation = useMutation({
    mutationFn: async (row: StockTransferDto) => {
      const result = await transfersClient.dispatchStockTransfer(row.id, row.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      push('success', t('inventory.transfers.dispatchedToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('inventory.transfers.saveError')),
  });

  const receiveMutation = useMutation({
    mutationFn: async (row: StockTransferDto) => {
      const result = await transfersClient.receiveStockTransfer(row.id, row.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      push('success', t('inventory.transfers.receivedToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('inventory.transfers.saveError')),
  });

  const cancelMutation = useMutation({
    mutationFn: async (row: StockTransferDto) => {
      const result = await transfersClient.cancelStockTransfer(row.id, row.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (updated) => {
      invalidateAll();
      push('success', t('inventory.transfers.cancelledToast', { number: updated.number }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('inventory.transfers.saveError')),
  });

  function openCreate() {
    setSourceWarehouseId('');
    setDestinationWarehouseId('');
    setNotes('');
    setLines([{ productId: '', quantity: '1' }]);
    setFormError('');
    setCreateOpen(true);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!sourceWarehouseId || !destinationWarehouseId) {
      setFormError(t('inventory.transfers.warehousesRequired'));
      return;
    }
    if (sourceWarehouseId === destinationWarehouseId) {
      setFormError(t('inventory.transfers.sameWarehouseError'));
      return;
    }
    if (lines.length === 0 || lines.some((l) => !l.productId || !/^\d+(\.\d{1,3})?$/.test(l.quantity.trim()) || Number(l.quantity) <= 0)) {
      setFormError(t('inventory.transfers.lineInvalid'));
      return;
    }
    setFormError('');
    createMutation.mutate();
  }

  const columns: Column<StockTransferDto>[] = [
    { key: 'number', header: t('inventory.transfers.columns.number'), render: (r) => <span className="doc-number">{r.number}</span> },
    { key: 'sourceWarehouseName', header: t('inventory.transfers.columns.from') },
    { key: 'destinationWarehouseName', header: t('inventory.transfers.columns.to') },
    {
      key: 'status',
      header: t('inventory.transfers.columns.status'),
      render: (r) => (
        <Badge tone={TRANSFER_TONES[r.status]} decorative>
          {t(`inventory.transfers.status.${r.status}`)}
        </Badge>
      ),
    },
    {
      key: 'lines',
      header: t('inventory.transfers.columns.items'),
      render: (r) => (
        <span className="qty">
          {r.lines.map((l) => `${l.productSku} (${l.quantity})`).join(', ')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('inventory.transfers.columns.actions'),
      render: (row) => (
        <div className="wave1-row-actions">
          {canWrite && row.status === 'DRAFT' && (
            <>
              <Button
                type="button"
                variant="primary"
                disabled={dispatchMutation.isPending}
                onClick={() => dispatchMutation.mutate(row)}
              >
                {t('inventory.transfers.actions.dispatch')}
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
          {canReceive && row.status === 'IN_TRANSIT' && (
            <Button
              type="button"
              variant="primary"
              disabled={receiveMutation.isPending}
              onClick={() => receiveMutation.mutate(row)}
            >
              {t('inventory.transfers.actions.receive')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  if (!canRead) return <p>{t('inventory.transfers.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="transfers-search"
          label={t('inventory.transfers.searchLabel')}
          placeholder={t('inventory.transfers.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="transfers-status"
          label={t('inventory.transfers.statusFilter')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as StockTransferStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: t('inventory.transfers.allStatuses') },
            { value: 'DRAFT', label: t('inventory.transfers.status.DRAFT') },
            { value: 'IN_TRANSIT', label: t('inventory.transfers.status.IN_TRANSIT') },
            { value: 'RECEIVED', label: t('inventory.transfers.status.RECEIVED') },
            { value: 'CANCELLED', label: t('inventory.transfers.status.CANCELLED') },
          ]}
        />
        {canWrite && (
          <div className="wave1-toolbar__cta">
            <Button type="button" variant="primary" onClick={openCreate}>
              {t('inventory.transfers.newTransfer')}
            </Button>
          </div>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('inventory.transfers.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('inventory.transfers.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('inventory.transfers.emptyTitle')}
          description={t('inventory.transfers.emptyDescription')}
          actionLabel={canWrite ? t('inventory.transfers.newTransfer') : undefined}
          onAction={canWrite ? openCreate : undefined}
        />
      ) : (
        <DataTable<StockTransferDto>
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
        title={t('inventory.transfers.createTitle')}
        actions={
          <>
            <Button type="button" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              type="submit"
              form="transfer-form"
              variant="primary"
              loading={createMutation.isPending}
              disabled={createMutation.isPending}
            >
              {t('inventory.transfers.createSubmit')}
            </Button>
          </>
        }
      >
        <form id="transfer-form" onSubmit={handleSubmit} className="wave1-form" noValidate>
          <Select
            id="tr-source"
            label={t('inventory.transfers.fields.sourceWarehouse')}
            value={sourceWarehouseId}
            onChange={(e) => setSourceWarehouseId(e.target.value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            placeholder={t('inventory.transfers.fields.selectWarehouse')}
            required
          />
          <Select
            id="tr-dest"
            label={t('inventory.transfers.fields.destinationWarehouse')}
            value={destinationWarehouseId}
            onChange={(e) => setDestinationWarehouseId(e.target.value)}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            placeholder={t('inventory.transfers.fields.selectWarehouse')}
            required
          />
          <div className="wave1-line-list">
            {lines.map((line, idx) => (
              <div key={idx} className="wave1-line-item">
                <Select
                  id={`tr-product-${idx}`}
                  label={t('ui.lineItems.columnProduct')}
                  value={line.productId}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, productId: e.target.value } : item)),
                    )
                  }
                  options={products.map((p) => ({ value: p.id, label: `${p.sku} — ${p.name}` }))}
                  placeholder={t('ui.lineItems.selectProduct')}
                  required
                />
                <Input
                  id={`tr-qty-${idx}`}
                  label={t('ui.lineItems.columnQuantity')}
                  value={line.quantity}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, quantity: e.target.value } : item)),
                    )
                  }
                  required
                />
                {lines.length > 1 && (
                  <Button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    {t('ui.lineItems.remove')}
                  </Button>
                )}
              </div>
            ))}
            <Button
              type="button"
              onClick={() => setLines((prev) => [...prev, { productId: '', quantity: '1' }])}
            >
              {t('ui.lineItems.addLine')}
            </Button>
          </div>
          <Textarea
            id="tr-notes"
            label={t('sales.form.notes')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
          />
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </form>
      </Dialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
