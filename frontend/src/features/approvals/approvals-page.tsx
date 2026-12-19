import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  APPROVAL_PERMISSIONS,
  type ApprovalRequestDto,
  type ApprovalStatus,
} from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Select,
  Skeleton,
  Textarea,
  ToastStack,
  useToasts,
  type Column,
  type StatusTone,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import * as approvalsClient from '../../services/approvals-client';
import { hasPermission, useSession } from '../../services/auth-session';

const STATUS_TONES: Record<ApprovalStatus, StatusTone> = {
  PENDING: 'warning',
  APPROVED: 'success',
  REJECTED: 'destructive',
};

export function ApprovalsPage() {
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const qc = useQueryClient();
  const { toasts, push, dismiss } = useToasts();

  const canRead = hasPermission(session, APPROVAL_PERMISSIONS.read);
  const canManage = hasPermission(session, APPROVAL_PERMISSIONS.manage);

  const [status, setStatus] = useState<ApprovalStatus | ''>('PENDING');
  const [page, setPage] = useState(1);
  const [deciding, setDeciding] = useState<{ row: ApprovalRequestDto; decision: 'APPROVED' | 'REJECTED' } | null>(null);
  const [note, setNote] = useState('');

  const query = useQuery({
    queryKey: ['approvals', 'requests', { status, page }],
    queryFn: async () => {
      const res = await approvalsClient.listApprovalRequests(status, page, 15);
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canRead,
  });

  const decideMutation = useMutation({
    mutationFn: async () => {
      if (!deciding) throw new Error('No request selected');
      const res = await approvalsClient.decideApprovalRequest(deciding.row.id, {
        decision: deciding.decision,
        note: note.trim(),
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: ['approvals'] });
      setDeciding(null);
      setNote('');
      push('success', t('administration.approvals.decidedToast', { number: updated.entityNumber, status: updated.status }));
    },
    onError: (err) => push('failure', err instanceof Error ? err.message : t('administration.approvals.saveError')),
  });

  const columns: Column<ApprovalRequestDto>[] = [
    { key: 'entityNumber', header: t('administration.approvals.columns.document'), render: (r) => <span className="doc-number">{r.entityNumber}</span> },
    { key: 'entityType', header: t('administration.approvals.columns.type') },
    { key: 'ruleName', header: t('administration.approvals.columns.rule') },
    {
      key: 'requestedAmount',
      header: t('administration.approvals.columns.amount'),
      numeric: true,
      render: (r) => formatMoneyLocalized(r.requestedAmount, currency, 2),
    },
    { key: 'requestedByEmail', header: t('administration.approvals.columns.requester') },
    {
      key: 'status',
      header: t('administration.approvals.columns.status'),
      render: (r) => <Badge tone={STATUS_TONES[r.status]} decorative>{t(`administration.approvals.status.${r.status}`)}</Badge>,
    },
    {
      key: 'actions',
      header: t('administration.approvals.columns.actions'),
      render: (row) =>
        canManage && row.status === 'PENDING' ? (
          <div className="wave1-row-actions">
            <Button type="button" variant="primary" onClick={() => { setNote(''); setDeciding({ row, decision: 'APPROVED' }); }}>
              {t('administration.approvals.approve')}
            </Button>
            <Button type="button" onClick={() => { setNote(''); setDeciding({ row, decision: 'REJECTED' }); }}>
              {t('administration.approvals.reject')}
            </Button>
          </div>
        ) : row.decisionNote || '—',
    },
  ];

  return (
    <section className="organization-page" aria-label={t('administration.approvals.inboxTitle')}>
      <PageHeader
        title={t('administration.approvals.inboxTitle')}
        description={t('administration.approvals.inboxDescription')}
      />
      <Card>
        <div className="wave1-toolbar">
          <Select
            id="approvals-status"
            label={t('administration.approvals.columns.status')}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ApprovalStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: t('administration.approvals.allStatuses') },
              { value: 'PENDING', label: t('administration.approvals.status.PENDING') },
              { value: 'APPROVED', label: t('administration.approvals.status.APPROVED') },
              { value: 'REJECTED', label: t('administration.approvals.status.REJECTED') },
            ]}
          />
        </div>
        {!canRead ? (
          <p>{t('administration.approvals.noPermission')}</p>
        ) : query.isPending ? (
          <Skeleton label={t('administration.approvals.loading')} />
        ) : query.isError ? (
          <ErrorState message={t('administration.approvals.loadError')} onRetry={() => void query.refetch()} />
        ) : (query.data?.items ?? []).length === 0 ? (
          <EmptyState
            title={t('administration.approvals.emptyTitle')}
            description={t('administration.approvals.emptyDescription')}
          />
        ) : (
          <DataTable<ApprovalRequestDto>
            columns={columns}
            data={query.data?.items ?? []}
            total={query.data?.total ?? 0}
            page={page}
            pageSize={15}
            onPageChange={setPage}
          />
        )}
      </Card>

      <Dialog
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        title={
          deciding
            ? t(
                deciding.decision === 'APPROVED'
                  ? 'administration.approvals.approveTitle'
                  : 'administration.approvals.rejectTitle',
                { number: deciding.row.entityNumber },
              )
            : ''
        }
        actions={
          <>
            <Button type="button" onClick={() => setDeciding(null)}>{t('common.actions.cancel')}</Button>
            <Button
              type="button"
              variant={deciding?.decision === 'REJECTED' ? 'danger' : 'primary'}
              loading={decideMutation.isPending}
              disabled={decideMutation.isPending}
              onClick={() => decideMutation.mutate()}
            >
              {t(deciding?.decision === 'REJECTED' ? 'administration.approvals.reject' : 'administration.approvals.approve')}
            </Button>
          </>
        }
      >
        <Textarea
          id="approval-note"
          label={t('administration.approvals.decisionNote')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
        />
      </Dialog>

      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
