import { MarkerType, type Edge, type Node } from '@xyflow/react';
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type {
  EdgeReviewStatus,
  EpistemicCategory,
  KnowledgeEdge,
  KnowledgeNode,
  KnowledgeNodeKind,
  KnowledgeRelationshipType,
} from '../types/knowledgeMap';

export const NODE_KIND_LABELS: Record<KnowledgeNodeKind, string> = {
  incident: 'Incident',
  finding: 'Finding',
  decision: 'Decision',
  cause_hypothesis: 'Cause',
  source: 'Source',
  passage: 'Passage',
  department: 'Team',
  responsibility: 'Responsibility',
  action: 'Action',
  outcome: 'Outcome',
  reassessment: 'Reassessment',
};

export const RELATIONSHIP_LABELS: Record<KnowledgeRelationshipType, string> = {
  INCIDENT_SIMILAR_TO: 'Similar to',
  SUPPORTED_BY: 'Supported by',
  CONTRADICTED_BY: 'Contradicts',
  POSSIBLY_CAUSED_BY: 'Possibly caused by',
  CAUSED_BY: 'Caused by',
  ADDRESSED_BY: 'Addressed by',
  JUSTIFIED_BY: 'Justified by',
  RESPONSIBLE_FOR: 'Responsible for',
  OWNED_BY: 'Owned by',
  RESULTED_IN: 'Resulted in',
  SUPERSEDES: 'Supersedes',
  RELATED_TO: 'Related to',
};

export const EPISTEMIC_LABELS: Record<EpistemicCategory, string> = {
  observed_fact: 'Observed fact',
  hypothesis: 'Hypothesis',
  confirmed_explanation: 'Confirmed',
};

export const REVIEW_STATUS_LABELS: Record<EdgeReviewStatus, string> = {
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  superseded: 'Superseded',
};

export type GraphExperienceMode = 'network' | 'investigation' | 'timeline';

const EVIDENCE_KINDS = new Set<KnowledgeNodeKind>(['source', 'passage']);
const DIRECTIONAL_TYPES = new Set<KnowledgeRelationshipType>([
  'SUPPORTED_BY',
  'CONTRADICTED_BY',
  'POSSIBLY_CAUSED_BY',
  'CAUSED_BY',
  'ADDRESSED_BY',
  'JUSTIFIED_BY',
  'RESPONSIBLE_FOR',
  'OWNED_BY',
  'RESULTED_IN',
  'SUPERSEDES',
]);

export interface DisplayGraphResult {
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  groupedEvidenceByNode: Record<string, KnowledgeNode[]>;
  hiddenSourceCount: number;
}

export function prepareDisplayGraph(
  rawNodes: KnowledgeNode[],
  rawEdges: KnowledgeEdge[],
  options: {
    showSources: boolean;
    showPassages: boolean;
    showRejected: boolean;
    entityTypes: KnowledgeNodeKind[];
    focalKey?: string | null;
  },
): DisplayGraphResult {
  const nodeByKey = new Map(rawNodes.map((n) => [n.key, n]));

  // Always preserve full source/passage provenance per node for the Inspector
  const groupedEvidenceByNode: Record<string, KnowledgeNode[]> = {};
  const addEvidence = (ownerKey: string, evNode: KnowledgeNode) => {
    const list = groupedEvidenceByNode[ownerKey] ?? [];
    if (!list.some((item) => item.key === evNode.key)) {
      list.push(evNode);
      groupedEvidenceByNode[ownerKey] = list;
    }
  };
  for (const edge of rawEdges) {
    const src = nodeByKey.get(edge.sourceKey);
    const tgt = nodeByKey.get(edge.targetKey);
    if (src && tgt) {
      if (!EVIDENCE_KINDS.has(src.kind) && EVIDENCE_KINDS.has(tgt.kind)) addEvidence(src.key, tgt);
      else if (!EVIDENCE_KINDS.has(tgt.kind) && EVIDENCE_KINDS.has(src.kind)) addEvidence(tgt.key, src);
    }
  }

  const hasOrgNodes = rawNodes.some((n) => !EVIDENCE_KINDS.has(n.kind));
  const includeSources = options.showSources || options.entityTypes.includes('source') || !hasOrgNodes;
  const includePassages = options.showPassages || options.entityTypes.includes('passage');

  const hiddenSourceCount = includeSources
    ? 0
    : rawNodes.filter((n) => n.kind === 'source').length;

  const allowedSet = options.entityTypes.length > 0 ? new Set(options.entityTypes) : null;

  const nodes = rawNodes.filter((node) => {
    if (node.key === options.focalKey) return true;
    if (node.kind === 'passage' && !includePassages) return false;
    if (node.kind === 'source' && !includeSources) return false;
    if (allowedSet && !allowedSet.has(node.kind)) return false;
    return true;
  });

  const visibleKeys = new Set(nodes.map((n) => n.key));
  const edges = rawEdges.filter((edge) => {
    if (!visibleKeys.has(edge.sourceKey) || !visibleKeys.has(edge.targetKey)) return false;
    if (!options.showRejected && (edge.reviewStatus === 'rejected' || edge.reviewStatus === 'superseded')) {
      return false;
    }
    return true;
  });

  return {
    nodes,
    edges,
    groupedEvidenceByNode,
    hiddenSourceCount,
  };
}

