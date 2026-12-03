import { useSyncExternalStore } from 'react';

export type WorkspacePage = 'overview' | 'compare' | 'timeline' | 'documents' | 'connections' | 'account';

export interface WorkspaceRoute {
  page: WorkspacePage;
  workspace?: string;
  finding?: string;
  record?: string;
  document?: string;
}

const pages: ReadonlySet<string> = new Set<WorkspacePage>([
  'overview', 'compare', 'timeline', 'documents', 'connections', 'account',
]);

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useWorkspaceRoute(): WorkspaceRoute {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
  const params = new URLSearchParams(hash.slice(1));
  const view = params.get('view');
  const page = view === 'case' ? 'overview' : view;
  return {
    page: page && pages.has(page) ? page as WorkspacePage : 'overview',
    workspace: params.get('workspace') || undefined,
    finding: params.get('finding') || undefined,
    record: params.get('record') || undefined,
    document: params.get('document') || undefined,
  };
}

export function workspaceHref({ page, workspace, finding, record, document }: WorkspaceRoute): string {
  const params = new URLSearchParams({ view: page });
  if (workspace) params.set('workspace', workspace);
  if (finding) params.set('finding', finding);
  if (record) params.set('record', record);
  if (document) params.set('document', document);
  return `#${params}`;
}
