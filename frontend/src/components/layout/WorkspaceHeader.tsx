import { RouteLink } from '../common/RouteLink';
import { useState, type FormEvent } from 'react';
import { Check, ChevronDown, LogOut, Plus, UserRound } from 'lucide-react';
import { BrandMark } from '../common/BrandMark';
import { HeaderDisclosure } from './HeaderDisclosure';
import type { Organization } from '../../types/memory';
import { workspaceHref, type WorkspacePage, type WorkspaceRoute } from '../../utils/workspaceRoute';
import { WorkspaceDialog } from '../common/WorkspaceDialog';

const pages: { page: WorkspacePage; label: string }[] = [
  { page: 'overview', label: 'Overview' },
  { page: 'documents', label: 'Documents' },
  { page: 'search', label: 'Search' },
  { page: 'ask', label: 'Ask Memory' },
  { page: 'decisions', label: 'Decisions' },
  { page: 'timeline', label: 'Timeline' },
  { page: 'knowledge', label: 'Knowledge Map' },
];

interface WorkspaceHeaderProps {
  name: string;
  onLogout: () => void;
  route: WorkspaceRoute;
  organizations: Organization[];
  activeOrg: Organization;
  canManage?: boolean;
  onCreateWorkspace?: (name: string) => Promise<void>;
}

const menuItem = 'flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-elevated';

export function WorkspaceHeader({
  route, organizations, activeOrg, name, onLogout, canManage, onCreateWorkspace,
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
    <header className="shrink-0 border-b border-border-subtle bg-surface" aria-label="Workspace header">
      <div className="workspace-frame grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 pt-2 lg:min-h-[4.25rem] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:pt-0">
        <div className="flex min-w-0 items-center gap-2">
          <RouteLink href={workspaceHref({ page: 'overview', workspace })} aria-label="Workspace overview" className="shrink-0 rounded-[10px]">
            <BrandMark />
          </RouteLink>
          <HeaderDisclosure label={`Switch workspace, current workspace ${activeOrg.name}`} trigger={<>
            <span className="max-w-[16rem] truncate text-sm font-semibold">{activeOrg.name}</span>
            <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-text-muted" />
          </>}>
            {(close) => <>
              {organizations.map((organization) => (
                <RouteLink key={organization.id} href={workspaceHref({ page: 'overview', workspace: organization.id })}
                  className={menuItem} aria-current={organization.id === workspace ? 'true' : undefined} onClick={close}>
                  <span className="min-w-0 flex-1 break-words">{organization.name}</span>
                  {organization.id === workspace && <Check aria-hidden="true" className="size-4 shrink-0 text-link" />}
                </RouteLink>
              ))}
              {canManage && (
                <RouteLink href={workspaceHref({ page: 'settings', workspace })} className={menuItem} onClick={close}>
                  Workspace settings
                </RouteLink>
              )}
              {onCreateWorkspace && <button type="button" className={`${menuItem} text-link`} onClick={() => {
                close();
                setWorkspaceName('');
                setError('');
                setCreating(true);
              }}>
                <Plus aria-hidden="true" className="size-4" /> New workspace
              </button>}
            </>}
          </HeaderDisclosure>
        </div>
        <nav className="col-span-2 row-start-2 flex min-w-0 flex-wrap gap-x-5 lg:col-span-1 lg:row-start-auto" aria-label="Workspace pages">
          {pages.map(({ page, label }) => (
            <RouteLink key={page} href={workspaceHref({ page, workspace })}
              aria-current={route.page === page ? 'page' : undefined}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent text-sm font-medium text-text-muted hover:text-text-main aria-[current=page]:border-link aria-[current=page]:text-text-main lg:min-h-[4.25rem]">
              {label}
            </RouteLink>
          ))}
        </nav>
        <div className="col-start-2 row-start-1 justify-self-end lg:col-start-3">
          <HeaderDisclosure label={`Account menu for ${name}`} align="right" trigger={
            <span aria-hidden="true" className="grid size-9 place-items-center rounded-full border border-link/25 bg-link/10 text-xs font-semibold text-link">
              {name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase() || <UserRound className="size-4" />}
            </span>
          }>
            {(close) => <>
              <p className="break-words border-b border-border-subtle px-3 py-2 text-sm font-semibold">{name}</p>
              <RouteLink href={workspaceHref({ page: 'account', workspace })}
                aria-current={route.page === 'account' ? 'page' : undefined} className={menuItem} onClick={close}>
                <UserRound aria-hidden="true" className="size-4 shrink-0" /> Account
              </RouteLink>
              <button type="button" onClick={onLogout} className={menuItem}>
                <LogOut aria-hidden="true" className="size-4 shrink-0" /> Sign out
              </button>
            </>}
          </HeaderDisclosure>
        </div>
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