export interface FlowNodeData extends Record<string, unknown> {
  node: KnowledgeNode;
  selected: boolean;
  connected: boolean;
  dimmed: boolean;
  evidenceCount: number;
  mode: GraphExperienceMode;
  onExpand: (node: KnowledgeNode) => void;
}

export interface TimelineAxisData extends Record<string, unknown> {
  yearLabel: string;
  height: number;
}

export interface ComputedLayout {
  positions: Map<string, { x: number; y: number }>;
  timelineMarkers: Array<{ id: string; x: number; y: number; data: TimelineAxisData }>;
}

const KIND_BIAS_ANGLE: Record<KnowledgeNodeKind, number> = {
  incident: -1.6,
  reassessment: -1.1,
  cause_hypothesis: -0.4,
  decision: 0.4,
  action: 1.0,
  outcome: 1.4,
  department: 2.0,
  responsibility: 2.3,
  finding: -2.4,
  source: 3.0,
  passage: 3.1,
};

interface SimNode extends SimulationNodeDatum {
  key: string;
  kind: KnowledgeNodeKind;
  radius: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  relationshipType: KnowledgeRelationshipType;
}

export function extractNodeYear(node: KnowledgeNode): string {
  if (node.occurredAt) {
    const m = /^(\d{4})/.exec(node.occurredAt);
    if (m) return m[1];
  }
  const m = /\b(20\d{2})\b/.exec(`${node.label} ${node.description ?? ''}`);
  if (m) return m[1];
  return 'Undated';
}

