import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TAX_PERMISSIONS, type TaxRateDto } from '@nexuserp/shared';

import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  type ToastTone,
} from '../../components/ui';
import { hasPermission, useSession } from '../../services/auth-session';
import {
  useCreateTaxRate,
  useTaxRates,
  useToggleTaxRate,
  useUpdateTaxRate,
} from '../taxes/use-taxes';

interface TaxFormState {
  code: string;
  name: string;
  rate: string;
  isDefault: boolean;
}

const EMPTY_FORM: TaxFormState = { code: '', name: '', rate: '', isDefault: false };
const RATE_PATTERN = /^\d+(\.\d{1,4})?$/;

export function TaxesCard({ onToast }: { onToast: (message: string, tone?: ToastTone) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const canRead = hasPermission(session, TAX_PERMISSIONS.read);
  const canManage = hasPermission(session, TAX_PERMISSIONS.manage);

  const taxesQuery = useTaxRates(false, canRead);
  const createMutation = useCreateTaxRate();
  const updateMutation = useUpdateTaxRate();
  const toggleMutation = useToggleTaxRate();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<TaxRateDto | null>(null);
  const [form, setForm] = useState<TaxFormState>(EMPTY_FORM);
  const [error, setError] = useState('');

  if (!canRead) return null;

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError('');
    setDialogOpen(true);
  }

  function openEdit(tax: TaxRateDto) {
    setEditing(tax);
    setForm({
      code: tax.code,
      name: tax.name,
      rate: tax.rate,
      isDefault: tax.isDefault,
    });
    setError('');
    setDialogOpen(true);
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const code = form.code.trim();
    const name = form.name.trim();
    const rate = form.rate.trim();
    if (!code || !name || !RATE_PATTERN.test(rate) || Number(rate) > 100) {
      setError(t('administration.taxes.validationError'));
      return;
    }
    setError('');
    if (editing) {
      updateMutation.mutate(
        { id: editing.id, input: { code, name, rate, isDefault: form.isDefault, version: editing.version } },
        {
          onSuccess: (saved) => {
            setDialogOpen(false);
            onToast(t('administration.taxes.updatedToast', { name: saved.name }));
          },
          onError: (err) => setError(err instanceof Error ? err.message : t('administration.taxes.saveError')),
        },
      );
    } else {
      createMutation.mutate(
        { code, name, rate, isDefault: form.isDefault },
        {
          onSuccess: (saved) => {
            setDialogOpen(false);
            onToast(t('administration.taxes.createdToast', { name: saved.name }));
          },
          onError: (err) => setError(err instanceof Error ? err.message : t('administration.taxes.saveError')),
        },
      );
    }
  }

  function handleToggle(tax: TaxRateDto) {
    toggleMutation.mutate(
      { id: tax.id, input: { isActive: !tax.isActive, version: tax.version } },
      {
        onSuccess: (saved) => {
          onToast(
            t(
              saved.isActive
                ? 'administration.taxes.activatedToast'
                : 'administration.taxes.deactivatedToast',
              { name: saved.name },
            ),
          );
        },
        onError: (err) => onToast(err instanceof Error ? err.message : t('administration.taxes.saveError'), 'failure'),
      },
    );
  }

  const busy = createMutation.isPending || updateMutation.isPending;

  return (
    <Card
      title={t('administration.taxes.title')}
      description={t('administration.taxes.description')}
    >
      <div className="wave1-card-actions">
        {canManage && (
          <Button type="button" variant="primary" onClick={openCreate}>
            {t('administration.taxes.addRate')}
          </Button>
        )}
      </div>

      {taxesQuery.isPending ? (
        <Skeleton label={t('administration.taxes.loading')} />
      ) : taxesQuery.isError ? (
        <ErrorState
          message={t('administration.taxes.loadError')}
          onRetry={() => void taxesQuery.refetch()}
        />
      ) : (taxesQuery.data ?? []).length === 0 ? (
        <EmptyState
          title={t('administration.taxes.emptyTitle')}
          description={t('administration.taxes.emptyDescription')}
          actionLabel={canManage ? t('administration.taxes.addRate') : undefined}
          onAction={canManage ? openCreate : undefined}
        />
      ) : (
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('administration.taxes.columns.code')}</th>
                <th>{t('administration.taxes.columns.name')}</th>
                <th className="numeric-cell">{t('administration.taxes.columns.rate')}</th>
                <th>{t('administration.taxes.columns.status')}</th>
                {canManage && <th>{t('administration.taxes.columns.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {(taxesQuery.data ?? []).map((tax) => (
                <tr key={tax.id}>
                  <td>
                    <span className="doc-number">{tax.code}</span>
                    {tax.isDefault && (
                      <>
                        {' '}
                        <Badge tone="info" decorative>{t('administration.taxes.defaultBadge')}</Badge>
                      </>
                    )}
                  </td>
                  <td>{tax.name}</td>
                  <td className="numeric-cell qty">{tax.rate}%</td>
                  <td>
                    <Badge tone={tax.isActive ? 'success' : 'neutral'} decorative>
                      {t(
                        tax.isActive
                          ? 'administration.taxes.active'
                          : 'administration.taxes.inactive',
                      )}
                    </Badge>
                  </td>
                  {canManage && (
                    <td>
                      <div className="wave1-row-actions">
                        <Button type="button" onClick={() => openEdit(tax)}>
                          {t('common.actions.edit')}
                        </Button>
                        <Button
                          type="button"
                          disabled={toggleMutation.isPending}
                          onClick={() => handleToggle(tax)}
                        >
                          {t(
                            tax.isActive
                              ? 'administration.taxes.deactivate'
                              : 'administration.taxes.activate',
                          )}
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={t(editing ? 'administration.taxes.editTitle' : 'administration.taxes.createTitle')}
        actions={
          <>
            <Button type="button" onClick={() => setDialogOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button type="submit" form="tax-rate-form" variant="primary" loading={busy} disabled={busy}>
              {t('common.actions.save')}
            </Button>
          </>
        }
      >
        <form id="tax-rate-form" onSubmit={handleSave} className="wave1-form" noValidate>
          <Input
            id="tax-code"
            label={t('administration.taxes.fields.code')}
            placeholder="VAT14"
            value={form.code}
            onChange={(e) => setForm((prev) => ({ ...prev, code: e.target.value }))}
            required
          />
          <Input
            id="tax-name"
            label={t('administration.taxes.fields.name')}
            placeholder="VAT 14%"
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            required
          />
          <Input
            id="tax-rate"
            label={t('administration.taxes.fields.rate')}
            placeholder="14"
            value={form.rate}
            onChange={(e) => setForm((prev) => ({ ...prev, rate: e.target.value }))}
            helpText={t('administration.taxes.fields.rateHelp')}
            required
          />
          <label className="wave1-checkbox">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
            />
            <span>{t('administration.taxes.fields.isDefault')}</span>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </Dialog>
    </Card>
  );
}
