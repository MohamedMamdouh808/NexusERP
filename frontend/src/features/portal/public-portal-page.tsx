import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { PublicPortalViewDto } from '@nexuserp/shared';

import { Badge, Button, Card } from '../../components/ui';
import { acceptPublicPortalQuote, getPublicPortalView } from '../../services/wave4-client';

export function PublicPortalPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicPortalViewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    const res = await getPublicPortalView(token);
    if (res.ok) {
      setData(res.data);
      setError(null);
    } else {
      setError(res.failure.message);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAcceptQuote(quoteId: string) {
    if (!token) return;
    setBusyId(quoteId);
    const res = await acceptPublicPortalQuote(token, quoteId);
    setBusyId(null);
    if (res.ok) await load();
  }

  return (
    <main className="portal-shell">
      {error && (
        <Card title="Portal unavailable">
          <p className="pos-error" role="alert">{error}</p>
        </Card>
      )}
      {!error && !data && <p className="pos-muted">Loading portal…</p>}
      {data && (
        <>
          <header className="portal-header">
            <h1>{data.organizationName}</h1>
            <p className="pos-muted">{data.contactName} — {data.label}</p>
          </header>

          <Card title="Quotations">
            {data.quotes.length === 0 ? (
              <p className="pos-muted">No quotations yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th className="numeric-cell">Total ({data.currencyCode})</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.quotes.map((q) => (
                      <tr key={q.id}>
                        <td><strong>{q.number}</strong></td>
                        <td>{q.quoteDate}</td>
                        <td><Badge tone={q.status === 'ACCEPTED' ? 'success' : 'info'}>{q.status}</Badge></td>
                        <td className="numeric-cell">{q.total}</td>
                        <td>
                          {(q.status === 'DRAFT' || q.status === 'SENT') && (
                            <Button variant="primary" disabled={busyId === q.id} onClick={() => void handleAcceptQuote(q.id)}>
                              Accept quote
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

          <Card title="Invoices">
            {data.invoices.length === 0 ? (
              <p className="pos-muted">No issued invoices yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Number</th>
                      <th>Issue date</th>
                      <th>Due date</th>
                      <th>Status</th>
                      <th className="numeric-cell">Total ({data.currencyCode})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td><strong>{inv.number ?? 'Draft'}</strong></td>
                        <td>{inv.issueDate ?? '—'}</td>
                        <td>{inv.dueDate ?? '—'}</td>
                        <td><Badge tone={inv.status === 'PAID' ? 'success' : 'warning'}>{inv.status}</Badge></td>
                        <td className="numeric-cell">{inv.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Shipments">
            {data.shipments.length === 0 ? (
              <p className="pos-muted">No shipments yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Shipment</th>
                      <th>Sales order</th>
                      <th>Shipped date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.shipments.map((s) => (
                      <tr key={s.id}>
                        <td><strong>{s.number}</strong></td>
                        <td>{s.orderNumber}</td>
                        <td>{s.shippedAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </main>
  );
}