export function computeGraphLayout(
  nodes: KnowledgeNode[],
  edges: KnowledgeEdge[],
  mode: GraphExperienceMode,
  focalKey?: string | null,
): ComputedLayout {
  const positions = new Map<string, { x: number; y: number }>();
  const timelineMarkers: Array<{ id: string; x: number; y: number; data: TimelineAxisData }> = [];
  if (nodes.length === 0) return { positions, timelineMarkers };

  if (mode === 'timeline') {
    const sorted = [...nodes].sort((a, b) => {
      const ya = extractNodeYear(a);
      const yb = extractNodeYear(b);
      if (ya !== yb) {
        if (ya === 'Undated') return 1;
        if (yb === 'Undated') return -1;
        return ya.localeCompare(yb);
      }
      const order: Record<KnowledgeNodeKind, number> = {
        incident: 0,
        finding: 1,
        cause_hypothesis: 2,
        reassessment: 3,
        decision: 4,
        action: 5,
        outcome: 6,
        department: 7,
        responsibility: 7,
        source: 8,
        passage: 9,
      };
      return (order[a.kind] ?? 9) - (order[b.kind] ?? 9) || a.label.localeCompare(b.label);
    });

    const columns = new Map<string, KnowledgeNode[]>();
    for (const node of sorted) {
      const yr = extractNodeYear(node);
      const list = columns.get(yr) ?? [];
      list.push(node);
      columns.set(yr, list);
    }

    const colKeys = [...columns.keys()];
    const colWidth = 270;
    const rowHeight = 118;
    let maxRows = 1;
    colKeys.forEach((yr) => {
      maxRows = Math.max(maxRows, (columns.get(yr) ?? []).length);
    });
    const axisHeight = Math.max(380, maxRows * rowHeight + 80);

    colKeys.forEach((yr, colIdx) => {
      const group = columns.get(yr) ?? [];
      const x = colIdx * colWidth;
      timelineMarkers.push({
        id: `timeline-axis-${yr}`,
        x: x - 28,
        y: -70,
        data: { yearLabel: yr, height: axisHeight },
      });
      group.forEach((node, rowIdx) => {
        positions.set(node.key, { x, y: rowIdx * rowHeight });
      });
    });

    return { positions, timelineMarkers };
  }

  if (mode === 'investigation') {
    const adj = new Map<string, Set<string>>();
    for (const n of nodes) adj.set(n.key, new Set());
    for (const e of edges) {
      if (adj.has(e.sourceKey) && adj.has(e.targetKey)) {
        adj.get(e.sourceKey)!.add(e.targetKey);
        adj.get(e.targetKey)!.add(e.sourceKey);
      }
    }
    const centerNode =
      nodes.find((n) => n.key === focalKey) ??
      [...nodes].sort(
        (a, b) =>
          (b.kind === 'incident' ? 1 : 0) - (a.kind === 'incident' ? 1 : 0) ||
          (adj.get(b.key)?.size ?? 0) - (adj.get(a.key)?.size ?? 0) ||
          a.key.localeCompare(b.key),
      )[0];

    const depth = new Map<string, number>([[centerNode.key, 0]]);
    const parent = new Map<string, string>();
    const queue = [centerNode.key];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const d = depth.get(curr)!;
      for (const nxt of [...(adj.get(curr) ?? [])].sort()) {
        if (!depth.has(nxt)) {
          depth.set(nxt, d + 1);
          parent.set(nxt, curr);
          queue.push(nxt);
        }
      }
    }

    positions.set(centerNode.key, { x: 0, y: 0 });
    const ring1 = nodes.filter((n) => depth.get(n.key) === 1).sort((a, b) => KIND_BIAS_ANGLE[a.kind] - KIND_BIAS_ANGLE[b.kind] || a.key.localeCompare(b.key));
    const r1 = Math.max(220, ring1.length * 30);
    const angleByKey = new Map<string, number>();

    ring1.forEach((n, idx) => {
      const ang = -Math.PI + (idx * 2 * Math.PI) / Math.max(1, ring1.length);
      angleByKey.set(n.key, ang);
      positions.set(n.key, {
        x: Math.round(Math.cos(ang) * r1),
        y: Math.round(Math.sin(ang) * r1),
      });
    });

    const outer = nodes.filter((n) => n.key !== centerNode.key && (depth.get(n.key) ?? 99) >= 2);
    outer.forEach((n, idx) => {
      const d = Math.min(3, depth.get(n.key) ?? 2);
      const pKey = parent.get(n.key);
      const baseAng = pKey ? angleByKey.get(pKey) ?? KIND_BIAS_ANGLE[n.kind] : KIND_BIAS_ANGLE[n.kind];
      const ang = baseAng + ((idx % 5) - 2) * 0.28;
      const rad = r1 + (d - 1) * 190 + (depth.has(n.key) ? 0 : 120);
      positions.set(n.key, {
        x: Math.round(Math.cos(ang) * rad),
        y: Math.round(Math.sin(ang) * rad),
      });
    });

    // Light collision polish so no two investigation nodes touch
    const simNodes: SimNode[] = nodes.map((n) => ({
      key: n.key,
      kind: n.kind,
      radius: n.kind === 'source' || n.kind === 'passage' ? 52 : 66,
      x: positions.get(n.key)!.x,
      y: positions.get(n.key)!.y,
      fx: n.key === centerNode.key ? 0 : undefined,
      fy: n.key === centerNode.key ? 0 : undefined,
    }));
    const sim = forceSimulation<SimNode>(simNodes)
      .force('collide', forceCollide<SimNode>((d) => d.radius).strength(0.95).iterations(3))
      .stop();
    sim.tick(40);
    for (const sn of simNodes) {
      positions.set(sn.key, { x: Math.round(sn.x ?? 0), y: Math.round(sn.y ?? 0) });
    }
    return { positions, timelineMarkers };
  }

  // Default: Organic Force-Directed Network (`d3-force`) with deterministic seeded initialization
  const sortedNodes = [...nodes].sort((a, b) => a.key.localeCompare(b.key));
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const simNodes: SimNode[] = sortedNodes.map((n, idx) => {
    const bias = KIND_BIAS_ANGLE[n.kind] ?? 0;
    const rad = 120 + Math.sqrt(idx + 1) * 68;
    const angle = idx * goldenAngle * 0.7 + bias * 0.35;
    return {
      key: n.key,
      kind: n.kind,
      radius: n.kind === 'source' || n.kind === 'passage' ? 54 : 68,
      x: Math.cos(angle) * rad,
      y: Math.sin(angle) * rad,
    };
  });

  const simByKey = new Map(simNodes.map((n) => [n.key, n]));
  const simLinks: SimLink[] = edges
    .filter((e) => simByKey.has(e.sourceKey) && simByKey.has(e.targetKey))
    .map((e) => ({
      source: simByKey.get(e.sourceKey)!,
      target: simByKey.get(e.targetKey)!,
      relationshipType: e.relationshipType,
    }));

  const count = simNodes.length;
  const chargeStrength = count <= 16 ? -480 : count <= 35 ? -360 : -280;

  const simulation = forceSimulation<SimNode>(simNodes)
    .force(
      'link',
      forceLink<SimNode, SimLink>(simLinks)
        .id((d) => d.key)
        .distance((link) => (link.relationshipType === 'SUPPORTED_BY' ? 145 : 175))
        .strength((link) => (link.relationshipType === 'RELATED_TO' ? 0.45 : 0.75)),
    )
    .force('charge', forceManyBody<SimNode>().strength(chargeStrength).distanceMax(900))
    .force('collide', forceCollide<SimNode>((d) => d.radius).strength(0.95).iterations(3))
    .force('x', forceX<SimNode>(0).strength(0.055))
    .force('y', forceY<SimNode>(0).strength(0.055))
    .stop();

  simulation.tick(240);

  for (const sn of simNodes) {
    positions.set(sn.key, { x: Math.round(sn.x ?? 0), y: Math.round(sn.y ?? 0) });
  }

  return { positions, timelineMarkers };
}

