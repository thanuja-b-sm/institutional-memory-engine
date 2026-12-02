import React, { useState } from 'react';
import { AlertCircle, Loader2, Lock } from 'lucide-react';

interface LoginPageProps {
  initialError?: string | null;
  onLogin: (email: string, password: string) => Promise<unknown>;
}

export function LoginPage({ initialError = null, onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  const displayError = errorMessage ?? initialError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMessage('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      await onLogin(email.trim(), password);
      setPassword('');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message.replace(/^HTTP \d+:\s*/, '')
          : 'Invalid email or password.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-screen bg-[#0D1117] text-[#E7ECF4] flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] rounded-2xl bg-[#121821] border border-[#273244] p-7 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#171E29] border border-[#273244] flex items-center justify-center shrink-0">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="6" cy="7" r="2.5" stroke="#648DFF" strokeWidth="1.75" />
              <circle cx="18" cy="7" r="2.5" stroke="#9A83F5" strokeWidth="1.75" />
              <circle cx="12" cy="17.5" r="2.5" stroke="#2EC4A6" strokeWidth="1.75" />
              <path
                d="M8.3 7.8L15.7 7.8M7.3 9.2L10.8 15.2M16.7 9.2L13.2 15.2"
                stroke="#8995A8"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div>
            <h1 className="text-[17px] font-semibold text-[#E7ECF4] tracking-tight">
              Institutional Memory Engine
            </h1>
            <p className="text-[12.5px] text-[#8995A8]">
              Sign in to access your organizational workspace
            </p>
          </div>
        </div>

        {displayError && (
          <div
            role="alert"
            className="rounded-lg bg-[#E55B64]/12 border border-[#E55B64]/40 px-3.5 py-2.5 flex items-start gap-2.5 text-[12.5px] text-[#F28289]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-[12.5px] font-medium text-[#C5D0E0] mb-1.5"
            >
              Email Address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@organization.com"
              className="w-full h-10 px-3.5 rounded-lg bg-[#0D1117] border border-[#273244] text-[13.5px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-[12.5px] font-medium text-[#C5D0E0] mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full h-10 px-3.5 rounded-lg bg-[#0D1117] border border-[#273244] text-[13.5px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF] focus:outline-none transition-colors"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-10 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] disabled:opacity-60 text-[13.5px] font-medium text-white inline-flex items-center justify-center gap-2 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                Sign In
              </>
            )}
          </button>
        </form>

        <div className="pt-4 border-t border-[#273244] text-[11.5px] text-[#6B778B] leading-relaxed">
          Accounts are provisioned by your workspace administrator. Session state is managed securely via HttpOnly cookies.
        </div>
      </div>
    </div>
  );
}
