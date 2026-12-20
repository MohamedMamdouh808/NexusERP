import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import {
  CURRENCY_PERMISSIONS,
  PORTAL_PERMISSIONS,
  type ExchangeRateDto,
  type PortalTokenDto,
} from '@nexuserp/shared';

import { Badge, Button, Card, Input, Select } from '../../components/ui';
import type { ToastTone } from '../../components/ui';
import { hasPermission, useSession } from '../../services/auth-session';
import { listContacts, type Contact } from '../../services/contacts-client';
import {
  createPortalToken,
  listExchangeRates,
  listPortalTokens,
  removeExchangeRate,
  revokePortalToken,
  upsertExchangeRate,
} from '../../services/wave4-client';

export function CurrenciesCard({ onToast }: { onToast: (msg: string, tone?: ToastTone) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const canManage = hasPermission(session, CURRENCY_PERMISSIONS.manage);
  const canRead = hasPermission(session, CURRENCY_PERMISSIONS.read);

  const [rates, setRates] = useState<ExchangeRateDto[]>([]);
  const [code, setCode] = useState('USD');
  const [rate, setRate] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const load = useCallback(async () => {
    if (!canRead) return;
    const res = await listExchangeRates();
    if (res.ok) setRates([...res.data.items]);
  }, [canRead]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!rate.trim()) return;
    const res = await upsertExchangeRate({ currencyCode: code.trim().toUpperCase(), rateToBase: rate.trim(), effectiveDate: date });
    if (!res.ok) {
      onToast(res.failure.message, 'failure');
      return;
    }
    setRate('');
    onToast(t('administration.fx.saved'), 'success');
    await load();
  }

  return (
    <Card title={t('administration.fx.title')}>
      <p className="pos-muted">{t('administration.fx.description')}</p>
      {canManage && (
        <form className="wave4-inline-form" onSubmit={(e) => void handleSave(e)}>
          <Input id="fx-code" label={t('administration.fx.currency')} value={code} onChange={(e) => setCode(e.target.value)} />
          <Input id="fx-rate" label={t('administration.fx.rate')} placeholder="50.25" value={rate} onChange={(e) => setRate(e.target.value)} />
          <Input id="fx-date" type="date" label={t('administration.fx.date')} value={date} onChange={(e) => setDate(e.target.value)} />
          <Button variant="primary" type="submit" disabled={!rate.trim()}>{t('common.actions.save')}</Button>
        </form>
      )}
      {rates.length === 0 ? (
        <p className="pos-muted">{t('administration.fx.empty')}</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('administration.fx.currency')}</th>
                <th className="numeric-cell">{t('administration.fx.rate')}</th>
                <th>{t('administration.fx.date')}</th>
                {canManage && <th>{t('common.actions.delete')}</th>}
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.currencyCode}</strong></td>
                  <td className="numeric-cell">{r.rateToBase}</td>
                  <td>{r.effectiveDate}</td>
                  {canManage && (
                    <td>
                      <Button variant="default" onClick={() => void removeExchangeRate(r.id).then(() => load())}>
                        <Trash2 size={14} aria-hidden="true" />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function PortalLinksCard({ onToast }: { onToast: (msg: string, tone?: ToastTone) => void }) {
  const { t } = useTranslation();
  const session = useSession();
  const canManage = hasPermission(session, PORTAL_PERMISSIONS.manage);

  const [tokens, setTokens] = useState<PortalTokenDto[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactId, setContactId] = useState('');
  const [label, setLabel] = useState('Customer portal link');
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canManage) return;
    const [tRes, cRes] = await Promise.all([
      listPortalTokens(),
      listContacts({ role: 'customer', status: 'active', page: 1, pageSize: 100 }),
    ]);
    if (tRes.ok) setTokens([...tRes.data.items]);
    if (cRes.ok) {
      setContacts([...cRes.data.items]);
      setContactId((prev) => prev || cRes.data.items[0]?.id || '');
    }
  }, [canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canManage) return null;

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!contactId) return;
    const res = await createPortalToken({ contactId, label: label.trim() || 'Customer portal link', expiresInDays: 30 });
    if (!res.ok) {
      onToast(res.failure.message, 'failure');
      return;
    }
    const url = `${window.location.origin}${res.data.portalPath}`;
    setCreatedUrl(url);
    onToast(t('administration.portal.created'), 'success');
    await load();
  }

  return (
    <Card title={t('administration.portal.title')}>
      <p className="pos-muted">{t('administration.portal.description')}</p>
      <form className="wave4-inline-form" onSubmit={(e) => void handleGenerate(e)}>
        <Select id="portal-contact" label={t('administration.portal.contact')} value={contactId} options={contacts.map((c) => ({ value: c.id, label: c.name }))} onChange={(e) => setContactId(e.target.value)} />
        <Input id="portal-label" label={t('administration.portal.label')} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button variant="primary" type="submit" disabled={!contactId}>{t('administration.portal.generate')}</Button>
      </form>

      {createdUrl && (
        <div className="pos-change-banner" role="status">
          <span>{t('administration.portal.copyHint')}</span>
          <a className="breadcrumb__link" href={createdUrl} target="_blank" rel="noreferrer">{createdUrl}</a>
        </div>
      )}

      {tokens.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('administration.portal.contact')}</th>
                <th>{t('administration.portal.label')}</th>
                <th>{t('administration.portal.expires')}</th>
                <th>{t('common.status.active')}</th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((tok) => (
                <tr key={tok.id}>
                  <td>{tok.contactName}</td>
                  <td>{tok.label}</td>
                  <td>{tok.expiresAt.slice(0, 10)}</td>
                  <td>
                    {tok.revokedAt ? (
                      <Badge tone="destructive">{t('administration.portal.revoked')}</Badge>
                    ) : (
                      <Button variant="secondary" onClick={() => void revokePortalToken(tok.id).then(() => load())}>
                        {t('administration.portal.revoke')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
