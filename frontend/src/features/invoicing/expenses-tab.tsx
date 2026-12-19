import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  EXPENSE_PERMISSIONS,
  type ExpenseDto,
  type ExpensePaymentMethod,
} from '@nexuserp/shared';

import {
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
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { useDebouncedValue } from '../../lib/use-debounced-value';
import { hasPermission, useSession } from '../../services/auth-session';
import * as expensesClient from '../../services/expenses-client';

const PAGE_SIZE = 10;

export function ExpensesTab() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, EXPENSE_PERMISSIONS.read);
  const canWrite = hasPermission(session, EXPENSE_PERMISSIONS.write);

  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput);
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);

  const today = new Date().toISOString().slice(0, 10);
  const [createOpen, setCreateOpen] = useState(false);
  const [formCategory, setFormCategory] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [expenseDate, setExpenseDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [taxAmount, setTaxAmount] = useState('0.00');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  const categoriesQuery = useQuery({
    queryKey: ['expenses', 'categories'],
    queryFn: async () => {
      const res = await expensesClient.listExpenseCategories();
      if (!res.ok) throw new Error(res.failure.message);
      return res.data.items;
    },
    enabled: canRead,
  });

  const query = useQuery({
    queryKey: ['expenses', 'list', { search, categoryId, page }],
    queryFn: async ({ signal }) => {
      const res = await expensesClient.listExpenses(
        { search: search || undefined, categoryId: categoryId || undefined, page, pageSize: PAGE_SIZE },
        signal,
      );
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canRead,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['expenses'] });
    void qc.invalidateQueries({ queryKey: ['approvals'] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await expensesClient.createExpense({
        categoryId: formCategory,
        vendorName: vendorName.trim(),
        expenseDate,
        amount: amount.trim(),
        taxAmount: taxAmount.trim() || '0.00',
        paymentMethod,
        reference: reference.trim(),
        notes: notes.trim(),
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (created) => {
      invalidate();
      setCreateOpen(false);
      push('success', t('invoicing.expenses.createdToast', { number: created.number }));
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : t('invoicing.expenses.saveError')),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await expensesClient.deleteExpense(id);
      if (!res.ok) throw new Error(res.failure.message);
    },
    onSuccess: () => {
      invalidate();
      push('success', t('invoicing.expenses.deletedToast'));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('invoicing.expenses.saveError')),
  });

  const categories = categoriesQuery.data ?? [];

  function openCreate() {
    setFormCategory(categories[0]?.id ?? '');
    setVendorName('');
    setExpenseDate(today);
    setAmount('');
    setTaxAmount('0.00');
    setPaymentMethod('BANK_TRANSFER');
    setReference('');
    setNotes('');
    setFormError('');
    setCreateOpen(true);
  }

  const columns: Column<ExpenseDto>[] = [
    { key: 'number', header: t('invoicing.expenses.columns.number'), render: (e) => <span className="doc-number">{e.number}</span> },
    { key: 'expenseDate', header: t('invoicing.expenses.columns.date') },
    { key: 'categoryName', header: t('invoicing.expenses.columns.category') },
    { key: 'vendorName', header: t('invoicing.expenses.columns.vendor') },
    {
      key: 'total',
      header: t('invoicing.expenses.columns.total'),
      numeric: true,
      render: (e) => formatMoneyLocalized(e.total, currency, 2),
    },
    {
      key: 'actions',
      header: t('invoicing.expenses.columns.actions'),
      render: (e) =>
        canWrite ? (
          <Button type="button" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate(e.id)}>
            {t('common.actions.delete')}
          </Button>
        ) : null,
    },
  ];

  if (!canRead) return <p>{t('invoicing.expenses.noPermission')}</p>;

  return (
    <div className="wave1-tab">
      <div className="wave1-toolbar">
        <Input
          id="exp-search"
          label={t('invoicing.expenses.searchLabel')}
          placeholder={t('invoicing.expenses.searchPlaceholder')}
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
            setPage(1);
          }}
        />
        <Select
          id="exp-cat"
          label={t('invoicing.expenses.columns.category')}
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setPage(1);
          }}
          options={[
            { value: '', label: t('invoicing.expenses.allCategories') },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        {canWrite && (
          <div className="wave1-toolbar__cta">
            <Button type="button" variant="primary" onClick={openCreate}>
              {t('invoicing.expenses.newExpense')}
            </Button>
          </div>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('invoicing.expenses.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('invoicing.expenses.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('invoicing.expenses.emptyTitle')}
          description={t('invoicing.expenses.emptyDescription')}
          actionLabel={canWrite ? t('invoicing.expenses.newExpense') : undefined}
          onAction={canWrite ? openCreate : undefined}
        />
      ) : (
        <DataTable<ExpenseDto>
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
        title={t('invoicing.expenses.createTitle')}
        actions={
          <>
            <Button type="button" onClick={() => setCreateOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button
              type="button"
              variant="primary"
              loading={createMutation.isPending}
              disabled={createMutation.isPending}
              onClick={() => {
                if (!formCategory || !vendorName.trim() || !/^\d+(\.\d{1,2})?$/.test(amount.trim()) || Number(amount) <= 0) {
                  setFormError(t('invoicing.expenses.validationError'));
                  return;
                }
                setFormError('');
                createMutation.mutate();
              }}
            >
              {t('invoicing.expenses.createSubmit')}
            </Button>
          </>
        }
      >
        <div className="wave1-form">
          <Select
            id="exp-form-cat"
            label={t('invoicing.expenses.columns.category')}
            value={formCategory}
            onChange={(e) => setFormCategory(e.target.value)}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
            required
          />
          <Input id="exp-vendor" label={t('invoicing.expenses.columns.vendor')} value={vendorName} onChange={(e) => setVendorName(e.target.value)} required />
          <div className="wave2-two-col">
            <Input id="exp-date" type="date" label={t('invoicing.expenses.columns.date')} value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required />
            <Input id="exp-amount" label={t('invoicing.expenses.fields.amount')} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </div>
          <div className="wave2-two-col">
            <Input id="exp-tax" label={t('invoicing.expenses.fields.taxAmount')} value={taxAmount} onChange={(e) => setTaxAmount(e.target.value)} />
            <Select
              id="exp-method"
              label={t('purchasing.bills.fields.method')}
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              options={[
                { value: 'BANK_TRANSFER', label: t('invoicing.form.methodBankTransfer') },
                { value: 'CASH', label: t('invoicing.form.methodCash') },
                { value: 'CARD', label: t('invoicing.form.methodCard') },
                { value: 'OTHER', label: t('invoicing.form.methodOther') },
              ]}
            />
          </div>
          <Input id="exp-ref" label={t('purchasing.bills.fields.reference')} value={reference} onChange={(e) => setReference(e.target.value)} />
          <Textarea id="exp-notes" label={t('sales.form.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </div>
      </Dialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
