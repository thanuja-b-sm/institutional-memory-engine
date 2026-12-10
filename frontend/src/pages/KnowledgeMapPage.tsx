import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import {
  Building2,
  Check,
  CheckCircle2,
  Compass,
  Crosshair,
  Expand,
  FileSearch,
  FileText,
  GitCommitHorizontal,
  HelpCircle,
  History,
  Maximize2,
  Network,
  RotateCcw,
  Scale,
  Search,
  SlidersHorizontal,
  Sparkles,
  Target,
  TriangleAlert,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { RouteLink } from '../components/common/RouteLink';
import { apiFeedback } from '../services/api/apiClient';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import type {
  EdgeReviewStatus,
  HypothesisStatus,
  KnowledgeEdge,
  KnowledgeGraphFilters,
  KnowledgeGraphResponse,
  KnowledgeNode,
  KnowledgeNodeKind,
  KnowledgeRelationshipType,
} from '../types/knowledgeMap';
import { workspaceHref } from '../utils/workspaceRoute';
import { IncidentKnowledgePanel } from './IncidentKnowledgePanel';
import {
  buildFlowElements,
  computeGraphLayout,
  EPISTEMIC_LABELS,
  NODE_KIND_LABELS,
  prepareDisplayGraph,
  RELATIONSHIP_LABELS,
  REVIEW_STATUS_LABELS,
  type FlowNodeData,
  type GraphExperienceMode,
  type TimelineAxisData,
} from './knowledgeMapLayout';

type FocusDepth = '1' | '2';

function nodeStyle(node: KnowledgeNode): {
  icon: typeof TriangleAlert;
  shapeClass: string;
  minimapColor: string;
  primary: boolean;
} {
  const isConfirmedCause =
    node.kind === 'cause_hypothesis' &&
    (node.epistemicCategory === 'confirmed_explanation' || node.status === 'supported');

  if (isConfirmedCause) {
    return {
      icon: CheckCircle2,
      shapeClass: 'size-11 rounded-full border-2 border-emerald-400 bg-emerald-500/20 text-emerald-200',
      minimapColor: '#34D399',
      primary: true,
    };
  }
  switch (node.kind) {
    case 'incident':
      return {
        icon: TriangleAlert,
        shapeClass: 'size-12 rounded-full border-2 border-amber-400/85 bg-amber-500/18 text-amber-300',
        minimapColor: '#F59E0B',
        primary: true,
      };
    case 'decision':
      return {
        icon: Scale,
        shapeClass: 'size-11 rounded-xl border-2 border-violet-400/80 bg-violet-500/18 text-violet-200',
        minimapColor: '#A78BFA',
        primary: true,
      };
    case 'cause_hypothesis':
      return {
        icon: HelpCircle,
        shapeClass: 'size-10 rotate-45 rounded-lg border-2 border-dashed border-amber-400/80 bg-amber-500/12 text-amber-200',
        minimapColor: '#FBBF24',
        primary: true,
      };
    case 'reassessment':
      return {
        icon: History,
        shapeClass: 'size-10 rounded-full border-2 border-purple-400/80 bg-purple-500/18 text-purple-200',
        minimapColor: '#C084FC',
        primary: true,
      };
    case 'finding':
      return {
        icon: FileSearch,
        shapeClass: 'size-9 rounded-full border border-sky-400/75 bg-sky-500/16 text-sky-300',
        minimapColor: '#60A5FA',
        primary: false,
      };
    case 'department':
      return {
        icon: Building2,
        shapeClass: 'size-9 rounded-full border border-teal-400/70 bg-teal-500/15 text-teal-300',
        minimapColor: '#2DD4BF',
        primary: false,
      };
    case 'responsibility':
      return {
        icon: UserCheck,
        shapeClass: 'size-9 rounded-full border border-cyan-400/70 bg-cyan-500/15 text-cyan-300',
        minimapColor: '#22D3EE',
        primary: false,
      };
    case 'action':
      return {
        icon: Wrench,
        shapeClass: 'size-9 rounded-full border border-emerald-400/70 bg-emerald-500/15 text-emerald-300',
        minimapColor: '#4ADE80',
        primary: false,
      };
    case 'outcome':
      return {
        icon: Target,
        shapeClass: 'size-9 rounded-full border border-emerald-300/70 bg-emerald-500/15 text-emerald-200',
        minimapColor: '#34D399',
        primary: false,
      };
    case 'source':
    case 'passage':
    default:
      return {
        icon: FileText,
        shapeClass: 'size-8 rounded-full border border-slate-500/65 bg-slate-800/85 text-slate-300',
        minimapColor: '#94A3B8',
        primary: false,
      };
  }
}

function KnowledgeEntityNode({ data }: NodeProps) {
  const { node, selected, connected, dimmed, evidenceCount, mode, onExpand } = data as FlowNodeData;
  const visual = nodeStyle(node);
  const Icon = visual.icon;
  const isDiamond = node.kind === 'cause_hypothesis' && !(node.epistemicCategory === 'confirmed_explanation' || node.status === 'supported');
  const isPending = node.status === 'pending_review';
  const isTimeline = mode === 'timeline';

  const handleStyle = isTimeline
    ? { top: 22, opacity: 0 }
    : { top: 22, left: '50%', transform: 'translate(-50%, -50%)', opacity: 0 };

  return (
    <div
      className={`group relative flex w-[148px] flex-col items-center text-center transition-opacity ${
        dimmed ? 'opacity-25' : 'opacity-100'
      }`}
    >
      <Handle
        type="target"
        position={isTimeline ? Position.Left : Position.Top}
        style={handleStyle}
        className="!pointer-events-none !size-2 !border-0 !bg-transparent"
      />
      <div className="relative z-10 flex items-center justify-center">
        <div
          className={`grid place-items-center shadow-sm transition-transform group-hover:scale-105 ${visual.shapeClass} ${
            selected ? 'ring-2 ring-accent ring-offset-2 ring-offset-canvas' : connected ? 'ring-1 ring-link/60' : ''
          }`}
        >
          <Icon className={`${visual.primary ? 'size-5' : 'size-4'} ${isDiamond ? '-rotate-45' : ''}`} aria-hidden="true" />
        </div>
        {isPending && (
          <span
            title="Pending human review"
            className="absolute -right-1 -top-1 size-2.5 rounded-full border border-canvas bg-accent-secondary"
          />
        )}
        {evidenceCount > 0 && node.kind !== 'source' && node.kind !== 'passage' && (
          <span
            title={`${evidenceCount} linked source(s)`}
            className="absolute -bottom-1 -right-2 rounded-full border border-border-subtle bg-surface px-1 text-[9px] font-semibold text-text-muted"
          >
            {evidenceCount}
          </span>
        )}
      </div>

      <span className="mt-1.5 line-clamp-2 max-w-[146px] rounded bg-canvas/85 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-text-main">
        {node.label}
      </span>

      <span className="text-[9.5px] tracking-wide text-text-muted">
        {NODE_KIND_LABELS[node.kind]}
        {node.hasMore && (
          <button
            type="button"
            className="nodrag nopan ml-1 inline-flex items-center gap-0.5 text-link hover:underline"
            onClick={(event) => {
              event.stopPropagation();
              onExpand(node);
            }}
          >
            <Expand className="size-2.5" aria-hidden="true" /> +
          </button>
        )}
      </span>

      <Handle
        type="source"
        position={isTimeline ? Position.Right : Position.Bottom}
        style={handleStyle}
        className="!pointer-events-none !size-2 !border-0 !bg-transparent"
      />
    </div>
  );
}

function TimelineAxisNode({ data }: NodeProps) {
  const { yearLabel, height } = data as TimelineAxisData;
  return (
    <div
      style={{ height, width: 230 }}
      className="pointer-events-none border-l border-border-subtle/50 pl-3 pt-1"
    >
      <span className="inline-block rounded-md border border-border-subtle bg-surface px-2.5 py-0.5 text-xs font-semibold text-link">
        {yearLabel}
      </span>
    </div>
  );
}

const nodeTypes: NodeTypes = {
  knowledgeNode: KnowledgeEntityNode,
  timelineAxis: TimelineAxisNode,
};

function recordLinkForNode(workspace: string, node: KnowledgeNode): string | null {
  if (node.kind === 'incident') {
    return workspaceHref({ page: 'decisions', workspace, records: 'incidents', record: node.id });
  }
  if (node.kind === 'decision') {
    return workspaceHref({ page: 'decisions', workspace, records: 'decisions', record: node.id });
  }
  if (node.kind === 'finding') {
    return workspaceHref({ page: 'overview', workspace, finding: node.id });
  }
  if (node.kind === 'source') {
    return workspaceHref({ page: 'documents', workspace, document: node.id });
  }
  if (node.kind === 'passage' && typeof node.metadata?.sourceId === 'string') {
    return workspaceHref({ page: 'documents', workspace, document: node.metadata.sourceId, passage: node.id });
  }
  return null;
}

function GraphCanvas({
  flowNodes,
  flowEdges,
  fitTrigger,
  onSelectNode,
  onSelectEdge,
  onClearSelection,
  onHoverNode,
  onHoverEdge,
}: {
  flowNodes: Node[];
  flowEdges: Edge[];
  fitTrigger: number;
  onSelectNode: (nodeId: string) => void;
  onSelectEdge: (edgeId: string) => void;
  onClearSelection: () => void;
  onHoverNode: (nodeId: string | null) => void;
  onHoverEdge: (edgeId: string | null) => void;
}) {
  const { fitView } = useReactFlow();
  const lastTrigger = useRef(-1);

  useEffect(() => {
    if (flowNodes.length > 0 && fitTrigger !== lastTrigger.current) {
      lastTrigger.current = fitTrigger;
      const frame = requestAnimationFrame(() => {
        void fitView({ padding: 0.22, duration: 240 });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [fitTrigger, fitView, flowNodes.length]);

  return (
    <ReactFlow
      nodes={flowNodes}
      edges={flowEdges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.22 }}
      minZoom={0.18}
      maxZoom={2}
      nodesDraggable
      onNodeClick={(_event, node) => {
        if (node.type === 'timelineAxis') return;
        onSelectNode(node.id);
      }}
      onNodeMouseEnter={(_event, node) => {
        if (node.type !== 'timelineAxis') onHoverNode(node.id);
      }}
      onNodeMouseLeave={() => onHoverNode(null)}
      onEdgeClick={(_event, edge) => onSelectEdge(edge.id)}
      onEdgeMouseEnter={(_event, edge) => onHoverEdge(edge.id)}
      onEdgeMouseLeave={() => onHoverEdge(null)}
      onPaneClick={onClearSelection}
    >
      <Background color="#1D2635" gap={26} size={1} />
      <Controls className="!border !border-border-subtle !bg-surface !text-text-main [&>button]:!border-border-subtle [&>button]:!bg-surface [&>button]:!fill-text-main hover:[&>button]:!bg-elevated" />
      <MiniMap
        pannable
        zoomable
        bgColor="#121821"
        maskColor="rgba(13, 17, 23, 0.72)"
        className="!rounded-lg !border !border-border-subtle"
        nodeColor={(node) => {
          if (node.type === 'timelineAxis') return 'transparent';
          const entity = (node.data as FlowNodeData | undefined)?.node;
          return entity ? nodeStyle(entity).minimapColor : '#648DFF';
        }}
      />
    </ReactFlow>
  );
}

const ALL_ENTITY_TYPES: KnowledgeNodeKind[] = [
  'incident',
  'finding',
  'decision',
  'cause_hypothesis',
  'department',
  'responsibility',
  'action',
  'outcome',
  'reassessment',
  'source',
];

export function KnowledgeMapPage({
  workspace,
  api,
  canEdit,
  focalKind,
  focalId,
}: {
  workspace: string;
  api: MemoryApi;
  canEdit: boolean;
  focalKind?: KnowledgeNodeKind;
  focalId?: string;
}) {
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [mode, setMode] = useState<GraphExperienceMode>(focalKind && focalId ? 'investigation' : 'network');
  const [entityTypes, setEntityTypes] = useState<KnowledgeNodeKind[]>([]);
  const [relationshipType, setRelationshipType] = useState<KnowledgeRelationshipType | ''>('');
  const [reviewStatus, setReviewStatus] = useState<EdgeReviewStatus | ''>('');
  const [showSources, setShowSources] = useState(true);
  const [showPassages, setShowPassages] = useState(false);
  const [showRejected, setShowRejected] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [focusTarget, setFocusTarget] = useState<{ kind: KnowledgeNodeKind; id: string } | null>(
    focalKind && focalId ? { kind: focalKind, id: focalId } : null,
  );
  const [focusDepth, setFocusDepth] = useState<FocusDepth>('1');

  const [selectedKey, setSelectedKey] = useState<string | null>(
    focalKind && focalId ? `${focalKind}:${focalId}` : null,
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);

  const [refreshTick, setRefreshTick] = useState(0);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [expanding, setExpanding] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionStatus, setActionStatus] = useState('');

  const [causeStatus, setCauseStatus] = useState<HypothesisStatus>('under_investigation');
  const [causeCategory, setCauseCategory] = useState<'hypothesis' | 'confirmed_explanation'>('hypothesis');
  const [causeNote, setCauseNote] = useState('');
  const [savingCause, setSavingCause] = useState(false);

  const searchId = useId();
  const relFilterId = useId();
  const statusFilterId = useId();

  useEffect(() => {
    if (focalKind && focalId) {
      setFocusTarget({ kind: focalKind, id: focalId });
      setMode('investigation');
      setSelectedKey(`${focalKind}:${focalId}`);
      setSelectedEdgeId(null);
    }
  }, [focalKind, focalId]);

  const queryFilters: KnowledgeGraphFilters = useMemo(
    () => ({
      focalKind: mode === 'investigation' && !appliedQuery && focusTarget ? focusTarget.kind : undefined,
      focalId: mode === 'investigation' && !appliedQuery && focusTarget ? focusTarget.id : undefined,
      q: appliedQuery || undefined,
      relationshipTypes: relationshipType ? [relationshipType] : undefined,
      reviewStatuses: reviewStatus ? [reviewStatus] : undefined,
      includePassages: showPassages,
      limit: mode === 'investigation' ? 50 : 75,
    }),
    [appliedQuery, focusTarget, mode, relationshipType, reviewStatus, showPassages],
  );

  const load = useCallback(
    async (signal: AbortSignal) => {
      const base = await api.getKnowledgeGraph(workspace, queryFilters, signal);
      if (mode === 'investigation' && focusTarget && focusDepth === '2' && !appliedQuery) {
        const neighbors = base.nodes
          .filter((n) => n.key !== `${focusTarget.kind}:${focusTarget.id}` && n.kind !== 'passage')
          .slice(0, 6);
        if (neighbors.length > 0) {
          const extras = await Promise.all(
            neighbors.map((neighbor) =>
              api.getKnowledgeGraph(
                workspace,
                {
                  focalKind: neighbor.kind,
                  focalId: neighbor.id,
                  relationshipTypes: relationshipType ? [relationshipType] : undefined,
                  reviewStatuses: reviewStatus ? [reviewStatus] : undefined,
                  includePassages: showPassages,
                  limit: 20,
                },
                signal,
              ),
            ),
          );
          const nodeMap = new Map(base.nodes.map((n) => [n.key, n]));
          const edgeMap = new Map(base.edges.map((e) => [e.id, e]));
          for (const extra of extras) {
            for (const n of extra.nodes) {
              if (!nodeMap.has(n.key)) nodeMap.set(n.key, n);
            }
            for (const e of extra.edges) edgeMap.set(e.id, e);
          }
          return { ...base, nodes: [...nodeMap.values()], edges: [...edgeMap.values()] };
        }
      }
      return base;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, workspace, queryFilters, mode, focusTarget, focusDepth, appliedQuery, relationshipType, reviewStatus, showPassages, refreshTick],
  );

  const { data, failed, retry, update } = useRequest<KnowledgeGraphResponse>(load);

  const handleExpandNode = useCallback(
    async (node: KnowledgeNode) => {
      if (expanding) return;
      setExpanding(true);
      setActionError('');
      setActionStatus('');
      try {
        const controller = new AbortController();
        const expanded = await api.getKnowledgeGraph(
          workspace,
          {
            focalKind: node.kind,
            focalId: node.id,
            relationshipTypes: relationshipType ? [relationshipType] : undefined,
            reviewStatuses: reviewStatus ? [reviewStatus] : undefined,
            includePassages: showPassages,
            limit: 35,
          },
          controller.signal,
        );
        update((current) => {
          const nodeMap = new Map(current.nodes.map((n) => [n.key, n]));
          for (const next of expanded.nodes) {
            const prev = nodeMap.get(next.key);
            nodeMap.set(next.key, next.key === node.key ? { ...next, hasMore: false } : prev ?? next);
          }
          const edgeMap = new Map(current.edges.map((e) => [e.id, e]));
          for (const nextEdge of expanded.edges) edgeMap.set(nextEdge.id, nextEdge);
          return { ...current, nodes: [...nodeMap.values()], edges: [...edgeMap.values()] };
        });
        setSelectedKey(node.key);
        setSelectedEdgeId(null);
        setActionStatus(`Expanded connections for ${node.label}.`);
      } catch (failure) {
        setActionError(apiFeedback(failure, 'Couldn’t expand node connections.'));
      } finally {
        setExpanding(false);
      }
    },
    [api, expanding, relationshipType, reviewStatus, showPassages, update, workspace],
  );

  const rawNodes = data?.nodes ?? [];
  const rawEdges = data?.edges ?? [];
  const rawNodeByKey = useMemo(() => new Map(rawNodes.map((n) => [n.key, n])), [rawNodes]);

  const effectiveShowRejected =
    showRejected || reviewStatus === 'rejected' || reviewStatus === 'superseded';

  const displayGraph = useMemo(
    () =>
      prepareDisplayGraph(rawNodes, rawEdges, {
        showSources,
        showPassages,
        showRejected: effectiveShowRejected,
        entityTypes,
        focalKey: mode === 'investigation' && focusTarget ? `${focusTarget.kind}:${focusTarget.id}` : data?.focalKey,
      }),
    [rawNodes, rawEdges, showSources, showPassages, effectiveShowRejected, entityTypes, mode, focusTarget, data?.focalKey],
  );

  // Positions depend ONLY on display nodes/edges, mode, and focalKey (never selection/hover)
  const computedLayout = useMemo(
    () =>
      computeGraphLayout(
        displayGraph.nodes,
        displayGraph.edges,
        mode,
        mode === 'investigation' && focusTarget ? `${focusTarget.kind}:${focusTarget.id}` : data?.focalKey,
      ),
    [displayGraph.nodes, displayGraph.edges, mode, focusTarget, data?.focalKey],
  );

  const activeHighlightKey = hoveredKey ?? selectedKey;
  const { flowNodes, flowEdges } = useMemo(
    () =>
      buildFlowElements(
        displayGraph.nodes,
        displayGraph.edges,
        computedLayout,
        displayGraph.groupedEvidenceByNode,
        mode,
        activeHighlightKey,
        selectedEdgeId,
        hoveredEdgeId,
        (n) => void handleExpandNode(n),
      ),
    [
      displayGraph.nodes,
      displayGraph.edges,
      computedLayout,
      displayGraph.groupedEvidenceByNode,
      mode,
      activeHighlightKey,
      selectedEdgeId,
      hoveredEdgeId,
      handleExpandNode,
    ],
  );

  const selectedNode = useMemo(() => rawNodeByKey.get(selectedKey ?? '') ?? null, [rawNodeByKey, selectedKey]);
  const selectedEdge = useMemo(
    () => rawEdges.find((e) => e.id === selectedEdgeId) ?? null,
    [rawEdges, selectedEdgeId],
  );
  const inspectorOpen = Boolean(selectedNode || selectedEdge);

  const selectedNodeConnectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return rawEdges.filter((e) => e.sourceKey === selectedNode.key || e.targetKey === selectedNode.key);
  }, [rawEdges, selectedNode]);

  useEffect(() => {
    if (selectedNode?.kind === 'cause_hypothesis') {
      setCauseStatus((selectedNode.status as HypothesisStatus) || 'under_investigation');
      setCauseCategory(
        selectedNode.epistemicCategory === 'confirmed_explanation' ? 'confirmed_explanation' : 'hypothesis',
      );
      setCauseNote('');
    }
  }, [selectedNode]);

  const pendingCount = useMemo(
    () => displayGraph.edges.filter((e) => e.reviewStatus === 'pending_review').length,
    [displayGraph.edges],
  );

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setAppliedQuery(searchInput.trim());
    setSelectedEdgeId(null);
    setFitTrigger((t) => t + 1);
  }

  function switchExperienceMode(nextMode: GraphExperienceMode) {
    setMode(nextMode);
    if (nextMode === 'investigation') {
      if (selectedNode) {
        setFocusTarget({ kind: selectedNode.kind, id: selectedNode.id });
      } else if (!focusTarget && rawNodes.length > 0) {
        const preferred = rawNodes.find((n) => n.kind === 'incident') ?? rawNodes[0];
        setFocusTarget({ kind: preferred.kind, id: preferred.id });
        setSelectedKey(preferred.key);
      }
    } else if (nextMode === 'network') {
      setFocusTarget(null);
    }
    setFitTrigger((t) => t + 1);
  }

  function focusOnNode(node: KnowledgeNode) {
    setFocusTarget({ kind: node.kind, id: node.id });
    setFocusDepth('1');
    setMode('investigation');
    setAppliedQuery('');
    setSearchInput('');
    setSelectedKey(node.key);
    setSelectedEdgeId(null);
    setFitTrigger((t) => t + 1);
  }

  async function runExtractKnowledge() {
    if (extracting) return;
    setExtracting(true);
    setActionError('');
    setActionStatus('');
    try {
      const res = await api.extractWorkspaceKnowledge(workspace);
      setActionStatus(
        `Extracted ${res.createdEntities} candidate entities and ${res.proposedEdges} pending-review relationships (${res.model}).`,
      );
      setRefreshTick((t) => t + 1);
      setFitTrigger((t) => t + 1);
    } catch (failure) {
      setActionError(apiFeedback(failure, 'Couldn’t extract knowledge entities from workspace documents.'));
    } finally {
      setExtracting(false);
    }
  }

  async function reviewEdge(edge: KnowledgeEdge, decision: 'approve' | 'reject' | 'supersede') {
    setActionError('');
    setActionStatus('');
    try {
      const updated = await api.reviewKnowledgeEdge(workspace, edge.id, { decision });
      update((current) => ({
        ...current,
        edges: current.edges.map((item) => (item.id === updated.id ? updated : item)),
      }));
      setActionStatus(`Relationship marked ${REVIEW_STATUS_LABELS[updated.reviewStatus].toLowerCase()}.`);
    } catch (failure) {
      setActionError(apiFeedback(failure, 'Couldn’t update the relationship.'));
    }
  }

  async function saveCauseReview(event: FormEvent) {
    event.preventDefault();
    if (!selectedNode || selectedNode.kind !== 'cause_hypothesis' || savingCause) return;
    setSavingCause(true);
    setActionError('');
    setActionStatus('');
    try {
      await api.reviewCauseHypothesis(workspace, selectedNode.id, {
        assessmentStatus: causeStatus,
        epistemicCategory: causeCategory,
        note: causeNote.trim() || undefined,
      });
      setCauseNote('');
      setActionStatus('Cause hypothesis assessment updated.');
      setRefreshTick((t) => t + 1);
    } catch (failure) {
      setActionError(apiFeedback(failure, 'Couldn’t update hypothesis status.'));
    } finally {
      setSavingCause(false);
    }
  }

  function toggleEntityTypeFilter(kind: KnowledgeNodeKind) {
    setEntityTypes((prev) =>
      prev.includes(kind) ? prev.filter((item) => item !== kind) : [...prev, kind],
    );
  }

  if (failed) {
    return (
      <PageState error retry={retry}>
        Couldn’t load the Organizational Knowledge Map.
      </PageState>
    );
  }

  const filterCount =
    entityTypes.length +
    (relationshipType ? 1 : 0) +
    (reviewStatus ? 1 : 0) +
    (!showSources ? 1 : 0) +
    (showPassages ? 1 : 0) +
    (showRejected ? 1 : 0);

  const selectedFindingRefs =
    selectedNode?.kind === 'finding' && Array.isArray(selectedNode.metadata?.evidenceRefs)
      ? (selectedNode.metadata.evidenceRefs as Array<{
          sourceId?: string;
          documentTitle?: string;
          sourceChunkId?: number;
          pageNumber?: number;
          excerpt?: string;
        }>)
      : [];

  return (
    <div className="page">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeading title="Knowledge Map">
          Connect incidents, findings, decisions, causes, and evidence across documents over time.
        </PageHeading>
      </div>

      {/* Simple, Focused Toolbar */}
      <section className="mt-5 space-y-2.5" aria-label="Knowledge Map controls">
        <div className="flex flex-wrap items-center gap-2">
          <search className="min-w-[14rem] flex-1">
            <form className="flex items-center gap-1.5" onSubmit={submitSearch}>
              <label htmlFor={searchId} className="sr-only">Search network</label>
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" aria-hidden="true" />
                <input
                  id={searchId}
                  type="search"
                  className="field min-h-10 w-full pl-9"
                  placeholder="Search entities, incidents, lots, or causes…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
              <button type="submit" className="action action-primary min-h-10 px-3 py-1.5 text-xs">
                Search
              </button>
              {appliedQuery && (
                <button
                  type="button"
                  className="action min-h-10 px-2.5 py-1.5 text-xs"
                  onClick={() => {
                    setSearchInput('');
                    setAppliedQuery('');
                    setFitTrigger((t) => t + 1);
                  }}
                >
                  Clear
                </button>
              )}
            </form>
          </search>

          {/* Three Distinct Exploration Experiences */}
          <div className="inline-flex rounded-lg border border-border-subtle bg-surface p-0.5" role="group" aria-label="Graph exploration mode">
            <button
              type="button"
              aria-pressed={mode === 'network'}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                mode === 'network' ? 'bg-elevated text-text-main' : 'text-text-muted hover:text-text-main'
              }`}
              onClick={() => switchExperienceMode('network')}
            >
              <Compass className="mr-1 inline size-3.5" aria-hidden="true" /> Network
            </button>
            <button
              type="button"
              aria-pressed={mode === 'investigation'}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                mode === 'investigation' ? 'bg-elevated text-text-main' : 'text-text-muted hover:text-text-main'
              }`}
              onClick={() => switchExperienceMode('investigation')}
            >
              <Crosshair className="mr-1 inline size-3.5" aria-hidden="true" /> Investigation
            </button>
            <button
              type="button"
              aria-pressed={mode === 'timeline'}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                mode === 'timeline' ? 'bg-elevated text-text-main' : 'text-text-muted hover:text-text-main'
              }`}
              onClick={() => switchExperienceMode('timeline')}
            >
              <GitCommitHorizontal className="mr-1 inline size-3.5" aria-hidden="true" /> Timeline
            </button>
          </div>

          <button
            type="button"
            className="action min-h-10 px-3 py-1.5 text-xs"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" /> Filters
            {filterCount > 0 && (
              <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-link">{filterCount}</span>
            )}
          </button>

          {canEdit && (
            <button
              type="button"
              className="action min-h-10 px-3 py-1.5 text-xs"
              disabled={extracting}
              onClick={() => void runExtractKnowledge()}
            >
              <Sparkles className="size-3.5 text-link" aria-hidden="true" />
              {extracting ? 'Extracting…' : 'Discover links'}
            </button>
          )}

          <button type="button" className="action min-h-10 px-2.5 py-1.5 text-xs" onClick={() => setFitTrigger((t) => t + 1)}>
            <Maximize2 className="size-3.5" aria-hidden="true" /> Fit view
          </button>

          <button
            type="button"
            className="action min-h-10 px-2.5 py-1.5 text-xs"
            onClick={() => {
              setFocusTarget(null);
              setMode('network');
              setEntityTypes([]);
              setRelationshipType('');
              setReviewStatus('');
              setRefreshTick((t) => t + 1);
              setFitTrigger((t) => t + 1);
            }}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" /> Reset
          </button>
        </div>

        {/* Collapsible Filters Popover */}
        {filtersOpen && (
          <div className="space-y-3 rounded-xl border border-border-subtle bg-surface p-4">
            <div>
              <p className="text-xs font-semibold text-text-muted">Entity types</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ALL_ENTITY_TYPES.map((kind) => {
                  const active = entityTypes.includes(kind);
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleEntityTypeFilter(kind)}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        active
                          ? 'border-link bg-elevated text-text-main'
                          : 'border-border-subtle bg-canvas text-text-muted hover:text-text-main'
                      }`}
                    >
                      {NODE_KIND_LABELS[kind]}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="grid gap-1">
                <label htmlFor={relFilterId} className="text-xs font-semibold text-text-muted">Relationship</label>
                <select
                  id={relFilterId}
                  className="field min-h-10 text-xs"
                  value={relationshipType}
                  onChange={(e) => setRelationshipType(e.target.value as KnowledgeRelationshipType | '')}
                >
                  <option value="">All relationships</option>
                  {(Object.keys(RELATIONSHIP_LABELS) as KnowledgeRelationshipType[]).map((rel) => (
                    <option key={rel} value={rel}>{RELATIONSHIP_LABELS[rel]}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1">
                <label htmlFor={statusFilterId} className="text-xs font-semibold text-text-muted">Approval status</label>
                <select
                  id={statusFilterId}
                  className="field min-h-10 text-xs"
                  value={reviewStatus}
                  onChange={(e) => setReviewStatus(e.target.value as EdgeReviewStatus | '')}
                >
                  <option value="">All statuses</option>
                  {(Object.keys(REVIEW_STATUS_LABELS) as EdgeReviewStatus[]).map((st) => (
                    <option key={st} value={st}>{REVIEW_STATUS_LABELS[st]}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col justify-end gap-2 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-action"
                    checked={showSources}
                    onChange={(e) => setShowSources(e.target.checked)}
                  />
                  Show source documents
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-action"
                    checked={showPassages}
                    onChange={(e) => setShowPassages(e.target.checked)}
                  />
                  Expand passage nodes
                </label>
              </div>
              <div className="flex flex-col justify-end gap-2 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-action"
                    checked={showRejected}
                    onChange={(e) => setShowRejected(e.target.checked)}
                  />
                  Show rejected / superseded links
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Minimal Status & Investigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
          <div className="flex flex-wrap items-center gap-3" role="status">
            <span>
              <strong className="text-text-main">{displayGraph.nodes.length}</strong> entities ·{' '}
              <strong className="text-text-main">{displayGraph.edges.length}</strong> relationships
            </span>
            {pendingCount > 0 && (
              <span className="rounded-full border border-accent-secondary/40 bg-accent-secondary/10 px-2 py-0.5 text-[11px] text-accent-secondary">
                {pendingCount} pending review
              </span>
            )}
            {displayGraph.hiddenSourceCount > 0 && (
              <button type="button" className="quiet-link text-xs" onClick={() => setShowSources(true)}>
                Show sources ({displayGraph.hiddenSourceCount})
              </button>
            )}
          </div>

          {mode === 'investigation' && focusTarget && (
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Investigating:{' '}
                <strong className="text-text-main">
                  {rawNodeByKey.get(`${focusTarget.kind}:${focusTarget.id}`)?.label ?? focusTarget.id}
                </strong>
              </span>
              {(['1', '2'] as FocusDepth[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={focusDepth === d}
                  onClick={() => {
                    setFocusDepth(d);
                    setFitTrigger((t) => t + 1);
                  }}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    focusDepth === d ? 'bg-elevated text-link' : 'text-text-muted hover:text-text-main'
                  }`}
                >
                  {d} hop{d === '2' ? 's' : ''}
                </button>
              ))}
              <button
                type="button"
                className="quiet-link text-xs"
                onClick={() => switchExperienceMode('network')}
              >
                Full network
              </button>
            </div>
          )}
        </div>
      </section>

      {actionStatus && <p role="status" className="mt-2.5 text-sm text-link">{actionStatus}</p>}
      {actionError && <p role="alert" className="mt-2.5 text-sm text-feedback">{actionError}</p>}

      {/* Main Graph Canvas + Collapsible Contextual Inspector */}
      <div
        className={`mt-4 grid items-start gap-5 ${
          inspectorOpen ? 'lg:grid-cols-[minmax(0,1fr)_minmax(22rem,27rem)]' : 'grid-cols-1'
        }`}
      >
        <div className="space-y-3">
          <div className="ime-graph h-[39rem] w-full overflow-hidden rounded-xl border border-border-subtle bg-canvas">
            {!data ? (
              <div className="grid h-full place-items-center text-sm text-text-muted">Loading Knowledge Network…</div>
            ) : displayGraph.nodes.length === 0 ? (
              <div className="grid h-full place-items-center px-6 text-center">
                <div className="max-w-md space-y-3">
                  <Network className="mx-auto size-8 text-link" aria-hidden="true" />
                  <p className="text-sm font-semibold">No matching records in this view</p>
                  <p className="text-xs text-text-muted">
                    {rawNodes.length > 0
                      ? 'Adjust your filters or show source documents to explore workspace records.'
                      : 'Upload documents or log incidents and decisions to build your organizational knowledge graph.'}
                  </p>
                  {rawNodes.length > 0 && (
                    <button
                      type="button"
                      className="action action-primary mx-auto"
                      onClick={() => {
                        setEntityTypes([]);
                        setShowSources(true);
                        setRelationshipType('');
                        setReviewStatus('');
                      }}
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ReactFlowProvider>
                <GraphCanvas
                  flowNodes={flowNodes}
                  flowEdges={flowEdges}
                  fitTrigger={fitTrigger}
                  onSelectNode={(nodeId) => {
                    setSelectedKey(nodeId);
                    setSelectedEdgeId(null);
                  }}
                  onSelectEdge={(edgeId) => setSelectedEdgeId(edgeId)}
                  onClearSelection={() => {
                    setSelectedKey(null);
                    setSelectedEdgeId(null);
                  }}
                  onHoverNode={setHoveredKey}
                  onHoverEdge={setHoveredEdgeId}
                />
              </ReactFlowProvider>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 bg-emerald-400" aria-hidden="true" /> Confirmed cause
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-amber-400" aria-hidden="true" /> Possible cause / pending
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 bg-orange-400" aria-hidden="true" /> Contradiction
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-5 bg-slate-500" aria-hidden="true" /> Cross-record / evidence
              </span>
            </div>
            <span>Hover to preview relationships · Click any node or edge to inspect</span>
          </div>

          {displayGraph.nodes.length > 0 && (
            <details className="rounded-xl border border-border-subtle bg-surface p-4">
              <summary className="cursor-pointer text-sm font-semibold">
                Accessible entities & relationships index ({displayGraph.nodes.length} entities, {displayGraph.edges.length} links)
              </summary>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <ul className="record-list">
                  {displayGraph.nodes.map((n) => (
                    <li key={n.key}>
                      <button
                        type="button"
                        aria-current={selectedKey === n.key ? 'true' : undefined}
                        className="record-button justify-between py-2 text-xs"
                        onClick={() => {
                          setSelectedKey(n.key);
                          setSelectedEdgeId(null);
                        }}
                      >
                        <span className="truncate font-medium">{n.label}</span>
                        <span className="shrink-0 text-text-muted">{NODE_KIND_LABELS[n.kind]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <ul className="record-list">
                  {displayGraph.edges.map((edge) => (
                    <li key={edge.id}>
                      <button
                        type="button"
                        aria-current={selectedEdgeId === edge.id ? 'true' : undefined}
                        className="record-button justify-between py-2 text-xs"
                        onClick={() => setSelectedEdgeId(edge.id)}
                      >
                        <span className="truncate">
                          {rawNodeByKey.get(edge.sourceKey)?.label ?? edge.sourceId} →{' '}
                          {RELATIONSHIP_LABELS[edge.relationshipType]} →{' '}
                          {rawNodeByKey.get(edge.targetKey)?.label ?? edge.targetId}
                        </span>
                        <span className="shrink-0 text-text-muted">{REVIEW_STATUS_LABELS[edge.reviewStatus]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </div>

        {/* Collapsible Contextual Inspector */}
        {inspectorOpen && (
          <aside className="workspace-panel space-y-4" aria-label="Selected record details">
            <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">Inspector</span>
              <button
                type="button"
                aria-label="Close inspector"
                className="inline-flex size-8 items-center justify-center rounded-md text-text-muted hover:bg-elevated hover:text-text-main"
                onClick={() => {
                  setSelectedKey(null);
                  setSelectedEdgeId(null);
                }}
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {selectedEdge ? (
              <div className="space-y-4">
                <div>
                  <span className="inline-block rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-xs font-semibold text-link">
                    Relationship · {EPISTEMIC_LABELS[selectedEdge.epistemicCategory]}
                  </span>
                  <h2 className="mt-2 text-lg font-semibold">{RELATIONSHIP_LABELS[selectedEdge.relationshipType]}</h2>
                  <p className="mt-1 text-xs text-text-muted">
                    Status: {REVIEW_STATUS_LABELS[selectedEdge.reviewStatus]} · Origin: {selectedEdge.origin.toUpperCase()}
                  </p>
                </div>
                {selectedEdge.rationale && <p className="text-sm text-copy">{selectedEdge.rationale}</p>}
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    className="quiet-link"
                    onClick={() => {
                      setSelectedKey(selectedEdge.sourceKey);
                      setSelectedEdgeId(null);
                    }}
                  >
                    {rawNodeByKey.get(selectedEdge.sourceKey)?.label ?? selectedEdge.sourceId}
                  </button>
                  <span aria-hidden="true">→</span>
                  <button
                    type="button"
                    className="quiet-link"
                    onClick={() => {
                      setSelectedKey(selectedEdge.targetKey);
                      setSelectedEdgeId(null);
                    }}
                  >
                    {rawNodeByKey.get(selectedEdge.targetKey)?.label ?? selectedEdge.targetId}
                  </button>
                </div>
                {selectedEdge.evidence.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Evidence provenance</h3>
                    <ul className="mt-2 space-y-2 text-xs">
                      {selectedEdge.evidence.map((ev) => (
                        <li key={ev.id} className="rounded-lg border border-border-subtle bg-elevated p-2.5">
                          <span className="font-semibold text-link">{ev.evidenceRole}</span>
                          {ev.quote && <p className="mt-1 text-copy">“{ev.quote}”</p>}
                          {ev.sourceId && ev.sourceChunkId && (
                            <RouteLink
                              className="quiet-link mt-1 text-xs"
                              href={workspaceHref({
                                page: 'documents',
                                workspace,
                                document: ev.sourceId,
                                passage: String(ev.sourceChunkId),
                              })}
                            >
                              Open {ev.documentTitle ?? 'passage'}
                            </RouteLink>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {canEdit && selectedEdge.origin !== 'system' && selectedEdge.reviewStatus === 'pending_review' && (
                  <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3">
                    <button type="button" className="action action-primary" onClick={() => void reviewEdge(selectedEdge, 'approve')}>
                      <Check className="size-4" aria-hidden="true" /> Approve relationship
                    </button>
                    <button type="button" className="action action-danger" onClick={() => void reviewEdge(selectedEdge, 'reject')}>
                      <X className="size-4" aria-hidden="true" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ) : selectedNode?.kind === 'incident' && selectedNode.subtitle !== 'Candidate incident' ? (
              <IncidentKnowledgePanel
                key={selectedNode.id}
                workspace={workspace}
                node={selectedNode}
                api={api}
                canEdit={canEdit}
                connectedEdges={selectedNodeConnectedEdges}
                nodeByKey={rawNodeByKey}
                groupedEvidence={displayGraph.groupedEvidenceByNode[selectedNode.key] ?? []}
                isFocused={mode === 'investigation' && focusTarget?.kind === 'incident' && focusTarget.id === selectedNode.id}
                onFocusNode={focusOnNode}
                onGraphChanged={() => setRefreshTick((t) => t + 1)}
                onSelectNodeKey={(key) => {
                  setSelectedKey(key);
                  setSelectedEdgeId(null);
                }}
              />
            ) : selectedNode ? (
              <div className="space-y-4">
                <div>
                  <span className="inline-block rounded-md border border-border-subtle bg-elevated px-2 py-0.5 text-xs font-semibold text-link">
                    {NODE_KIND_LABELS[selectedNode.kind]} · {EPISTEMIC_LABELS[selectedNode.epistemicCategory]}
                  </span>
                  <h2 className="mt-2 text-lg font-semibold">{selectedNode.label}</h2>
                  {selectedNode.status && (
                    <p className="mt-1 text-xs text-text-muted">Status: {selectedNode.status.replaceAll('_', ' ')}</p>
                  )}
                </div>
                {selectedNode.description && (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-copy">{selectedNode.description}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="action" onClick={() => focusOnNode(selectedNode)}>
                    <Crosshair className="size-4" aria-hidden="true" /> Investigate neighborhood
                  </button>
                  {selectedNode.hasMore && (
                    <button type="button" className="action" disabled={expanding} onClick={() => void handleExpandNode(selectedNode)}>
                      <Expand className="size-4" aria-hidden="true" /> Expand
                    </button>
                  )}
                  {recordLinkForNode(workspace, selectedNode) && selectedNode.subtitle !== 'Candidate incident' && selectedNode.subtitle !== 'Candidate decision' && (
                    <RouteLink className="action action-primary" href={recordLinkForNode(workspace, selectedNode)!}>
                      Open record
                    </RouteLink>
                  )}
                </div>

                {selectedNodeConnectedEdges.length > 0 && (
                  <section className="space-y-2 border-t border-border-subtle pt-3" aria-label="Connected relationships">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Connections ({selectedNodeConnectedEdges.length})
                    </h3>
                    <ul className="space-y-1.5 text-xs">
                      {selectedNodeConnectedEdges.map((edge) => {
                        const otherKey = edge.sourceKey === selectedNode.key ? edge.targetKey : edge.sourceKey;
                        const other = rawNodeByKey.get(otherKey);
                        return (
                          <li key={edge.id} className="flex items-center justify-between gap-2 rounded-md border border-border-subtle bg-elevated px-2.5 py-1.5">
                            <button
                              type="button"
                              className="quiet-link truncate text-left text-xs"
                              onClick={() => {
                                setSelectedKey(otherKey);
                                setSelectedEdgeId(null);
                              }}
                            >
                              {other?.label ?? otherKey}
                            </button>
                            <span className="shrink-0 text-[11px] text-text-muted">
                              {RELATIONSHIP_LABELS[edge.relationshipType]}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {selectedFindingRefs.length > 0 && (
                  <section className="space-y-2 border-t border-border-subtle pt-3" aria-label="Passage citations">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Passage citations ({selectedFindingRefs.length})
                    </h3>
                    <ul className="space-y-1.5 text-xs">
                      {selectedFindingRefs.map((ref, idx) => (
                        <li key={`${ref.sourceId}-${ref.sourceChunkId}-${idx}`} className="rounded-md border border-border-subtle bg-elevated p-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-text-main">
                              {ref.documentTitle ?? 'Source'}{ref.pageNumber ? ` (p. ${ref.pageNumber})` : ''}
                            </span>
                            {ref.sourceId && (
                              <RouteLink
                                className="quiet-link shrink-0 text-[11px]"
                                href={workspaceHref({
                                  page: 'documents',
                                  workspace,
                                  document: ref.sourceId,
                                  passage: ref.sourceChunkId ? String(ref.sourceChunkId) : undefined,
                                })}
                              >
                                View passage
                              </RouteLink>
                            )}
                          </div>
                          {ref.excerpt && <p className="mt-1 line-clamp-3 text-text-muted">“{ref.excerpt}”</p>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {(displayGraph.groupedEvidenceByNode[selectedNode.key] ?? []).length > 0 && selectedFindingRefs.length === 0 && (
                  <section className="space-y-2 border-t border-border-subtle pt-3" aria-label="Supporting sources">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                      Supporting sources ({displayGraph.groupedEvidenceByNode[selectedNode.key].length})
                    </h3>
                    <ul className="space-y-1.5 text-xs">
                      {displayGraph.groupedEvidenceByNode[selectedNode.key].map((ev) => {
                        const srcId = typeof ev.metadata?.sourceId === 'string' ? ev.metadata.sourceId : ev.kind === 'source' ? ev.id : undefined;
                        const pasId = ev.kind === 'passage' ? ev.id : undefined;
                        return (
                          <li key={ev.key} className="rounded-md border border-border-subtle bg-elevated p-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-text-main">{ev.label}</span>
                              {srcId && (
                                <RouteLink
                                  className="quiet-link shrink-0 text-[11px]"
                                  href={workspaceHref({ page: 'documents', workspace, document: srcId, passage: pasId })}
                                >
                                  View evidence
                                </RouteLink>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {canEdit && selectedNode.kind === 'cause_hypothesis' && (
                  <form onSubmit={(e) => void saveCauseReview(e)} className="space-y-3 border-t border-border-subtle pt-4">
                    <h3 className="text-sm font-semibold">Review cause hypothesis</h3>
                    <div className="grid gap-1">
                      <label htmlFor="cause-status" className="text-xs font-semibold">Assessment status</label>
                      <select
                        id="cause-status"
                        className="field text-sm"
                        value={causeStatus}
                        onChange={(e) => setCauseStatus(e.target.value as HypothesisStatus)}
                      >
                        <option value="under_investigation">Under investigation</option>
                        <option value="supported">Supported</option>
                        <option value="inconclusive">Inconclusive</option>
                        <option value="rejected">Rejected</option>
                        <option value="superseded">Superseded</option>
                      </select>
                    </div>
                    <div className="grid gap-1">
                      <label htmlFor="cause-cat" className="text-xs font-semibold">Evidence category</label>
                      <select
                        id="cause-cat"
                        className="field text-sm"
                        value={causeCategory}
                        onChange={(e) => setCauseCategory(e.target.value as 'hypothesis' | 'confirmed_explanation')}
                      >
                        <option value="hypothesis">Hypothesis</option>
                        <option value="confirmed_explanation">Confirmed explanation</option>
                      </select>
                    </div>
                    <div className="grid gap-1">
                      <label htmlFor="cause-note" className="text-xs font-semibold">Review note (optional)</label>
                      <textarea
                        id="cause-note"
                        rows={2}
                        className="field text-sm"
                        value={causeNote}
                        onChange={(e) => setCauseNote(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="action action-primary" disabled={savingCause}>
                      {savingCause ? 'Saving…' : 'Update assessment'}
                    </button>
                  </form>
                )}
              </div>
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
}
