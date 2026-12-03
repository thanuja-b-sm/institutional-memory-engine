import { useState } from 'react';
import { useRequest } from '../services/useRequest';
import type { SessionRecord } from '../types/memory';

interface SettingsPageProps {
  onListSessions: () => Promise<SessionRecord[]>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onLogoutAll: () => Promise<void>;
}

export function SettingsPage({ onListSessions, onRevokeSession, onLogoutAll }: SettingsPageProps) {
  const { data, failed, retry, update } = useRequest(onListSessions);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function signOut(id?: string) {
    setPending(true);
    setError('');
    try {
      if (id) {
        await onRevokeSession(id);
        update((sessions) => sessions.filter((session) => session.id !== id));
      } else {
        await onLogoutAll();
      }
    } catch {
      setError('Couldn’t sign out. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl px-5 py-9 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-semibold">Account</h1>
      <section className="mt-8" aria-labelledby="session-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="session-title" className="text-lg font-semibold">Where you’re signed in</h2>
          <button type="button" disabled={pending} onClick={() => void signOut()}
            className="rounded-md border border-border-subtle px-3 py-2 text-sm hover:bg-elevated disabled:opacity-60"
          >
            Sign out everywhere
          </button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-[#F9A4AA]">{error}</p>}
        {failed ? (
          <p role="alert" className="mt-4 text-sm">
            Couldn’t load sign-ins. <button type="button" className="text-[#A9C1FF] underline" onClick={retry}>Try again</button>
          </p>
        ) : !data ? (
          <p role="status" className="mt-4 text-sm text-[#BCC8D8]">Loading sign-ins…</p>
        ) : data.length === 0 ? (
          <p className="mt-4 text-sm text-[#BCC8D8]">There are no active sign-ins.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border-subtle border-y border-border-subtle">
            {data.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
                <div>
                  <strong>{session.isCurrent ? 'This browser' : 'Another browser'}</strong>
                  <p className="mt-1 text-[#AAB7CA]">
                    Last used {new Date(session.lastSeenAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </p>
                </div>
                {!session.isCurrent && (
                  <button type="button" disabled={pending} onClick={() => void signOut(session.id)}
                    className="rounded px-2 py-1 text-[#A9C1FF] hover:underline disabled:opacity-60"
                  >
                    Sign out
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
