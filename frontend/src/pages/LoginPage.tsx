import { useState, type FormEvent } from 'react';
import { BrandMark } from '../components/common/BrandMark';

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
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <section aria-labelledby="sign-in-title" className="workspace-panel w-full max-w-[27rem] p-6 sm:p-9">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="font-display text-sm font-semibold">Institutional Memory</span>
        </div>
        <h1 id="sign-in-title" className="mt-8 text-3xl font-semibold tracking-[-0.03em]">Sign in</h1>
        <form className="mt-6 grid gap-4" onSubmit={submit} aria-busy={submitting}>
          <label className="grid gap-2 text-sm font-semibold">
            Email address
            <input className="field min-h-11 font-normal" name="email" type="email" autoComplete="username"
              inputMode="email" autoCapitalize="none" spellCheck={false}
              required value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm font-semibold">
            Password
            <input className="field min-h-11 font-normal" name="password" type="password" autoComplete="current-password"
              required value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <p className="text-sm text-feedback" role="alert">{error}</p>}
          <button type="submit" className="action action-primary mt-2 min-h-11 w-full" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="mt-6 border-t border-border-subtle pt-4 text-sm leading-relaxed text-copy">
          Need an account? Contact your workspace administrator.
        </p>
      </section>
    </main>
  );
}
