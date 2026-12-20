import { useTranslation } from 'react-i18next';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CREDIT_NOTE_PERMISSIONS,
  INVOICING_PERMISSIONS,
  PAYMENT_PERMISSIONS,
  buildInvoiceQrPayload,
} from '@nexuserp/shared';
import { PageHeader } from '../../components/shell/page-header';
import { EinvoicingCard } from './einvoicing-card';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Dialog,
  ErrorState,
  Input,
  Skeleton,
  Textarea,
  ToastStack,
  useToasts,
} from '../../components/ui';
import type { Column, ToastTone } from '../../components/ui';
import { formatMoneyLocalized, useOrganizationCurrency } from '../../lib/i18n-format';
import { hasPermission, useSession } from '../../services/auth-session';
import type { InvoiceLine } from '../../services/catalog-service';
import {
  useInvoice,
  useIssueInvoice,
  useUpdateInvoiceDueDate,
  useVoidInvoice,
} from './use-invoicing';
import { describeFailure, isUnknownOutcome } from './errors';
import { OverdueMarker } from './overdue-marker';
import { DocumentTrail } from '../../components/ui/document-trail';
import { BarcodeSvg, QrCodeSvg } from '../../components/codes';
import * as returnsClient from '../../services/returns-client';

const today = new Date().toISOString().slice(0, 10);
const newKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function InvoiceDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { t } = useTranslation();
  const currency = useOrganizationCurrency();
  const session = useSession();
  const canWrite = hasPermission(session, INVOICING_PERMISSIONS.write);
  const canIssue = hasPermission(session, INVOICING_PERMISSIONS.issue);
  const canVoid = hasPermission(session, INVOICING_PERMISSIONS.void);
  const canIssueCredit = hasPermission(session, CREDIT_NOTE_PERMISSIONS.issue);
  const canRecordPayment =
    hasPermission(session, PAYMENT_PERMISSIONS.record) &&
    hasPermission(session, INVOICING_PERMISSIONS.read);
  const qc = useQueryClient();
  const query = useInvoice(id);
  const issue = useIssueInvoice();
  const voidAction = useVoidInvoice();
  const updateDate = useUpdateInvoiceDueDate();
  const [issueOpen, setIssueOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditReason, setCreditReason] = useState('');
  const [creditQuantities, setCreditQuantities] = useState<Record<string, string>>({});
  const [creditError, setCreditError] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [voidKey, setVoidKey] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [dueDateError, setDueDateError] = useState('');
  const [dueDate, setDueDate] = useState('');
  const { toasts, push, dismiss } = useToasts();
  // An attempt whose outcome was never known keeps its key, so reopening the
  // dialog resumes the SAME attempt instead of risking a second document.
  const issueOutcomeUnknown = useRef(false);
  const voidOutcomeUnknown = useRef(false);
  const invoice = query.data;
  const invoiceId = invoice?.id;
  const invoiceDueDate = invoice?.dueDate;
  useEffect(() => {
    setDueDate(invoiceDueDate ?? '');
  }, [invoiceId, invoiceDueDate]);
  const noticeConsumed = useRef(false);
  useEffect(() => {
    const state = location.state;
    if (noticeConsumed.current || !state || typeof state !== 'object' || !('notice' in state)) {
      return;
    }
    noticeConsumed.current = true;
    push('success', String((state as { notice: unknown }).notice));
    navigate(location.pathname, { replace: true });
  }, [location.state, location.pathname, navigate, push]);
  // A list action arrives as ?action=issue|void. It is consumed once: after the
  // dialog opens the parameter is dropped, so a refetch cannot reopen it.
  const actionConsumed = useRef(false);
  useEffect(() => {
    if (!invoice || actionConsumed.current) return;
    const action = params.get('action');
    if (action !== 'issue' && action !== 'void') return;
    actionConsumed.current = true;
    navigate(location.pathname, { replace: true });
    if (action === 'issue' && invoice.status === 'DRAFT') {
      if (issueKey === '' || !issueOutcomeUnknown.current) setIssueKey(newKey());
      setError('');
      setIssueOpen(true);
    }
    if (action === 'void' && ['DRAFT', 'ISSUED'].includes(invoice.status)) {
      if (voidKey === '' || !voidOutcomeUnknown.current) setVoidKey(newKey());
      setReason('');
      setError('');
      setVoidOpen(true);
    }
  }, [params, invoice, issueKey, voidKey, location.pathname, navigate]);

  function openIssue() {
    if (issueKey === '' || !issueOutcomeUnknown.current) setIssueKey(newKey());
    setError('');
    setIssueOpen(true);
  }

  function openVoid() {
    if (voidKey === '' || !voidOutcomeUnknown.current) setVoidKey(newKey());
    setReason('');
    setError('');
    setVoidOpen(true);
  }

  function openCreditNote() {
    if (!invoice) return;
    const initial: Record<string, string> = {};
    for (const line of invoice.lines) {
      initial[line.productId] = line.quantity;
    }
    setCreditQuantities(initial);
    setCreditReason('');
    setCreditError('');
    setCreditOpen(true);
  }

  const creditMutation = useMutation({
    mutationFn: async () => {
      if (!invoice) throw new Error('Invoice missing');
      const selected = invoice.lines
        .map((line) => ({
          productId: line.productId,
          quantity: (creditQuantities[line.productId] ?? '').trim(),
          unitPrice: line.unitPrice,
          taxRateSnapshot: line.taxRateSnapshot ?? '0',
        }))
        .filter((line) => line.quantity !== '' && Number(line.quantity) > 0);
      const res = await returnsClient.createCreditNote({
        invoiceId: invoice.id,
        reason: creditReason.trim(),
        issueImmediately: true,
        lines: selected,
      });
      if (!res.ok) throw new Error(res.failure.message);
      return res.data;
    },
    onSuccess: (created) => {
      setCreditOpen(false);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      void qc.invalidateQueries({ queryKey: ['invoicing'] });
      push('success', t('invoicing.credits.issuedToast', { number: created.number }));
      void query.refetch();
    },
    onError: (err) => setCreditError(err instanceof Error ? err.message : t('invoicing.credits.issueError')),
  });

  if (query.isPending)
    return (
      <section className="invoice-detail" aria-label={t('invoicing.detail.ariaLabel')}>
        <PageHeader title={t('invoicing.detail.title')} />
        <Card title={t('invoicing.detail.title')}>
          <Skeleton label={t('invoicing.detail.loading')} />
        </Card>
      </section>
    );
  if (query.isError || !invoice)
    return (
      <section className="invoice-detail" aria-label={t('invoicing.detail.ariaLabel')}>
        <PageHeader title={t('invoicing.detail.title')} />
        <Card title={t('invoicing.detail.title')}>
          <ErrorState
            message={t('invoicing.detail.loadError')}
            onRetry={() => void query.refetch()}
          />
        </Card>
      </section>
    );

  const canPay = ['ISSUED', 'PARTIALLY_PAID'].includes(invoice.status);
  const statusLabel = t(`invoicing.status.${invoice.status}`);
  function toast(message: string, tone: ToastTone = 'success') {
    push(tone, message);
  }
  function issueFailed(failure: unknown) {
    issueOutcomeUnknown.current = isUnknownOutcome(failure);
    setError(
      describeFailure(failure, t('invoicing.detail.issueFailed'), (requestId) =>
        t('invoicing.requestId', { id: requestId }),
      ),
    );
  }
  function voidFailed(failure: unknown) {
    voidOutcomeUnknown.current = isUnknownOutcome(failure);
    setError(
      describeFailure(failure, t('invoicing.detail.voidFailed'), (requestId) =>
        t('invoicing.requestId', { id: requestId }),
      ),
    );
  }
  const lineColumns: Column<InvoiceLine>[] = [
    {
      key: 'productName',
      header: t('invoicing.detail.columns.product'),
      render: (line) => (
        <>
          <span className="doc-number">{line.productSku}</span> — {line.productName}
        </>
      ),
    },
    { key: 'quantity', header: t('invoicing.detail.columns.quantity'), numeric: true },
    {
      key: 'unitPrice',
      header: t('invoicing.detail.columns.unitPrice'),
      numeric: true,
      render: (line) => formatMoneyLocalized(line.unitPrice, currency, 4),
    },
    {
      key: 'lineTotal',
      header: t('invoicing.detail.columns.lineTotal'),
      numeric: true,
      render: (line) => formatMoneyLocalized(line.lineTotal, currency, 2),
    },
  ];
  return (
    <section className="invoice-detail" aria-label={t('invoicing.detail.ariaLabel')}>
      <PageHeader
        title={invoice.number ?? t('invoicing.detail.draftInvoice')}
        description={t('invoicing.detail.description')}
        primaryAction={
          <div className="invoice-header-actions">
            <Badge status={invoice.status}>{statusLabel}</Badge>
            <OverdueMarker dueDate={invoice.dueDate} balance={invoice.balance} />
            {invoice.status === 'DRAFT' && canIssue && (
              <Button variant="primary" onClick={openIssue}>
                {t('invoicing.detail.issue')}
              </Button>
            )}
            {canPay && canRecordPayment && (
              <Button
                variant="primary"
                onClick={() =>
                  navigate(
                    `/invoicing/payments/new?customer=${invoice.customerId}&invoice=${invoice.id}`,
                  )
                }
              >
                {t('invoicing.detail.recordPayment')}
              </Button>
            )}
            <Button onClick={() => window.print()}>{t('invoicing.detail.print')}</Button>
            <Button
              onClick={async () => {
                const response = await fetch(`/api/v1/invoices/${invoice.id}/pdf`, {
                  credentials: 'same-origin',
                  cache: 'no-store',
                });
                if (!response.ok) return;
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `invoice-${invoice.number ?? 'draft'}.pdf`;
                link.click();
                URL.revokeObjectURL(url);
              }}
            >
              Export PDF
            </Button>
            {['DRAFT', 'ISSUED'].includes(invoice.status) && canVoid && (
              <Button variant="secondary" className="button--danger-outline" onClick={openVoid}>
                {t('invoicing.detail.void')}
              </Button>
            )}
            {['ISSUED', 'PARTIALLY_PAID', 'PAID'].includes(invoice.status) && canIssueCredit && (
              <Button variant="secondary" onClick={openCreditNote}>
                {t('invoicing.credits.issueButton')}
              </Button>
            )}
          </div>
        }
      />
      <div className="print-only invoice-print-header" aria-hidden="true">
        <div className="invoice-print-header__title">{t('invoicing.detail.printHeader')}</div>
        <div className="invoice-print-header__label">{invoice.label}</div>
        <div className="invoice-print-header__meta">
          {t('invoicing.detail.printMeta', {
            number: invoice.number ?? t('invoicing.detail.draftInvoice'),
            status: statusLabel,
            issueDate: invoice.issueDate ?? t('invoicing.detail.notIssuedLower'),
          })}
        </div>
      </div>
      <Card title={t('invoicing.detail.cards.invoiceDetails')}>
        <div className="invoice-details-layout">
          <dl className="invoice-details-grid">
            <div>
              <dt>{t('invoicing.detail.fields.customer')}</dt>
              <dd>{invoice.customerName}</dd>
            </div>
            <div>
              <dt>{t('invoicing.detail.fields.salesOrder')}</dt>
              <dd>
                <Link to={`/sales/${invoice.orderId}`} className="doc-number">
                  {invoice.orderNumber}
                </Link>
              </dd>
            </div>
            <div>
              <dt>{t('invoicing.detail.fields.issueDate')}</dt>
              <dd>{invoice.issueDate ?? t('invoicing.detail.notIssued')}</dd>
            </div>
            <div>
              <dt>{t('invoicing.detail.fields.dueDate')}</dt>
              <dd>
                {invoice.status === 'DRAFT' && canWrite ? (
                  <div className="due-date-editor">
                    <Input
                      id="invoice-due-date"
                      label={t('invoicing.detail.fields.dueDate')}
                      type="date"
                      min={today}
                      value={dueDate}
                      onChange={(event) => setDueDate(event.target.value)}
                      error={dueDateError || undefined}
                    />
                    <Button
                      disabled={updateDate.isPending || dueDate === invoice.dueDate}
                      onClick={() =>
                        updateDate.mutate(
                          { id, dueDate: dueDate || null, version: invoice.version },
                          {
                            onSuccess: () => toast(t('invoicing.detail.dueDateUpdated')),
                            onError: (failure) =>
                              setDueDateError(
                                describeFailure(
                                  failure,
                                  t('invoicing.detail.dueDateError'),
                                  (requestId) => t('invoicing.requestId', { id: requestId }),
                                ),
                              ),
                          },
                        )
                      }
                    >
                      {t('invoicing.detail.saveDueDate')}
                    </Button>
                  </div>
                ) : (
                  invoice.dueDate
                )}
              </dd>
            </div>
          </dl>
          {invoice.number ? (
            <div className="invoice-codes-strip" aria-label={t('invoicing.codes.stripAria')}>
              <div className="invoice-codes-strip__barcode">
                <span className="invoice-codes-strip__caption">{t('invoicing.codes.documentCode')}</span>
                <BarcodeSvg
                  value={invoice.number}
                  height={40}
                  label={t('invoicing.codes.barcodeAria', { number: invoice.number })}
                />
              </div>
              <div className="invoice-codes-strip__qr">
                <QrCodeSvg
                  value={buildInvoiceQrPayload({
                    number: invoice.number,
                    total: invoice.total,
                    currencyCode: currency,
                    issueDate: invoice.issueDate,
                    dueDate: invoice.dueDate,
                  })}
                  size={88}
                  label={t('invoicing.codes.qrAria', { number: invoice.number })}
                />
                <span className="invoice-codes-strip__caption">{t('invoicing.codes.operationalQr')}</span>
              </div>
            </div>
          ) : (
            <p className="form-help-text no-print">{t('invoicing.codes.draftNotice')}</p>
          )}
        </div>
      </Card>
      <Card title={t('invoicing.detail.cards.lines')}>
        <DataTable<InvoiceLine>
          columns={lineColumns}
          data={invoice.lines}
          total={invoice.lines.length}
          page={1}
          pageSize={Math.max(invoice.lines.length, 1)}
          hidePager
        />
        <div className="invoice-totals">
          {((invoice.discountAmount && Number(invoice.discountAmount) > 0) ||
            (invoice.taxAmount && Number(invoice.taxAmount) > 0)) && (
            <>
              <span>{t('ui.lineItems.subtotal')}</span>
              <strong className="numeric-cell">
                {formatMoneyLocalized(invoice.subtotal ?? invoice.total, currency, 2)}
              </strong>
              {invoice.discountAmount && Number(invoice.discountAmount) > 0 && (
                <>
                  <span>{t('ui.lineItems.discount')}</span>
                  <strong className="numeric-cell">
                    -{formatMoneyLocalized(invoice.discountAmount, currency, 2)}
                  </strong>
                </>
              )}
              {invoice.taxAmount && Number(invoice.taxAmount) > 0 && (
                <>
                  <span>{t('ui.lineItems.tax')}</span>
                  <strong className="numeric-cell">
                    {formatMoneyLocalized(invoice.taxAmount, currency, 2)}
                  </strong>
                </>
              )}
            </>
          )}
          <span>{t('invoicing.detail.total')}</span>
          <strong className="numeric-cell">{formatMoneyLocalized(invoice.total, currency, 2)}</strong>
          <span>{t('invoicing.detail.paid')}</span>
          <strong className="numeric-cell">{formatMoneyLocalized(invoice.paid, currency, 2)}</strong>
          {invoice.credited && Number(invoice.credited) > 0 && (
            <>
              <span>{t('invoicing.credits.credited')}</span>
              <strong className="numeric-cell">
                -{formatMoneyLocalized(invoice.credited, currency, 2)}
              </strong>
            </>
          )}
          <span className="invoice-totals__balance-label">{t('invoicing.detail.balanceDue')}</span>
          <strong className="invoice-totals__balance-value numeric-cell">
            {formatMoneyLocalized(invoice.balance, currency, 2)}
          </strong>
        </div>
      </Card>
      <Card title={t('invoicing.detail.cards.paymentsApplied')}>
        {invoice.paymentsApplied.length === 0 ? (
          <p>{t('invoicing.detail.noPaymentsApplied')}</p>
        ) : (
          <div className="table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('invoicing.payment.columns.payment')}</th>
                  <th>{t('invoicing.payment.columns.date')}</th>
                  <th className="numeric-cell">{t('invoicing.payment.columns.amountAllocated')}</th>
                  <th>{t('invoicing.payment.columns.status')}</th>
                </tr>
              </thead>
              <tbody>
                {invoice.paymentsApplied.map((payment) => (
                  <tr key={payment.paymentId}>
                    <td>
                      <Link className="doc-number" to={`/invoicing/payments/${payment.paymentId}`}>
                        {payment.paymentNumber}
                      </Link>
                    </td>
                    <td>{payment.paymentDate}</td>
                    <td className="numeric-cell">
                      {formatMoneyLocalized(payment.amount, currency, 2)}
                    </td>
                    <td>
                      {payment.reversed
                        ? t('invoicing.detail.paymentStatus.REVERSED')
                        : t('invoicing.detail.paymentStatus.RECORDED')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <DocumentTrail
        recordType="Invoice"
        recordNumber={invoice.number}
        emptyMessage={
          invoice.status === 'DRAFT'
            ? t('invoicing.detail.documentTrailEmpty')
            : t('invoicing.detail.documentTrailEmptyIssued')
        }
      />
      {invoice.status === 'VOID' && (
        <Card title={t('invoicing.detail.cards.voidRecord')}>
          <p>{invoice.voidReason}</p>
          <p>{t('invoicing.detail.voidedOn', { date: invoice.voidedAt ?? '—' })}</p>
        </Card>
      )}
      {invoice.status !== 'DRAFT' && invoice.status !== 'VOID' && (
        <p className="invoice-permanent">{t('invoicing.detail.invoicePermanent')}</p>
      )}
      <ConfirmDialog
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        onConfirm={() =>
          issue.mutate(
            { id, idempotencyKey: issueKey },
            {
              onSuccess: (result) => {
                // The attempt ended with a definite answer: the next open is a
                // new attempt and gets a new key.
                issueOutcomeUnknown.current = false;
                setIssueKey('');
                setIssueOpen(false);
                toast(
                  t('invoicing.detail.issuedToast', {
                    number: result.number ?? t('invoicing.detail.draftInvoice'),
                  }),
                );
                void query.refetch();
              },
              onError: issueFailed,
            },
          )
        }
        title={t('invoicing.detail.issueTitle')}
        description={t('invoicing.detail.issueDescription')}
        actionLabel={t('invoicing.detail.issueActionLabel')}
        loading={issue.isPending}
        error={error}
      />
      <Dialog
        open={voidOpen}
        onClose={() => setVoidOpen(false)}
        title={t('invoicing.detail.voidTitle')}
        actions={
          <>
            <Button onClick={() => setVoidOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button
              variant="danger"
              disabled={voidAction.isPending}
              loading={voidAction.isPending}
              onClick={() => {
                if (!reason.trim()) {
                  setError(t('invoicing.detail.reasonRequired'));
                  return;
                }
                voidAction.mutate(
                  { id, reason, idempotencyKey: voidKey },
                  {
                    onSuccess: (result) => {
                      voidOutcomeUnknown.current = false;
                      setVoidKey('');
                      setVoidOpen(false);
                      toast(
                        t('invoicing.detail.voidToast', {
                          number: result.number ?? t('invoicing.detail.draftInvoice'),
                        }),
                      );
                      void query.refetch();
                    },
                    onError: voidFailed,
                  },
                );
              }}
            >
              {t('invoicing.detail.voidActionLabel')}
            </Button>
          </>
        }
      >
        <p>{t('invoicing.detail.voidDescription')}</p>
        <Textarea
          id="invoice-void-reason"
          label={t('invoicing.detail.voidReason')}
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          error={error}
        />
      </Dialog>
      <Dialog
        open={creditOpen}
        onClose={() => setCreditOpen(false)}
        title={t('invoicing.credits.issueTitle')}
        actions={
          <>
            <Button onClick={() => setCreditOpen(false)}>{t('common.actions.cancel')}</Button>
            <Button
              variant="primary"
              loading={creditMutation.isPending}
              disabled={creditMutation.isPending}
              onClick={() => {
                if (!creditReason.trim()) {
                  setCreditError(t('invoicing.detail.reasonRequired'));
                  return;
                }
                const hasAny = invoice.lines.some((l) => Number(creditQuantities[l.productId] ?? '0') > 0);
                if (!hasAny) {
                  setCreditError(t('invoicing.credits.atLeastOneLine'));
                  return;
                }
                setCreditError('');
                creditMutation.mutate();
              }}
            >
              {t('invoicing.credits.issueSubmit')}
            </Button>
          </>
        }
      >
        <div className="wave1-form">
          <p>{t('invoicing.credits.issueDescription')}</p>
          <Textarea
            id="cn-reason"
            label={t('invoicing.credits.columns.reason')}
            required
            value={creditReason}
            onChange={(e) => setCreditReason(e.target.value)}
          />
          <div className="wave1-line-list">
            {invoice.lines.map((line, idx) => (
              <div key={line.id} className="wave1-line-item">
                <span className="wave1-line-item__name">
                  <span className="doc-number">{line.productSku}</span> — {line.productName}
                </span>
                <Input
                  id={`cn-qty-${idx}`}
                  label={t('invoicing.credits.creditQty')}
                  helpText={t('sales.returns.fields.maxQty', { max: line.quantity })}
                  value={creditQuantities[line.productId] ?? ''}
                  onChange={(e) =>
                    setCreditQuantities((prev) => ({ ...prev, [line.productId]: e.target.value }))
                  }
                />
              </div>
            ))}
          </div>
          {creditError && <p className="form-error" role="alert">{creditError}</p>}
        </div>
      </Dialog>
      <EinvoicingCard invoiceId={invoice.id} />
      <ToastStack toasts={toasts} onDismiss={dismiss} />
    </section>
  );
}
