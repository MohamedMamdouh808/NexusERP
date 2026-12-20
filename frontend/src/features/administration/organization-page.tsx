import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';

import { PageHeader } from '../../components/shell/page-header';
import { ToastStack, useToasts } from '../../components/ui';
import type { ToastTone } from '../../components/ui';
import { ApprovalsCard } from './approvals-card';
import { EmailOutboxCard } from './email-outbox-card';
import { GeneralCard } from './general-card';
import { ModulesCard } from './modules-card';
import { TaxesCard } from './taxes-card';
import { CurrenciesCard, PortalLinksCard } from './wave4-settings-cards';

/**
 * Organization settings: General and Modules cards (P0-F002).
 *
 * All state comes from the server through the settings/module endpoints and the
 * session; the sample banner and sample service are gone. A save or toggle
 * refreshes the session in place so the top bar and navigation update at once.
 */
export function OrganizationPage() {
  const { t } = useTranslation();
  const location = useLocation();
  const { toasts, push, dismiss } = useToasts();

  const notice =
    location.state && typeof location.state === 'object' && 'notice' in location.state
      ? String((location.state as { notice: unknown }).notice)
      : '';

  function toast(message: string, tone: ToastTone = 'success') {
    push(tone, message);
  }

  return (
    <section className="organization-page" aria-label={t('administration.org.sectionAria')}>
      <PageHeader title={t('administration.org.title')} description={t('administration.org.description')} />
      {notice && <p className="settings-notice" role="status">{notice}</p>}
      <GeneralCard onToast={toast} />
      <ModulesCard onToast={toast} />
      <TaxesCard onToast={toast} />
      <CurrenciesCard onToast={toast} />
      <PortalLinksCard onToast={toast} />
      <ApprovalsCard onToast={toast} />
      <EmailOutboxCard onToast={toast} />
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
