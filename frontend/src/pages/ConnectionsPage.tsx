import { RouteLink } from '../components/common/RouteLink';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { EvidenceList } from '../components/common/EvidenceList';
import { getEntityContext, searchEntities } from '../services/memoryService';
import { useRequest } from '../services/useRequest';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { EvidenceReference, GraphData } from '../types/memory';
import { navigate, workspaceHref } from '../utils/workspaceRoute';

const Map = lazy(() => import('../components/graph/KnowledgeGraphCanvas').then(({ KnowledgeGraphCanvas }) => ({
  default: KnowledgeGraphCanvas,
})));

interface RecordConnectionsProps {
  organizationId: string;
  record?: string;
  onOpenEvidence: (reference: EvidenceReference) => void;
}

interface ConnectionsPageProps extends RecordConnectionsProps {
  api: MemoryApi;
}

export default function ConnectionsPage({ api, organizationId, ...props }: ConnectionsPageProps) {
  const load = useCallback((signal: AbortSignal) => api.getGraph(organizationId, signal), [api, organizationId]);
  const { data, failed, retry } = useRequest(load);
  if (failed) return <PageState error retry={retry}>Couldn’t load connections.</PageState>;
  if (!data) return <PageState>Loading connections…</PageState>;
  return <RecordConnections graph={data} organizationId={organizationId} {...props} />;
}

export function RecordConnections({
  graph, organizationId, record, onOpenEvidence,
}: RecordConnectionsProps & { graph: GraphData }) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'map' | 'list'>('map');
  const [expanded, setExpanded] = useState(false);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const mapPanel = useRef<HTMLElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!expanded) return;
    const panel = mapPanel.current;
    const trigger = expandButton.current;
    trigger?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false);
      } else if (event.key === 'Tab') {
        const buttons = panel?.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
        if (!buttons?.length) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    panel?.addEventListener('keydown', handleKey);
    return () => {
      panel?.removeEventListener('keydown', handleKey);
      trigger?.focus();
    };
  }, [expanded]);
  const records = query.trim() ? searchEntities(graph.entities, query, graph.entities.length) : graph.entities;
  const activeId = record ?? records[0]?.id;
  const context = activeId ? getEntityContext(activeId, graph.entities, graph.relationships) : null;
  const link = (id: string) => workspaceHref({ page: 'connections', workspace: organizationId, record: id });
  const moveToRecord = (id: string) => {
    setEdgeId(null);
    navigate(link(id));
  };
  const edge = graph.relationships.find(({ id }) => id === edgeId);
  const sources = context?.entity.evidenceRefs.map((reference) => ({ reference })) ?? [];

  return (
    <div className="page">
      <PageHeading title="Knowledge graph" actions={graph.entities.length > 0 && (
        <div role="group" aria-label="Graph view" className="flex flex-wrap gap-2">
          <button type="button" className={`action ${mode === 'map' ? 'action-primary' : ''}`}
            aria-pressed={mode === 'map'} onClick={() => setMode('map')}>Map</button>
          <button type="button" className={`action ${mode === 'list' ? 'action-primary' : ''}`}
            aria-pressed={mode === 'list'} onClick={() => setMode('list')}>Record list</button>
        </div>
      )}>
        Explore how decisions, events, and documents are connected.
      </PageHeading>
      {mode === 'map' && graph.entities.length > 0 && (
        <section
          ref={mapPanel}
          aria-label="Knowledge graph map"
          role={expanded ? 'dialog' : undefined}
          aria-modal={expanded || undefined}
          className={expanded
            ? 'fixed inset-0 z-30 flex flex-col bg-canvas'
            : 'mt-5 flex h-[clamp(24rem,68dvh,58rem)] flex-col overflow-hidden rounded-xl border border-border-subtle'}
        >
          <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3 py-2 sm:px-4">
            <p className="min-w-0 truncate text-sm text-copy">{edge?.description || context?.entity.name || 'Select a record to inspect it'}</p>
            <button ref={expandButton} type="button" className="action shrink-0" aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}>
              {expanded ? 'Exit full screen' : 'Full screen'}
            </button>
          </div>
          <div className="relative min-h-0 flex-1">
            <Suspense fallback={<p className="p-4 text-copy" role="status">Loading map…</p>}>
              <Map entities={graph.entities} relationships={graph.relationships} selectedEntityId={activeId ?? null}
                selectedEdgeId={edgeId} onSelectNode={moveToRecord} onSelectEdge={setEdgeId} />
            </Suspense>
          </div>
        </section>
      )}
      {graph.entities.length === 0 ? (
        <p className="section-space text-copy">There are no connected records yet.</p>
      ) : (
        <div className="workspace-columns section-space">
          {mode === 'list' && <section>
            <label className="grid gap-2 text-sm font-semibold">
              Find a record
              <input className="field font-normal" type="search" value={query}
                onChange={(event) => setQuery(event.target.value)} placeholder="Search by name"
              />
            </label>
            {records.length ? (
              <ul className="record-list mt-4 max-h-80 overflow-y-auto" aria-label="Records">
                {records.map(({ id, name }) => (
                  <li key={id}>
                    <RouteLink href={link(id)} className="record-button" aria-current={id === activeId ? 'true' : undefined}>{name}</RouteLink>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-copy">No records match your search.</p>}
          </section>}
          {context ? (
            <article className={mode === 'map' ? 'lg:col-span-2' : undefined}>
              <h2 className="section-title">{context.entity.name}</h2>
              {context.entity.description && <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-copy">{context.entity.description}</p>}
              {edge && <div className="workspace-panel mt-4">
                <h3 className="font-semibold">{edge.label}</h3>
                {edge.description && <p className="mt-2 text-sm text-copy">{edge.description}</p>}
                {edge.evidenceRef && <button type="button" className="quiet-link mt-2"
                  onClick={() => { if (edge.evidenceRef) onOpenEvidence(edge.evidenceRef); }}>
                  Open connection evidence
                </button>}
              </div>}
              <h3 className="mt-5 text-sm font-semibold">Related records</h3>
              {context.connectedEntities.length ? (
                <ul className="record-list mt-3">
                  {context.connectedEntities.map(({ entity, relationship }) => (
                    <li key={relationship.id}>
                      <RouteLink href={link(entity.id)} className="record-button justify-between">
                        <span>
                          <span className="font-semibold">{entity.name}</span>
                          {relationship.description && <span className="mt-1 block text-copy">{relationship.description}</span>}
                        </span>
                        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-link" />
                      </RouteLink>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-sm text-copy">No related records are listed.</p>}
              {sources.length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-3 text-sm font-semibold">Sources</h3>
                  <EvidenceList items={sources} label="Sources for this record" onOpen={onOpenEvidence} />
                </div>
              )}
            </article>
          ) : record && <p className="text-sm text-copy">This record is unavailable.</p>}
        </div>
      )}
    </div>
  );
}
