import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  APPROVAL_PERMISSIONS,
  type ApprovalEntityType,
  type ApprovalMetric,
  type ApprovalRuleDto,
} from '@nexuserp/shared';

import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Select,
  Skeleton,
  type ToastTone,
} from '../../components/ui';
import * as approvalsClient from '../../services/approvals-client';
import { hasPermission, useSession } from '../../services/auth-session';

export function ApprovalsCard({ onToast }: { onToast: (message: string, tone?: ToastTone) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const canRead = hasPermission(session, APPROVAL_PERMISSIONS.read);
  const canManage = hasPermission(session, APPROVAL_PERMISSIONS.manage);

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [entityType, setEntityType] = useState<ApprovalEntityType>('SUPPLIER_BILL');
  const [metric, setMetric] = useState<ApprovalMetric>('TOTAL_AMOUNT');
  const [threshold, setThreshold] = useState('1000');
  const [approverRoleKey, setApproverRoleKey] = useState('administrator');
  const [error, setError] = useState('');

  const query = useQuery({
    queryKey: ['approvals', 'rules'],
    queryFn: async () => {
      const res = await approvalsClient.listApprovalRules();
      if (!res.ok) throw new Error(res.failure.message);
      return res.data.items;
    },
    enabled: canRead,
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await approvalsClient.upsertApprovalRule({
        name: name.trim(),
        entityType,
        metric,
        threshold: threshold.trim(),
        approverRoleKey: approverRoleKey.trim().toLowerCase(),
        isActive: true,
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['approvals'] });
      setOpen(false);
      onToast(t('administration.approvals.ruleSavedToast', { name: saved.name }));
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('administration.approvals.saveError')),
  });

  const toggleRule = useMutation({
    mutationFn: async (rule: ApprovalRuleDto) => {
      const res = await approvalsClient.upsertApprovalRule({
        id: rule.id,
        name: rule.name,
        entityType: rule.entityType,
        metric: rule.metric,
        threshold: rule.threshold,
        approverRoleKey: rule.approverRoleKey,
        isActive: !rule.isActive,
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['approvals'] }),
    onError: (err) => onToast(err instanceof Error ? err.message : t('administration.approvals.saveError'), 'failure'),
  });

  if (!canRead) return null;

  return (
    <Card
      title={t('administration.approvals.cardTitle')}
      description={t('administration.approvals.cardDescription')}
    >
      <div className="wave1-card-actions wave2-gap">
        <Link className="button" to="/approvals">
          {t('administration.approvals.openInbox')}
        </Link>
        {canManage && (
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setName('');
              setThreshold('1000');
              setError('');
              setOpen(true);
            }}
          >
            {t('administration.approvals.addRule')}
          </Button>
        )}
      </div>

      {query.isPending ? (
        <Skeleton label={t('administration.approvals.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('administration.approvals.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data ?? []).length === 0 ? (
        <EmptyState
          title={t('administration.approvals.rulesEmptyTitle')}
          description={t('administration.approvals.rulesEmptyDescription')}
          actionLabel={canManage ? t('administration.approvals.addRule') : undefined}
          onAction={canManage ? () => setOpen(true) : undefined}
        />
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('administration.approvals.columns.rule')}</th>
                <th>{t('administration.approvals.columns.type')}</th>
                <th className="numeric-cell">{t('administration.approvals.columns.threshold')}</th>
                <th>{t('administration.approvals.columns.status')}</th>
                {canManage && <th>{t('administration.approvals.columns.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {(query.data ?? []).map((rule) => (
                <tr key={rule.id}>
                  <td>{rule.name}</td>
                  <td>{rule.entityType}</td>
                  <td className="numeric-cell qty">{rule.threshold}</td>
                  <td>
                    <Badge tone={rule.isActive ? 'success' : 'neutral'} decorative>
                      {t(rule.isActive ? 'administration.taxes.active' : 'administration.taxes.inactive')}
                    </Badge>
                  </td>
                  {canManage && (
                    <td>
                      <Button type="button" disabled={toggleRule.isPending} onClick={() => toggleRule.mutate(rule)}>
                        {t(rule.isActive ? 'administration.taxes.deactivate' : 'administration.taxes.activate')}
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('administration.approvals.addRule')}
        actions={
          <>
            <Button type="button" onClick={() => setOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button
              type="button"
              variant="primary"
              loading={saveMutation.isPending}
              disabled={saveMutation.isPending}
              onClick={() => {
                if (!name.trim() || !/^\d+(\.\d{1,2})?$/.test(threshold.trim())) {
                  setError(t('administration.approvals.validationError'));
                  return;
                }
                setError('');
                saveMutation.mutate();
              }}
            >
              {t('common.actions.save')}
            </Button>
          </>
        }
      >
        <div className="wave1-form">
          <Input id="ar-name" label={t('administration.approvals.columns.rule')} value={name} onChange={(e) => setName(e.target.value)} required />
          <Select
            id="ar-entity"
            label={t('administration.approvals.columns.type')}
            value={entityType}
            onChange={(e) => setEntityType(e.target.value as ApprovalEntityType)}
            options={[
              { value: 'SUPPLIER_BILL', label: 'Supplier bill' },
              { value: 'EXPENSE', label: 'Expense' },
              { value: 'PURCHASE_ORDER', label: 'Purchase order' },
              { value: 'SALES_ORDER', label: 'Sales order' },
              { value: 'STOCK_ADJUSTMENT', label: 'Stock adjustment' },
            ]}
          />
          <Select
            id="ar-metric"
            label={t('administration.approvals.fields.metric')}
            value={metric}
            onChange={(e) => setMetric(e.target.value as ApprovalMetric)}
            options={[
              { value: 'TOTAL_AMOUNT', label: 'Total amount' },
              { value: 'DISCOUNT_PERCENT', label: 'Discount %' },
              { value: 'ABS_QUANTITY', label: 'Absolute quantity' },
            ]}
          />
          <Input id="ar-threshold" label={t('administration.approvals.columns.threshold')} value={threshold} onChange={(e) => setThreshold(e.target.value)} required />
          <Input id="ar-role" label={t('administration.approvals.fields.approverRole')} value={approverRoleKey} onChange={(e) => setApproverRoleKey(e.target.value)} required />
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      </Dialog>
    </Card>
  );
}
