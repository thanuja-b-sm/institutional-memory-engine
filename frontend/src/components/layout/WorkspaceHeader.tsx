import { useState, type FormEvent } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import type { Organization } from '../../types/memory';
import { workspaceHref, type WorkspacePage, type WorkspaceRoute } from '../../utils/workspaceRoute';
import { WorkspaceDialog } from '../common/WorkspaceDialog';

const pages: { page: WorkspacePage; label: string }[] = [
  { page: 'overview', label: 'Overview' },
  { page: 'documents', label: 'Documents' },
  { page: 'compare', label: 'Search' },
  { page: 'connections', label: 'Graph' },
  { page: 'timeline', label: 'Timeline' },
];

interface WorkspaceHeaderProps {
  name: string;
  onLogout: () => void;
  route: WorkspaceRoute;
  organizations: Organization[];
  activeOrg: Organization;
  onCreateWorkspace?: (name: string) => Promise<void>;
}

const menuItem = 'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-elevated';
const menu = 'absolute top-full z-10 mt-2 grid min-w-36 max-w-64 gap-1 rounded-xl border border-border-subtle bg-surface p-1.5 shadow-lg shadow-black/30';

export function WorkspaceHeader({
  route, organizations, activeOrg, name, onLogout, onCreateWorkspace,
}: WorkspaceHeaderProps) {
  const workspace = activeOrg.id;
  const [creating, setCreating] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onCreateWorkspace || !workspaceName.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await onCreateWorkspace(workspaceName.trim());
      setCreating(false);
    } catch {
      setError('Couldn’t create the workspace. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <header className="shrink-0 border-b border-border-subtle" aria-label="Workspace header">
      <div className="workspace-frame grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 pt-2 lg:grid-cols-[minmax(12rem,auto)_minmax(0,1fr)_auto] lg:pt-0">
        <details className="relative min-w-0">
          <summary aria-label="Switch workspace" className="flex min-h-10 max-w-64 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm font-semibold hover:bg-surface">
            <span className="min-w-0 truncate">{activeOrg.name}</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
          </summary>
          <div className={`${menu} left-0`}>
            {organizations.map((organization) => (
              <a key={organization.id} href={workspaceHref({ page: 'overview', workspace: organization.id })}
                className={menuItem} aria-current={organization.id === workspace ? 'true' : undefined}
                onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}>
                {organization.name}
              </a>
            ))}
            {onCreateWorkspace && <button type="button" className={`${menuItem} border-t border-border-subtle text-link`}
              onClick={(event) => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                setWorkspaceName('');
                setError('');
                setCreating(true);
              }}>
              <Plus aria-hidden="true" className="size-4" /> New workspace
            </button>}
          </div>
        </details>
        <nav className="col-span-2 row-start-2 flex min-w-0 flex-wrap gap-x-4 sm:gap-x-6 lg:col-span-1 lg:row-start-auto" aria-label="Workspace pages">
          {pages.map(({ page, label }) => (
            <a key={page} href={workspaceHref({ page, workspace })}
              aria-current={route.page === page ? 'page' : undefined}
              className="whitespace-nowrap border-b-2 border-transparent py-2.5 text-sm text-text-muted hover:text-white aria-[current=page]:border-link aria-[current=page]:font-semibold aria-[current=page]:text-white">
              {label}
            </a>
          ))}
        </nav>
        <details className="relative col-start-2 row-start-1 justify-self-end lg:col-start-3">
          <summary className="flex min-h-10 max-w-40 cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm text-copy hover:bg-surface">
            <span className="truncate">{name}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </summary>
          <div className={`${menu} right-0`}>
            <a href={workspaceHref({ page: 'account', workspace })} className={menuItem}
              onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}>Account</a>
            <button type="button" onClick={onLogout} className={menuItem}>Sign out</button>
          </div>
        </details>
      </div>
      {creating && <WorkspaceDialog title="New workspace" onClose={() => setCreating(false)} busy={busy}>
        <form className="mt-5 grid gap-4" onSubmit={(event) => void submit(event)}>
          <label className="grid gap-2 text-sm font-semibold">
            Workspace name
            <input className="field font-normal" required maxLength={255} value={workspaceName}
              onChange={(event) => setWorkspaceName(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
          <button type="submit" className="action action-primary" disabled={busy || !workspaceName.trim()}>
            {busy ? 'Creating…' : 'Create workspace'}
          </button>
        </form>
      </WorkspaceDialog>}
    </header>
  );
}
