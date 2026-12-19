import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AP_PERMISSIONS, type VendorPaymentDto } from '@nexuserp/shared';

import {
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  type Column,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import * as apClient from '../../services/ap-client';
import { hasPermission, useSession } from '../../services/auth-session';

const PAGE_SIZE = 10;

export function VendorPaymentsTab() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const canRead = hasPermission(session, AP_PERMISSIONS.read);
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['ap', 'payments', { search, page }],
    queryFn: async ({ signal }) => {
      const res = await apClient.listVendorPayments(
        { search: search || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canRead,
  });

  const columns: Column<VendorPaymentDto>[] = [
    { key: 'number', header: t('purchasing.vendorPayments.columns.number'), render: (p) => <span className="doc-number">{p.number}</span> },
    { key: 'billNumber', header: t('purchasing.vendorPayments.columns.bill'), render: (p) => <span className="doc-number">{p.billNumber}</span> },
    { key: 'supplierName', header: t('purchasing.bills.columns.supplier') },
    { key: 'paymentDate', header: t('purchasing.vendorPayments.columns.date') },
    { key: 'method', header: t('purchasing.vendorPayments.columns.method') },
    {
      key: 'amount',
      header: t('purchasing.vendorPayments.columns.amount'),
      numeric: true,
      render: (p) => formatMoneyLocalized(p.amount, currency, 2),
    },
  ];

  if (!canRead) return <p>{t('purchasing.bills.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="vpay-search"
          label={t('purchasing.vendorPayments.searchLabel')}
          placeholder={t('purchasing.vendorPayments.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {query.isPending ? (
        <Skeleton label={t('purchasing.vendorPayments.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('purchasing.vendorPayments.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('purchasing.vendorPayments.emptyTitle')}
          description={t('purchasing.vendorPayments.emptyDescription')}
        />
      ) : (
        <DataTable<VendorPaymentDto>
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
