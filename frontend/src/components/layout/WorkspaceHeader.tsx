import type { Organization } from '../../types/memory';
import { workspaceHref, type WorkspacePage, type WorkspaceRoute } from '../../utils/workspaceRoute';

const pages: { page: WorkspacePage; label: string }[] = [
  { page: 'overview', label: 'Overview' },
  { page: 'compare', label: 'Search' },
  { page: 'timeline', label: 'Timeline' },
  { page: 'documents', label: 'Documents' },
  { page: 'connections', label: 'Related records' },
];

interface WorkspaceHeaderProps {
  name: string;
  onLogout: () => void;
  route: WorkspaceRoute;
  organizations: Organization[];
  activeOrg: Organization;
}

export function WorkspaceHeader({ route, organizations, activeOrg, name, onLogout }: WorkspaceHeaderProps) {
  const workspace = activeOrg.id;
  return (
    <header className="shrink-0 border-b border-border-subtle">
      <div className="workspace-frame flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-4">
        <a
          href={workspaceHref({ page: 'overview', workspace })}
          className="font-display text-[15px] font-semibold text-text-main"
        >
          Institutional Memory
        </a>
        <details className="relative z-10">
          <summary className="max-w-44 cursor-pointer truncate rounded text-sm text-copy">{name}</summary>
          <div className="absolute right-0 top-full mt-2 grid min-w-32 gap-1 rounded-xl border border-border-subtle bg-surface p-2 shadow-lg shadow-black/30">
            <a href={workspaceHref({ page: 'account', workspace })} onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
            }} className="rounded-md px-3 py-2 text-left text-sm hover:bg-elevated">Account</a>
            <button type="button" onClick={onLogout} className="rounded-md px-3 py-2 text-left text-sm hover:bg-elevated">Sign out</button>
          </div>
        </details>
      </div>
      <div className="workspace-frame flex flex-wrap items-center justify-between gap-x-6">
        <nav className="flex max-w-full flex-wrap gap-x-3 sm:gap-x-7" aria-label="Workspace">
          {pages.map(({ page, label }) => (
            <a
              key={page}
              href={workspaceHref({ page, workspace })}
              aria-current={route.page === page ? 'page' : undefined}
              className="whitespace-nowrap border-b-2 border-transparent py-3 text-sm text-text-muted hover:text-white aria-[current=page]:border-[#89ABFF] aria-[current=page]:font-semibold aria-[current=page]:text-white"
            >
              {label}
            </a>
          ))}
        </nav>
        {organizations.length > 1 && (
          <select
            value={workspace}
            onChange={(event) => { window.location.hash = workspaceHref({ page: 'overview', workspace: event.target.value }); }}
            aria-label="Workspace"
            className="mb-2 max-w-full rounded-md border border-border-subtle bg-surface px-2 py-1.5 text-sm"
          >
            {organizations.map((organization) => (
              <option key={organization.id} value={organization.id}>{organization.name}</option>
            ))}
          </select>
        )}
      </div>
    </header>
  );
}
