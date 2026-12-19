import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  CREDIT_NOTE_PERMISSIONS,
  type CreditNoteDto,
  type CreditNoteStatus,
} from '@nexuserp/shared';

import {
  Badge,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  type Column,
  type StatusTone,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { hasPermission, useSession } from '../../services/auth-session';
import * as returnsClient from '../../services/returns-client';

const PAGE_SIZE = 10;

const CREDIT_TONES: Record<CreditNoteStatus, StatusTone> = {
  DRAFT: 'neutral',
  ISSUED: 'info',
};

export function CreditNotesTab() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const canRead = hasPermission(session, CREDIT_NOTE_PERMISSIONS.read);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [status, setStatus] = useState<CreditNoteStatus | ''>('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['credit-notes', { search, status, page }],
    queryFn: async ({ signal }) => {
      const result = await returnsClient.listCreditNotes(
        { search: search || undefined, status: status || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!result.ok) throw new Error(result.failure.message);
      return result.data;
    },
    enabled: canRead,
  });

  const columns: Column<CreditNoteDto>[] = [
    { key: 'number', header: t('invoicing.credits.columns.number'), render: (r) => <span className="doc-number">{r.number}</span> },
    {
      key: 'invoiceNumber',
      header: t('invoicing.credits.columns.invoice'),
      render: (r) => (
        <Link className="doc-number" to={`/invoicing/${r.invoiceId}`}>
          {r.invoiceNumber ?? '—'}
        </Link>
      ),
    },
    { key: 'customerName', header: t('invoicing.credits.columns.customer') },
    {
      key: 'status',
      header: t('invoicing.credits.columns.status'),
      render: (r) => (
        <Badge tone={CREDIT_TONES[r.status]} decorative>
          {t(`invoicing.credits.status.${r.status}`)}
        </Badge>
      ),
    },
    { key: 'issueDate', header: t('invoicing.credits.columns.issueDate'), render: (r) => r.issueDate ?? '—' },
    { key: 'reason', header: t('invoicing.credits.columns.reason') },
    {
      key: 'total',
      header: t('invoicing.credits.columns.total'),
      numeric: true,
      render: (r) => formatMoneyLocalized(r.total, currency, 2),
    },
  ];

  if (!canRead) return <p>{t('invoicing.credits.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="credits-search"
          label={t('invoicing.credits.searchLabel')}
          placeholder={t('invoicing.credits.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="credits-status"
          label={t('invoicing.credits.statusFilter')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as CreditNoteStatus | '');
            setPage(1);
          }}
          options={[
            { value: '', label: t('invoicing.credits.allStatuses') },
            { value: 'DRAFT', label: t('invoicing.credits.status.DRAFT') },
            { value: 'ISSUED', label: t('invoicing.credits.status.ISSUED') },
          ]}
        />
      </div>

      {query.isPending ? (
        <Skeleton label={t('invoicing.credits.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('invoicing.credits.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('invoicing.credits.emptyTitle')}
          description={t('invoicing.credits.emptyDescription')}
        />
      ) : (
        <DataTable<CreditNoteDto>
          columns={columns}
          data={query.data?.items ?? []}
          total={query.data?.total ?? 0}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
