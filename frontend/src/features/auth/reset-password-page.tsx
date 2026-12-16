import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { requestJson } from '../../lib/api-client';

/** Consume a hashed single-use token and set a new password. */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="auth-screen">
      <Card title="Choose a new password">
        {!token && <p role="alert">Missing reset token. Request a new link.</p>}
        {done ? (
          <p role="status">
            Password reset. <Link to="/login">Sign in</Link>
          </p>
        ) : (
          <form
            noValidate
            onSubmit={async (event) => {
              event.preventDefault();
              if (newPassword !== confirm) {
                setError('Passwords do not match.');
                return;
              }
              setPending(true);
              setError(null);
              const result = await requestJson('/api/v1/auth/password-reset/confirm', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ token, newPassword }),
              });
              setPending(false);
              if (!result.ok) setError(result.failure.message);
              else setDone(true);
            }}
          >
            <p>At least 12 characters, with an uppercase letter, a lowercase letter and a digit.</p>
            <Input
              id="newPassword"
              label="New password"
              type="password"
              required
              minLength={12}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <Input
              id="confirm"
              label="Confirm new password"
              type="password"
              required
              minLength={12}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending || !token}>
              {pending ? 'Saving…' : 'Reset password'}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
