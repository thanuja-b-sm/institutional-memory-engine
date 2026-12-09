import { LogOut, Monitor } from 'lucide-react';
import { useState } from 'react';
import { PageHeading } from '../components/common/PageHeading';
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
    <div className="page">
      <PageHeading title="Account">See where you’re signed in and close sessions you no longer use.</PageHeading>
      <section className="section-space reading-column" aria-labelledby="session-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="session-title" className="section-title">Where you’re signed in</h2>
          <button type="button" disabled={pending} onClick={() => void signOut()}
            className="action action-danger"
          >
            <LogOut className="size-4" aria-hidden="true" /> Sign out everywhere
          </button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-feedback">{error}</p>}
        {failed ? (
          <p role="alert" className="mt-4 text-sm">
            Couldn’t load sign-ins. <button type="button" className="text-link underline" onClick={retry}>Try again</button>
          </p>
        ) : !data ? (
          <p role="status" className="mt-4 text-sm text-copy">Loading sign-ins…</p>
        ) : data.length === 0 ? (
          <p className="mt-4 text-sm text-copy">There are no active sign-ins.</p>
        ) : (
          <ul className="record-list mt-4">
            {data.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="record-icon"><Monitor className="size-4" aria-hidden="true" /></span>
                  <div>
                    <strong>{session.isCurrent ? 'This browser' : 'Another browser'}</strong>
                    <p className="mt-1 text-text-muted">
                      Last used {new Date(session.lastSeenAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                  </div>
                </div>
                {!session.isCurrent && (
                  <button type="button" disabled={pending} onClick={() => void signOut(session.id)}
                    className="action action-danger"
                  >
                    <LogOut className="size-4" aria-hidden="true" /> Sign out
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
