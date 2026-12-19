import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EMAIL_PERMISSIONS } from '@nexuserp/shared';

import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Textarea,
  type ToastTone,
} from '../../components/ui';
import { hasPermission, useSession } from '../../services/auth-session';
import * as emailClient from '../../services/email-client';

export function EmailOutboxCard({ onToast }: { onToast: (message: string, tone?: ToastTone) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const qc = useQueryClient();
  const canManage = hasPermission(session, EMAIL_PERMISSIONS.manage);

  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const query = useQuery({
    queryKey: ['email-outbox'],
    queryFn: async () => {
      const res = await emailClient.listEmailOutbox();
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    enabled: canManage,
  });

  const queueMutation = useMutation({
    mutationFn: async () => {
      const res = await emailClient.queueEmail({ to: to.trim(), subject: subject.trim(), text: text.trim(), template: 'manual' });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['email-outbox'] });
      setOpen(false);
      onToast(t('administration.email.queuedToast'));
    },
    onError: (err) => setError(err instanceof Error ? err.message : t('administration.email.error')),
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const res = await emailClient.dispatchPendingEmails();
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['email-outbox'] });
      onToast(
        res.providerConfigured
          ? t('administration.email.dispatchedToast', { sent: res.sent, failed: res.failed })
          : t('administration.email.notConfiguredToast'),
        res.providerConfigured ? 'success' : 'failure',
      );
    },
    onError: (err) => onToast(err instanceof Error ? err.message : t('administration.email.error'), 'failure'),
  });

  if (!canManage) return null;

  return (
    <Card
      title={t('administration.email.title')}
      description={t('administration.email.description')}
    >
      <div className="wave1-card-actions wave2-gap">
        {query.data && (
          <Badge tone={query.data.providerConfigured ? 'success' : 'neutral'} decorative>
            {query.data.providerName}
          </Badge>
        )}
        <Button type="button" onClick={() => { setTo(''); setSubject(''); setText(''); setError(''); setOpen(true); }}>
          {t('administration.email.queueButton')}
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={dispatchMutation.isPending}
          disabled={dispatchMutation.isPending}
          onClick={() => dispatchMutation.mutate()}
        >
          {t('administration.email.dispatchButton')}
        </Button>
      </div>

      {query.isPending ? (
        <Skeleton label={t('administration.email.loading')} />
      ) : query.isError ? (
        <ErrorState message={t('administration.email.loadError')} onRetry={() => void query.refetch()} />
      ) : (query.data?.items ?? []).length === 0 ? (
        <EmptyState
          title={t('administration.email.emptyTitle')}
          description={t('administration.email.emptyDescription')}
        />
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('administration.email.columns.to')}</th>
                <th>{t('administration.email.columns.subject')}</th>
                <th>{t('administration.email.columns.status')}</th>
                <th>{t('administration.email.columns.created')}</th>
              </tr>
            </thead>
            <tbody>
              {(query.data?.items ?? []).slice(0, 15).map((item) => (
                <tr key={item.id}>
                  <td>{item.to}</td>
                  <td>{item.subject}</td>
                  <td>
                    <Badge tone={item.status === 'SENT' ? 'success' : item.status === 'FAILED' ? 'destructive' : 'warning'} decorative>
                      {item.status}
                    </Badge>
                  </td>
                  <td>{new Date(item.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('administration.email.queueButton')}
        actions={
          <>
            <Button type="button" onClick={() => setOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button
              type="button"
              variant="primary"
              loading={queueMutation.isPending}
              disabled={queueMutation.isPending}
              onClick={() => {
                if (!to.trim() || !subject.trim() || !text.trim()) {
                  setError(t('administration.email.validationError'));
                  return;
                }
                setError('');
                queueMutation.mutate();
              }}
            >
              {t('administration.email.queueSubmit')}
            </Button>
          </>
        }
      >
        <div className="wave1-form">
          <Input id="em-to" label={t('administration.email.columns.to')} type="email" value={to} onChange={(e) => setTo(e.target.value)} required />
          <Input id="em-subject" label={t('administration.email.columns.subject')} value={subject} onChange={(e) => setSubject(e.target.value)} required />
          <Textarea id="em-text" label={t('administration.email.fields.body')} value={text} onChange={(e) => setText(e.target.value)} rows={4} required />
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      </Dialog>
    </Card>
  );
}
