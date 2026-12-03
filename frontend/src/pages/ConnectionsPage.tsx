import { lazy, Suspense, useCallback, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { EvidenceList } from '../components/common/EvidenceList';
import { getEntityContext, searchEntities } from '../services/memoryService';
import { useRequest } from '../services/useRequest';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { EvidenceReference, GraphData } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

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
  const [showMap, setShowMap] = useState(false);
  const records = query.trim() ? searchEntities(graph.entities, query, graph.entities.length) : graph.entities;
  const activeId = record ?? records[0]?.id;
  const context = activeId ? getEntityContext(activeId, graph.entities, graph.relationships) : null;
  const link = (id: string) => workspaceHref({ page: 'connections', workspace: organizationId, record: id });
  const moveToRecord = (id: string) => { window.location.hash = link(id); };
  const sources = context?.entity.evidenceRefs.map((reference) => ({ reference })) ?? [];

  return (
    <div className="page">
      <PageHeading title="Related records" actions={graph.entities.length > 0 && (
        <button type="button" className="action" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      )}>
        Follow a decision, event, or document to related records.
      </PageHeading>
      {showMap && (
        <div className="mt-5 h-80 overflow-hidden rounded-xl border border-border-subtle sm:h-96">
          <Suspense fallback={<p className="p-4 text-copy" role="status">Loading map…</p>}>
            <Map
              entities={graph.entities}
              relationships={graph.relationships}
              selectedEntityId={activeId ?? null}
              selectedEdgeId={null}
              onSelectNode={moveToRecord}
            />
          </Suspense>
        </div>
      )}
      {graph.entities.length === 0 ? (
        <p className="section-space text-copy">There are no connected records yet.</p>
      ) : (
        <div className="workspace-columns section-space">
          <section>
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
                    <a href={link(id)} className="record-button" aria-current={id === activeId ? 'true' : undefined}>{name}</a>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-copy">No records match your search.</p>}
          </section>
          {context ? (
            <article>
              <h2 className="section-title">{context.entity.name}</h2>
              {context.entity.description && <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-copy">{context.entity.description}</p>}
              <h3 className="mt-5 text-sm font-semibold">Related records</h3>
              {context.connectedEntities.length ? (
                <ul className="record-list mt-3">
                  {context.connectedEntities.map(({ entity, relationship }) => (
                    <li key={relationship.id}>
                      <a href={link(entity.id)} className="record-button justify-between">
                        <span>
                          <span className="font-semibold">{entity.name}</span>
                          {relationship.description && <span className="mt-1 block text-copy">{relationship.description}</span>}
                        </span>
                        <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-link" />
                      </a>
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
