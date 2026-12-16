import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { requestJson } from '../../lib/api-client';

interface InvitationRow {
  id: string;
  email: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  roleIds?: string[];
}

/** Admin invitations. `users.manage` is enforced server-side. */
export function InvitationsPage() {
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    const result = await requestJson<{ invitations: InvitationRow[] }>('/api/v1/invitations');
    if (result.ok) setInvitations(result.data.invitations);
    else setError(result.failure.message);
  }, []);

  useEffect(() => {
    void load();
  }, [load, reload]);

  return (
    <main>
      <h1>Invitations</h1>
      <Card title="Invite a team member">
        <p>
          Invite by email; invitee sets their own password. No shared secret. Requires users.manage.
        </p>
        <form
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            setPending(true);
            setError(null);
            const result = await requestJson('/api/v1/invitations', {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'Idempotency-Key': crypto.randomUUID(),
              },
              body: JSON.stringify({ email, roleIds: [roleId] }),
            });
            setPending(false);
            if (!result.ok) setError(result.failure.message);
            else {
              setEmail('');
              setReload((n) => n + 1);
            }
          }}
        >
          <Input
            id="invite-email"
            label="Email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            id="invite-role"
            label="Role id"
            required
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
          />
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending || !roleId}>
            {pending ? 'Sending…' : 'Invite'}
          </Button>
        </form>
      </Card>
      <Card title="Pending invitations">
        {invitations.length === 0 ? (
          <p>No invitations.</p>
        ) : (
          <ul>
            {invitations.map((inv) => (
              <li key={inv.id}>
                {inv.email} — {inv.acceptedAt ? 'accepted' : inv.revokedAt ? 'revoked' : 'pending'}{' '}
                — expires {new Date(inv.expiresAt).toLocaleString()}
                {!inv.acceptedAt && !inv.revokedAt && (
                  <Button
                    type="button"
                    onClick={async () => {
                      const result = await requestJson(`/api/v1/invitations/${inv.id}/revoke`, {
                        method: 'POST',
                      });
                      if (!result.ok) setError(result.failure.message);
                      else setReload((n) => n + 1);
                    }}
                  >
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </main>
  );
}
