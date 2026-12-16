import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { requestJson } from '../../lib/api-client';

/** Public reset request. Always shows the same message; never reveals account existence. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="auth-screen">
      <Card title="Reset your password">
        <p>Enter your email. If an account exists, we'll send a single-use reset link.</p>
        {submitted ? (
          <p role="status">
            If an account exists for that email, a reset link has been sent. Check your inbox.
          </p>
        ) : (
          <form
            noValidate
            onSubmit={async (event) => {
              event.preventDefault();
              setPending(true);
              setError(null);
              const result = await requestJson('/api/v1/auth/password-reset/request', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ email }),
              });
              setPending(false);
              if (!result.ok) setError(result.failure.message);
              else setSubmitted(true);
            }}
          >
            <Input
              id="email"
              label="Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <Button type="submit" disabled={pending}>
              {pending ? 'Sending…' : 'Send reset link'}
            </Button>
          </form>
        )}
        <p>
          <Link to="/login">Back to sign in</Link>
        </p>
      </Card>
    </main>
  );
}
