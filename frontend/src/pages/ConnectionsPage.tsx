import { useCallback, useState } from 'react';
import { useRequest } from '../services/useRequest';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { EvidenceReference, GraphData } from '../types/memory';
import { KnowledgeGraphPage } from './KnowledgeGraphPage';

interface ConnectionsPageProps {
  organizationId: string;
  record?: string;
  api: MemoryApi;
  onOpenEvidence: (reference: EvidenceReference) => void;
}

export default function ConnectionsPage({ organizationId, record, api, onOpenEvidence }: ConnectionsPageProps) {
  const load = useCallback((signal: AbortSignal) => api.getGraph(organizationId, signal), [api, organizationId]);
  const { data, failed, retry } = useRequest(load);
  if (failed) {
    return <div className="p-6" role="alert">
      <p>Couldn’t load connections.</p>
      <button type="button" className="mt-3 text-[#A9C1FF] underline" onClick={retry}>Try again</button>
    </div>;
  }
  if (!data) return <p className="p-6" role="status">Loading connections…</p>;
  return <Connections key={record ?? ''} graph={data} record={record} onOpenEvidence={onOpenEvidence} />;
}

function Connections({ graph, record, onOpenEvidence }: {
  graph: GraphData;
  record?: string;
  onOpenEvidence: ConnectionsPageProps['onOpenEvidence'];
}) {
  const [entityId, setEntityId] = useState(graph.entities.find(({ id }) => id === record)?.id ?? null);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  return <KnowledgeGraphPage
    entities={graph.entities}
    relationships={graph.relationships}
    selectedEntityId={entityId}
    selectedEdgeId={edgeId}
    onSelectEntity={setEntityId}
    onSelectEdge={setEdgeId}
    onOpenEvidence={onOpenEvidence}
  />;
}
