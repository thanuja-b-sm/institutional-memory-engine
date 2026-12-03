import { useSyncExternalStore } from 'react';

export type WorkspacePage = 'case' | 'compare' | 'timeline' | 'documents' | 'connections' | 'account';

export interface WorkspaceRoute {
  page: WorkspacePage;
  workspace?: string;
  finding?: string;
  record?: string;
}

const pages: ReadonlySet<string> = new Set<WorkspacePage>([
  'case', 'compare', 'timeline', 'documents', 'connections', 'account',
]);

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useWorkspaceRoute(): WorkspaceRoute {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  const params = new URLSearchParams(hash.slice(1));
  const page = params.get('view');
  return {
    page: page && pages.has(page) ? page as WorkspacePage : 'case',
    workspace: params.get('workspace') || undefined,
    finding: params.get('finding') || undefined,
    record: params.get('record') || undefined,
  };
}

export function workspaceHref({ page, workspace, finding, record }: WorkspaceRoute): string {
  const params = new URLSearchParams({ view: page });
  if (workspace) params.set('workspace', workspace);
  if (finding) params.set('finding', finding);
  if (record) params.set('record', record);
  return `#${params}`;
}
