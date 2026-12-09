import { Check, UserPlus, UserRound } from 'lucide-react';
import { useCallback, useState } from 'react';
import { GeminiSettings } from './GeminiReview';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { useRequest } from '../services/useRequest';
import { ApiError } from '../services/api/apiClient';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { ManagedWorkspaceRole, Organization, WorkspaceMember } from '../types/memory';

export function WorkspaceSettingsPage({ organization, api, onRename }: {
  organization: Organization;
  api: MemoryApi;
  onRename: (updated: Organization) => void;
}) {
  const workspace = organization.id;
  const load = useCallback((signal: AbortSignal) => api.listMembers(workspace, signal), [api, workspace]);
  const { data, failed, retry, update } = useRequest(load);
  const [name, setName] = useState(organization.name);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ManagedWorkspaceRole>('viewer');
  const [busy, setBusy] = useState(false);
  const [removeId, setRemoveId] = useState<string>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function run(action: () => Promise<void>, message: string) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await action();
      setStatus(message);
    } catch (failure) {
      setError(failure instanceof ApiError && typeof failure.detail === 'object'
        ? failure.message.replace(/^HTTP \d+: /, '')
        : 'Couldn’t save the change. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function saveMember(member: WorkspaceMember) {
    update(({ members }) => ({
      members: [...members.filter(({ id }) => id !== member.id), member]
        .sort((first, second) => first.name.localeCompare(second.name) || first.email.localeCompare(second.email)),
    }));
  }

  return (
    <div className="page">
      <PageHeading title="Workspace settings" />
      <form className="workspace-panel reading-column section-space" onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          const updated = await api.renameWorkspace(workspace, name.trim());
          onRename(updated);
          setName(updated.name);
        }, 'Workspace renamed.');
      }}>
        <label className="grid max-w-md gap-2 text-sm">
          Workspace name
          <input className="field" value={name} required maxLength={255} disabled={busy}
            onChange={(event) => setName(event.target.value)} />
        </label>
        <button className="action action-primary mt-3" disabled={busy || !name.trim() || name.trim() === organization.name}><Check className="size-4" aria-hidden="true" /> Save name</button>
      </form>

      <section aria-labelledby="workspace-members" className="workspace-panel reading-column section-space">
        <h2 id="workspace-members" className="section-title">Members</h2>
        {failed ? <PageState error retry={retry}>Couldn’t load members.</PageState> : !data ? (
          <p role="status">Loading members…</p>
        ) : (
          <>
            <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                saveMember(await api.assignMember(workspace, email.trim(), role));
                setEmail('');
              }, 'Workspace access saved.');
            }}>
              <label className="grid gap-2 text-sm">
                Existing account email
                <input className="field" type="email" required maxLength={320} value={email} disabled={busy}
                  onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label className="grid gap-2 text-sm">
                Role
                <select className="field" value={role} disabled={busy}
                  onChange={(event) => setRole(event.target.value as ManagedWorkspaceRole)}>
                  <option value="viewer">Viewer</option>
                  <option value="member">Member</option>
                </select>
              </label>
              <button className="action" disabled={busy}><UserPlus className="size-4" aria-hidden="true" /> Add member</button>
            </form>
            <ul className="record-list mt-4">
              {data.members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="record-icon"><UserRound className="size-4" aria-hidden="true" /></span>
                  <div className="mr-auto min-w-0 break-words">
                    <p className="font-semibold">{member.name}</p>
                    <p className="text-sm text-copy">{member.email}</p>
                  </div>
                  {member.role === 'owner' || member.role === 'admin' ? (
                    <span className="capitalize">{member.role}</span>
                  ) : (
                    <>
                      <select className="field" aria-label={`Role for ${member.email}`} disabled={busy} value={member.role}
                        onChange={(event) => {
                          const nextRole = event.target.value as ManagedWorkspaceRole;
                          void run(async () => saveMember(await api.changeMemberRole(workspace, member.id, nextRole)), 'Role updated.');
                        }}>
                        <option value="viewer">Viewer</option>
                        <option value="member">Member</option>
                      </select>
                      {removeId === member.id ? (
                        <>
                          <button className="action action-danger" disabled={busy} onClick={() => void run(async () => {
                            await api.removeMember(workspace, member.id);
                            update(({ members }) => ({ members: members.filter(({ id }) => id !== member.id) }));
                            setRemoveId(undefined);
                          }, 'Workspace access removed.')}>Confirm removal</button>
                          <button className="action" disabled={busy} onClick={() => setRemoveId(undefined)}>Cancel</button>
                        </>
                      ) : <button className="action" disabled={busy} aria-label={`Remove ${member.email}`}
                        onClick={() => setRemoveId(member.id)}>Remove</button>}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <GeminiSettings workspace={workspace} api={api} />
      <GeminiSettings workspace={workspace} api={api} ask />
      {busy && <p role="status" className="mt-3">Saving changes…</p>}
      {status && <p role="status" className="mt-3">{status}</p>}
      {error && <p role="alert" className="mt-3 text-feedback">{error}</p>}
    </div>
  );
}