export function buildFlowElements(
  nodes: KnowledgeNode[],
  edges: KnowledgeEdge[],
  layout: ComputedLayout,
  groupedEvidenceByNode: Record<string, KnowledgeNode[]>,
  mode: GraphExperienceMode,
  activeKey: string | null,
  selectedEdgeId: string | null,
  hoveredEdgeId: string | null,
  onExpand: (node: KnowledgeNode) => void,
): { flowNodes: Node[]; flowEdges: Edge[] } {
  const focusEdgeId = hoveredEdgeId ?? selectedEdgeId;
  const focusKey = focusEdgeId ?? activeKey;
  const activeEdge = focusEdgeId ? edges.find((e) => e.id === focusEdgeId) : undefined;
  const connectedKeys = new Set<string>();
  if (activeEdge) {
    connectedKeys.add(activeEdge.sourceKey);
    connectedKeys.add(activeEdge.targetKey);
  } else if (activeKey) {
    connectedKeys.add(activeKey);
    for (const edge of edges) {
      if (edge.sourceKey === activeKey) connectedKeys.add(edge.targetKey);
      if (edge.targetKey === activeKey) connectedKeys.add(edge.sourceKey);
    }
  }

  const axisNodes: Node<TimelineAxisData>[] = layout.timelineMarkers.map((mark) => ({
    id: mark.id,
    type: 'timelineAxis',
    position: { x: mark.x, y: mark.y },
    selectable: false,
    draggable: false,
    focusable: false,
    zIndex: -1,
    data: mark.data,
  }));

  const entityNodes: Node<FlowNodeData>[] = nodes.map((node) => {
    const isSelected =
      node.key === activeKey ||
      Boolean(activeEdge && (activeEdge.sourceKey === node.key || activeEdge.targetKey === node.key));
    const isConnected = connectedKeys.has(node.key);
    const pos = layout.positions.get(node.key) ?? { x: 0, y: 0 };
    return {
      id: node.key,
      type: 'knowledgeNode',
      position: pos,
      selected: node.key === activeKey,
      zIndex: isSelected ? 10 : isConnected ? 5 : 1,
      data: {
        node,
        selected: isSelected,
        connected: isConnected,
        dimmed: Boolean(focusKey) && !isConnected,
        evidenceCount: (groupedEvidenceByNode[node.key] ?? []).length,
        mode,
        onExpand,
      },
    };
  });

  const showLabelsAlways = edges.length <= 6;

  const flowEdges: Edge[] = edges.map((edge) => {
    const isSelectedOrHovered = focusEdgeId === edge.id;
    const isAdjacentToActive =
      activeKey !== null && (edge.sourceKey === activeKey || edge.targetKey === activeKey);
    const highlighted = isSelectedOrHovered || isAdjacentToActive;
    const dimmed = focusKey !== null && !highlighted;

    const isPending = edge.reviewStatus === 'pending_review';
    const isPossibleCause = edge.relationshipType === 'POSSIBLY_CAUSED_BY';
    const isConfirmedCause = edge.relationshipType === 'CAUSED_BY';
    const isConflict = edge.relationshipType === 'CONTRADICTED_BY';
    const isEvidence = edge.relationshipType === 'SUPPORTED_BY' && (edge.targetKind === 'source' || edge.targetKind === 'passage');
    const isRejectedOrSuperseded = edge.reviewStatus === 'rejected' || edge.reviewStatus === 'superseded';

    const stroke = isConflict
      ? '#FB923C'
      : isConfirmedCause
      ? '#34D399'
      : isPossibleCause
      ? '#FBBF24'
      : isPending
      ? '#A78BFA'
      : isSelectedOrHovered
      ? '#BBCDFF'
      : isAdjacentToActive
      ? '#93B4FF'
      : isEvidence
      ? '#475569'
      : '#64748B';

    return {
      id: edge.id,
      source: edge.sourceKey,
      target: edge.targetKey,
      type: mode === 'timeline' ? 'default' : 'straight',
      label: highlighted || showLabelsAlways ? RELATIONSHIP_LABELS[edge.relationshipType] ?? edge.relationshipType : undefined,
      markerEnd: DIRECTIONAL_TYPES.has(edge.relationshipType) && !isEvidence
        ? { type: MarkerType.ArrowClosed, width: 15, height: 15, color: stroke }
        : undefined,
      style: {
        stroke,
        strokeWidth: highlighted ? 2.2 : isConfirmedCause ? 1.9 : isEvidence ? 1.1 : 1.4,
        strokeDasharray: isRejectedOrSuperseded ? '2 4' : isPossibleCause || isPending ? '5 4' : undefined,
        opacity: dimmed ? 0.16 : isRejectedOrSuperseded ? 0.42 : isEvidence && !highlighted ? 0.55 : 0.88,
      },
      labelStyle: {
        fill: highlighted ? '#E7ECF4' : '#AAB7CA',
        fontSize: 10.5,
        fontWeight: highlighted ? 600 : 500,
      },
      labelBgStyle: {
        fill: '#0D1117',
        fillOpacity: 0.9,
      },
      labelBgPadding: [5, 2],
      labelBgBorderRadius: 4,
    };
  });

  return { flowNodes: [...axisNodes, ...entityNodes], flowEdges };
}
