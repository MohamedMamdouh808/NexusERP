import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Plus } from 'lucide-react';
import {
  CRM_PERMISSIONS,
  CRM_STAGES,
  type CrmLeadDto,
  type CrmStage,
} from '@nexuserp/shared';

import { PageHeader } from '../../components/shell/page-header';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Input,
  Select,
  ToastStack,
  useToasts,
} from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { hasPermission, useSession } from '../../services/auth-session';
import { listWarehouses, type InventoryWarehouse } from '../../services/inventory-client';
import { convertCrmLead, createCrmLead, listCrmLeads, updateCrmLeadStage } from '../../services/crm-client';

const STAGE_TONE: Record<CrmStage, 'info' | 'warning' | 'success' | 'destructive'> = {
  NEW: 'info',
  QUALIFIED: 'info',
  PROPOSAL: 'warning',
  WON: 'success',
  LOST: 'destructive',
};

export function CrmPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const session = useSession();
  const { toasts, push, dismiss } = useToasts();
  const currency = useOrganizationCurrency() ?? 'USD';
  const canWrite = hasPermission(session, CRM_PERMISSIONS.write);

  const [leads, setLeads] = useState<CrmLeadDto[]>([]);
  const [warehouses, setWarehouses] = useState<InventoryWarehouse[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [convertLead, setConvertLead] = useState<CrmLeadDto | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [expectedValue, setExpectedValue] = useState('0.00');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(async () => {
    const [lRes, wRes] = await Promise.all([listCrmLeads(), listWarehouses()]);
    if (lRes.ok) setLeads([...lRes.data.items]);
    if (wRes.ok) {
      const active = wRes.data.items.filter((w) => w.isActive);
      setWarehouses(active);
      setWarehouseId((prev) => prev || active[0]?.id || '');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const byStage = useMemo(() => {
    const map = new Map<CrmStage, CrmLeadDto[]>();
    for (const s of CRM_STAGES) map.set(s, []);
    for (const lead of leads) {
      map.get(lead.stage)?.push(lead);
    }
    return map;
  }, [leads]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !contactName.trim()) return;
    setSaving(true);
    const res = await createCrmLead({
      title: title.trim(),
      companyName: companyName.trim(),
      contactName: contactName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      stage: 'NEW',
      expectedValue: expectedValue.trim() || '0.00',
      expectedCloseDate: expectedCloseDate.trim() || null,
      notes: notes.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setLeads((prev) => [res.data, ...prev]);
    setCreateOpen(false);
    setTitle('');
    setCompanyName('');
    setContactName('');
    setEmail('');
    setPhone('');
    setExpectedValue('0.00');
    setExpectedCloseDate('');
    setNotes('');
  }

  async function handleStageMove(lead: CrmLeadDto, nextStage: CrmStage) {
    if (lead.stage === nextStage) return;
    const res = await updateCrmLeadStage(lead.id, { stage: nextStage, version: lead.version });
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setLeads((prev) => prev.map((item) => (item.id === lead.id ? res.data : item)));
  }

  async function handleConvert() {
    if (!convertLead || !warehouseId) return;
    setSaving(true);
    const res = await convertCrmLead(convertLead.id, {
      warehouseId,
      version: convertLead.version,
    });
    setSaving(false);
    if (!res.ok) {
      push('failure', res.failure.message);
      return;
    }
    setLeads((prev) => prev.map((item) => (item.id === convertLead.id ? res.data.lead : item)));
    push('success', t('contacts.crm.convertSuccess', { number: res.data.quotationNumber }));
    const quoteId = res.data.quotationId;
    setConvertLead(null);
    navigate(`/sales/quotes/${quoteId}`);
  }

  return (
    <section className="wave3-page" aria-label={t('contacts.crm.title')}>
      <ToastStack toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        title={t('contacts.crm.title')}
        description={t('contacts.crm.description')}
        primaryAction={
          canWrite ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>{t('contacts.crm.newLead')}</span>
            </Button>
          ) : undefined
        }
      />

      <div className="crm-pipeline-grid">
        {CRM_STAGES.map((stage) => {
          const items = byStage.get(stage) ?? [];
          const stageSum = items.reduce((acc, item) => acc + Number(item.expectedValue), 0);
          return (
            <Card key={stage} className="crm-stage-col">
              <div className="crm-stage-header">
                <div className="crm-stage-header__title">
                  <Badge tone={STAGE_TONE[stage]}>{t(`contacts.crm.stages.${stage}`)}</Badge>
                  <span className="pos-muted">{items.length}</span>
                </div>
                <strong className="numeric-cell crm-stage-header__sum">
                  {formatMoneyLocalized(stageSum.toFixed(2), currency)}
                </strong>
              </div>

              {items.length === 0 ? (
                <p className="pos-muted">{t('contacts.crm.empty')}</p>
              ) : (
                <div className="crm-card-list">
                  {items.map((lead) => (
                    <article key={lead.id} className="crm-lead-card">
                      <div className="crm-lead-card__top">
                        <span className="pos-muted">{lead.number}</span>
                        <strong className="numeric-cell">
                          {formatMoneyLocalized(lead.expectedValue, currency)}
                        </strong>
                      </div>
                      <h3 className="crm-lead-card__title">{lead.title}</h3>
                      <p className="pos-muted">
                        {lead.companyName ? `${lead.companyName} · ` : ''}
                        {lead.contactName}
                      </p>

                      {canWrite && (
                        <div className="crm-lead-card__actions">
                          <select
                            className="crm-stage-select"
                            aria-label={`${t('contacts.crm.moveTo')} ${lead.title}`}
                            value={lead.stage}
                            onChange={(e) => void handleStageMove(lead, e.target.value as CrmStage)}
                          >
                            {CRM_STAGES.map((s) => (
                              <option key={s} value={s}>
                                {t(`contacts.crm.stages.${s}`)}
                              </option>
                            ))}
                          </select>

                          {lead.convertedQuotationId ? (
                            <Button
                              variant="default"
                              onClick={() => navigate(`/sales/quotes/${lead.convertedQuotationId}`)}
                            >
                              {t('contacts.crm.converted')}
                            </Button>
                          ) : (
                            <Button variant="secondary" onClick={() => setConvertLead(lead)}>
                              <ArrowRight size={14} aria-hidden="true" />
                              <span>{t('contacts.crm.convert')}</span>
                            </Button>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </Card>
          );
        })}
      </div>

      <Dialog
        open={createOpen}
        title={t('contacts.crm.newLead')}
        onClose={() => setCreateOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.actions.cancel')}
            </Button>
            <Button variant="primary" disabled={saving || !title.trim() || !contactName.trim()} onClick={(e) => void handleCreate(e)}>
              {t('contacts.crm.saveLead')}
            </Button>
          </>
        }
      >
        <form className="wave3-form" onSubmit={(e) => void handleCreate(e)}>
          <Input id="crm-title" label={t('contacts.crm.fields.title')} required value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input id="crm-company" label={t('contacts.crm.fields.companyName')} value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
          <Input id="crm-contact" label={t('contacts.crm.fields.contactName')} required value={contactName} onChange={(e) => setContactName(e.target.value)} />
          <Input id="crm-email" label={t('contacts.crm.fields.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input id="crm-phone" label={t('contacts.crm.fields.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input id="crm-value" label={t('contacts.crm.fields.expectedValue')} value={expectedValue} onChange={(e) => setExpectedValue(e.target.value)} />
          <Input id="crm-close" type="date" label={t('contacts.crm.fields.expectedCloseDate')} value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} />
          <Input id="crm-notes" label={t('contacts.crm.fields.notes')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </form>
      </Dialog>

      <Dialog
        open={convertLead !== null}
        title={t('contacts.crm.convertTitle')}
        onClose={() => setConvertLead(null)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setConvertLead(null)}>
              {t('common.actions.cancel')}
            </Button>
            <Button variant="primary" disabled={saving || !warehouseId} onClick={() => void handleConvert()}>
              {saving ? t('contacts.crm.converting') : t('contacts.crm.convert')}
            </Button>
          </>
        }
      >
        <div className="wave3-form">
          <p>{convertLead?.title} — {convertLead?.contactName}</p>
          <Select
            id="crm-convert-warehouse"
            label={t('contacts.crm.fields.warehouse')}
            value={warehouseId}
            options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
            onChange={(e) => setWarehouseId(e.target.value)}
          />
        </div>
      </Dialog>
    </section>
  );
}
