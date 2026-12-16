import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { requestJson } from '../../lib/api-client';

/** Public invitation acceptance. Tenant + roles come from the stored token server-side. */
export function AcceptInvitationPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="auth-screen">
      <Card title="Accept invitation">
        {!token && <p role="alert">Missing invitation token.</p>}
        {done ? (
          <p role="status">
            Invitation accepted. <Link to="/login">Sign in</Link>
          </p>
        ) : (
          <form
            noValidate
            onSubmit={async (event) => {
              event.preventDefault();
              setPending(true);
              setError(null);
              const result = await requestJson(
                `/api/v1/invitations/${encodeURIComponent(token)}/accept`,
                {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({
                    name: name || undefined,
                    password: password || undefined,
                  }),
                },
              );
              setPending(false);
              if (!result.ok) setError(result.failure.message);
              else setDone(true);
            }}
          >
            <p>
              If you don't already have an account, choose a name and password. Password: 12+ chars,
              upper/lower/digit.
            </p>
            <Input id="name" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input
              id="password"
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending || !token}>
              {pending ? 'Accepting…' : 'Accept invitation'}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
