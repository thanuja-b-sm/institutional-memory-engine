import { useSyncExternalStore } from 'react';
import type { KnowledgeNodeKind } from '../types/knowledgeMap';

export type WorkspacePage = 'overview' | 'decisions' | 'timeline' | 'knowledge' | 'search' | 'ask' | 'documents' | 'account' | 'settings';

export interface WorkspaceRoute {
  page: WorkspacePage;
  workspace?: string;
  finding?: string;
  record?: string;
  version?: string;
  field?: string;
  incident?: string;
  records?: 'decisions' | 'incidents';
  create?: boolean;
  document?: string;
  passage?: string;
  intake?: 'files' | 'note';
  focalKind?: KnowledgeNodeKind;
  focalId?: string;
}

const segments: Record<WorkspacePage, string> = {
  overview: '',
  search: 'search',
  ask: 'ask',
  decisions: 'decisions',
  timeline: 'timeline',
  knowledge: 'knowledge-map',
  documents: 'documents',
  account: 'account',
  settings: 'settings',
};
const pages = Object.keys(segments) as WorkspacePage[];

function readLegacyRoute(hash: string): WorkspaceRoute {
  const params = new URLSearchParams(hash.slice(1));
  const view = params.get('view');
  const page = view === 'compare' ? 'search' : pages.find((item) => item === view) ?? 'overview';
  return {
    page,
    workspace: params.get('workspace') || undefined,
    finding: params.get('finding') || undefined,
    document: params.get('document') || undefined,
  };
}

export function readWorkspaceRoute(href: string): WorkspaceRoute {
  const url = new URL(href, 'https://workspace.local');
  if (url.pathname === '/' || url.pathname === '/index.html') return readLegacyRoute(url.hash);
  if (url.pathname === '/login') {
    const next = url.searchParams.get('next');
    return next?.startsWith('/workspaces/') ? readWorkspaceRoute(next) : { page: 'overview' };
  }
  const match = /^\/workspaces\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?\/?$/.exec(url.pathname);
  if (!match) return { page: 'overview' };
  let workspace: string;
  let detail: string | undefined;
  try {
    workspace = decodeURIComponent(match[1]);
    detail = match[3] && decodeURIComponent(match[3]);
  } catch {
    return { page: 'overview' };
  }
  const section = match[2] ?? '';
  if (section === 'findings') return { page: 'overview', workspace, finding: detail };
  if (section === 'decisions' || section === 'incidents') {
    return {
      page: 'decisions', workspace, records: section, record: detail,
      incident: section === 'decisions' ? url.searchParams.get('incident') ?? undefined : undefined,
      version: detail && section === 'decisions' ? url.searchParams.get('version') ?? undefined : undefined,
      field: detail ? url.searchParams.get('field') ?? undefined : undefined,
      create: !detail && url.searchParams.get('new') === '1',
    };
  }
  const page = pages.find((item) => segments[item] === section) ?? 'overview';
  if (page === 'documents') {
    const add = url.searchParams.get('add');
    if (!detail && (add === 'files' || add === 'note')) return { page, workspace, intake: add };
    return { page, workspace, document: detail, ...(detail && { passage: url.searchParams.get('passage') ?? undefined }) };
  }
  if (page === 'search') {
    return {
      page, workspace,
      finding: url.searchParams.get('finding') || undefined,
      document: url.searchParams.get('document') || undefined,
    };
  }
  if (page === 'knowledge') {
    return {
      page, workspace,
      focalKind: (url.searchParams.get('kind') as KnowledgeNodeKind | null) || undefined,
      focalId: url.searchParams.get('id') || undefined,
    };
  }
  return { page, workspace };
}

export function workspaceHref({ page, workspace, finding, document, passage, intake, records, record, incident, create, version, field, focalKind, focalId }: WorkspaceRoute): string {
  if (!workspace) return '/';
  const root = `/workspaces/${encodeURIComponent(workspace)}`;
  if (page === 'overview') return finding ? `${root}/findings/${encodeURIComponent(finding)}` : root;
  if (page === 'decisions') {
    const query = new URLSearchParams();
    if (record && version && records !== 'incidents') query.set('version', version);
    if (record && field) query.set('field', field);
    if (create && !record) query.set('new', '1');
    if (incident && records !== 'incidents') query.set('incident', incident);
    const base = `${root}/${records ?? 'decisions'}`;
    return `${base}${record ? '/' + encodeURIComponent(record) : ''}${query.size ? '?' + query : ''}`;
  }
  const path = `${root}/${segments[page]}`;
  if (page === 'documents' && intake) return `${path}?add=${intake}`;
  if (page === 'documents' && document) {
    const query = passage === undefined ? '' : `?${new URLSearchParams({ passage })}`;
    return `${path}/${encodeURIComponent(document)}${query}`;
  }
  if (page === 'search') {
    const query = new URLSearchParams();
    if (document) query.set('document', document);
    else if (finding) query.set('finding', finding);
    if (query.size) return `${path}?${query}`;
  }
  if (page === 'knowledge' && focalKind && focalId) {
    return `${path}?${new URLSearchParams({ kind: focalKind, id: focalId })}`;
  }
  return path;
}

export function loginHref(route: WorkspaceRoute): string {
  return route.workspace ? `/login?${new URLSearchParams({ next: workspaceHref(route) })}` : '/login';
}

function currentHref() {
  return window.location.pathname + window.location.search + window.location.hash;
}

function subscribe(listener: () => void) {
  const events = ['popstate', 'hashchange', 'workspace-navigation'];
  events.forEach((event) => window.addEventListener(event, listener));
  return () => events.forEach((event) => window.removeEventListener(event, listener));
}

export function useWorkspaceLocation() {
  return useSyncExternalStore(subscribe, currentHref, () => '/');
}

export function navigate(href: string, replace = false, state: unknown = null) {
  if (href === currentHref()) return;
  if (replace) window.history.replaceState(state, '', href);
  else window.history.pushState(state, '', href);
  window.dispatchEvent(new Event('workspace-navigation'));
}
