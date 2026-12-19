import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { QUOTE_PERMISSIONS, type QuotationRowDto, type QuotationStatus } from '@nexuserp/shared';

import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  ToastStack,
  useToasts,
  type Column,
  type StatusTone,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { hasPermission, useSession } from '../../services/auth-session';
import * as quotesClient from '../../services/quotes-client';

const PAGE_SIZE = 10;

const QUOTE_TONES: Record<QuotationStatus, StatusTone> = {
  DRAFT: 'neutral',
  SENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'destructive',
  EXPIRED: 'warning',
  CONVERTED: 'success',
};

export function QuotesTab() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, QUOTE_PERMISSIONS.read);
  const canWrite = hasPermission(session, QUOTE_PERMISSIONS.write);
  const canConvert = hasPermission(session, QUOTE_PERMISSIONS.convert);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<QuotationStatus | ''>('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['quotes', { search, status, page }],
    queryFn: async ({ signal }) => {
      const result = await quotesClient.listQuotations(
        { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    enabled: canRead,
  });

  const convertMutation = useMutation({
    mutationFn: async (row: QuotationRowDto) => {
      const result = await quotesClient.convertQuotationToSalesOrder(row.id, row.version);
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['quotes'] });
      void qc.invalidateQueries({ queryKey: ['sales'] });
      navigate(`/sales/${res.salesOrderId}`, {
        state: { notice: t('sales.quotes.convertedToast', { number: res.salesOrderNumber }) },
      });
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('sales.quotes.convertError')),
  });

  const columns: Column<QuotationRowDto>[] = [
    {
      key: 'number',
      header: t('sales.quotes.columns.number'),
      render: (row) => (
        <Link className="doc-number" to={`/sales/quotes/${row.id}`}>
          {row.number}
        </Link>
      ),
    },
    { key: 'customerName', header: t('sales.quotes.columns.customer') },
    { key: 'warehouseName', header: t('sales.quotes.columns.warehouse') },
    {
      key: 'status',
      header: t('sales.quotes.columns.status'),
      render: (row) => (
        <Badge tone={QUOTE_TONES[row.status]} decorative>
          {t(`sales.quotes.status.${row.status}`)}
        </Badge>
      ),
    },
    { key: 'quoteDate', header: t('sales.quotes.columns.date') },
    {
      key: 'validUntil',
      header: t('sales.quotes.columns.validUntil'),
      render: (row) => row.validUntil ?? '—',
    },
    {
      key: 'total',
      header: t('sales.quotes.columns.total'),
      numeric: true,
      render: (row) => formatMoneyLocalized(row.total, currency, 2),
    },
    {
      key: 'actions',
      header: t('sales.quotes.columns.actions'),
      render: (row) => (
        <div className="wave1-row-actions">
          <Button type="button" onClick={() => navigate(`/sales/quotes/${row.id}`)}>
            {t('common.actions.view')}
          </Button>
          {canConvert && !['REJECTED', 'EXPIRED', 'CONVERTED'].includes(row.status) && (
            <Button
              type="button"
              variant="primary"
              disabled={convertMutation.isPending}
              onClick={() => convertMutation.mutate(row)}
            >
              {t('sales.quotes.convertToOrder')}
            </Button>
          )}
        </div>
      ),
    },
  ];

  if (!canRead) {
    return <p>{t('sales.quotes.noPermission')}</p>;
  }

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="quotes-search"
          label={t('sales.quotes.searchLabel')}
          placeholder={t('sales.quotes.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="quotes-status"
          label={t('sales.quotes.statusFilter')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as QuotationStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: t('sales.quotes.allStatuses') },
            { value: 'DRAFT', label: t('sales.quotes.status.DRAFT') },
            { value: 'SENT', label: t('sales.quotes.status.SENT') },
            { value: 'ACCEPTED', label: t('sales.quotes.status.ACCEPTED') },
            { value: 'REJECTED', label: t('sales.quotes.status.REJECTED') },
            { value: 'CONVERTED', label: t('sales.quotes.status.CONVERTED') },
          ]}
        />
        {canWrite && (
          <div className="wave1-toolbar__cta">
            <Button type="button" variant="primary" onClick={() => navigate('/sales/quotes/new')}>
              {t('sales.quotes.newQuote')}
            </Button>
          </div>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('sales.quotes.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('sales.quotes.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('sales.quotes.emptyTitle')}
          description={t('sales.quotes.emptyDescription')}
          actionLabel={canWrite ? t('sales.quotes.newQuote') : undefined}
          onAction={canWrite ? () => navigate('/sales/quotes/new') : undefined}
        />
      ) : (
        <DataTable<QuotationRowDto>
          columns={columns}
          data={query.data?.items ?? []}
          total={query.data?.total ?? 0}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      )}
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
