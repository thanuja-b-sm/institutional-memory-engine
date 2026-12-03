import { useState, type FormEvent } from 'react';
import { PageHeading } from '../components/common/PageHeading';

interface LoginPageProps {
  initialError?: string | null;
  onLogin: (email: string, password: string) => Promise<unknown>;
}

export function LoginPage({ initialError = null, onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(initialError ?? '');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await onLogin(email.trim(), password);
      setPassword('');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      const detail = message.match(/^HTTP (401|429): (.+)$/)?.[2];
      setError(detail ?? 'Couldn’t sign in. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <header className="border-b border-border-subtle">
        <div className="mx-auto max-w-5xl px-5 py-4 sm:px-8 font-display text-[15px] font-semibold">Institutional Memory</div>
      </header>
      <main className="page">
        <PageHeading title="Sign in">Contact your workspace administrator if you need an account.</PageHeading>
        <form className="section-space max-w-sm space-y-4" onSubmit={submit}>
          <label className="grid gap-2 text-sm font-semibold">
            Email address
            <input className="field font-normal" name="email" type="email" autoComplete="email"
              required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm font-semibold">
            Password
            <input className="field font-normal" name="password" type="password" autoComplete="current-password"
              required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="text-sm text-feedback" role="alert">{error}</p>}
          <button type="submit" className="action action-primary" disabled={submitting}>
            Sign in
          </button>
          {submitting && <p role="status" className="text-sm text-copy">Signing you in…</p>}
        </form>
      </main>
    </>
  );
}
