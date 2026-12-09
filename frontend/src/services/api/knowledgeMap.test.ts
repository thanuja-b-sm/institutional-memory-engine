import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryApi } from './memoryApiFactory';
import { readWorkspaceRoute, workspaceHref } from '../../utils/workspaceRoute';
import {
  buildFlowElements,
  computeGraphLayout,
  extractNodeYear,
  prepareDisplayGraph,
  type FlowNodeData,
} from '../../pages/knowledgeMapLayout';
import type { KnowledgeEdge, KnowledgeNode } from '../../types/knowledgeMap';

test('knowledge map routes preserve workspace and focal node query parameters', () => {
  const route = { page: 'knowledge' as const, workspace: 'org-tea', focalKind: 'incident' as const, focalId: 'inc-1' };
  const href = '/workspaces/org-tea/knowledge-map?kind=incident&id=inc-1';
  assert.equal(workspaceHref(route), href);
  assert.deepEqual(readWorkspaceRoute(href), route);
  assert.deepEqual(readWorkspaceRoute('/workspaces/org-tea/knowledge-map'), {
    page: 'knowledge',
    workspace: 'org-tea',
    focalKind: undefined,
    focalId: undefined,
  });
});

test('HttpMemoryApi sends knowledge map graph filters, workspace extraction, analysis triggers, edge reviews, and reassessments', async () => {
  const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
  const api = createMemoryApi({
    baseUrl: '/api/v1',
    fetchFn: async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json({ nodes: [], edges: [], truncated: false, totalMatchingNodes: 0 });
    },
  });

  const controller = new AbortController();
  await api.getKnowledgeGraph(
    'org-tea',
    {
      focalKind: 'incident',
      focalId: 'inc-3',
      q: 'moisture',
      includePassages: true,
      entityTypes: ['incident', 'cause_hypothesis'],
      relationshipTypes: ['POSSIBLY_CAUSED_BY'],
      reviewStatuses: ['pending_review'],
      limit: 30,
    },
    controller.signal,
  );
  assert.equal(
    calls[0].url,
    '/api/v1/workspaces/org-tea/knowledge-map/graph?focalKind=incident&focalId=inc-3&q=moisture&includePassages=true&limit=30&entityTypes=incident&entityTypes=cause_hypothesis&relationshipTypes=POSSIBLY_CAUSED_BY&reviewStatuses=pending_review',
  );

  await api.extractWorkspaceKnowledge('org-tea');
  assert.equal(calls[1].url, '/api/v1/workspaces/org-tea/knowledge-map/extract');
  assert.equal(calls[1].method, 'POST');

  await api.analyzeIncidentHistory('org-tea', 'inc-3', true);
  assert.equal(calls[2].url, '/api/v1/workspaces/org-tea/incidents/inc-3/analyze');
  assert.equal(calls[2].method, 'POST');
  assert.deepEqual(calls[2].body, { force: true });

  await api.reviewKnowledgeEdge('org-tea', 'edge-9', { decision: 'approve', note: 'Verified by lab log' });
  assert.equal(calls[3].url, '/api/v1/workspaces/org-tea/knowledge-map/edges/edge-9/review');
  assert.deepEqual(calls[3].body, { decision: 'approve', note: 'Verified by lab log' });

  await api.reassessIncident('org-tea', 'inc-1', {
    previousExplanation: 'Supplier error',
    newExplanation: 'Warehouse humidity failure',
    epistemicCategory: 'confirmed_explanation',
    assessmentStatus: 'supported',
    rationale: 'HVAC log confirmed humidity spike.',
    evidence: [],
  });
  assert.equal(calls[4].url, '/api/v1/workspaces/org-tea/incidents/inc-1/reassessments');
  assert.equal(calls[4].method, 'POST');
});

test('prepareDisplayGraph hides raw evidence sources and passages by default while keeping provenance groups', () => {
  const nodes: KnowledgeNode[] = [
    { key: 'incident:inc-1', kind: 'incident', id: 'inc-1', label: 'Moisture failure', epistemicCategory: 'observed_fact', metadata: {}, hasMore: false },
    { key: 'source:src-1', kind: 'source', id: 'src-1', label: '01_QMS-NCR-24-017.pdf', epistemicCategory: 'observed_fact', metadata: {}, hasMore: false },
    { key: 'passage:11', kind: 'passage', id: '11', label: 'Lab Report (line 1)', epistemicCategory: 'observed_fact', metadata: { sourceId: 'src-1' }, hasMore: false },
    { key: 'cause_hypothesis:c-1', kind: 'cause_hypothesis', id: 'c-1', label: 'Warehouse humidity', epistemicCategory: 'hypothesis', metadata: {}, hasMore: false },
    { key: 'decision:d-2', kind: 'decision', id: 'd-2', label: 'Supplier hold decision', epistemicCategory: 'confirmed_explanation', metadata: {}, hasMore: false },
  ];
  const edges: KnowledgeEdge[] = [
    {
      id: 'e-src',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'source:src-1',
      targetKind: 'source',
      targetId: 'src-1',
      relationshipType: 'SUPPORTED_BY',
      epistemicCategory: 'observed_fact',
      reviewStatus: 'approved',
      origin: 'system',
      evidence: [],
    },
    {
      id: 'e-pass',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'passage:11',
      targetKind: 'passage',
      targetId: '11',
      relationshipType: 'SUPPORTED_BY',
      epistemicCategory: 'observed_fact',
      reviewStatus: 'approved',
      origin: 'system',
      evidence: [],
    },
    {
      id: 'e-cause',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'cause_hypothesis:c-1',
      targetKind: 'cause_hypothesis',
      targetId: 'c-1',
      relationshipType: 'POSSIBLY_CAUSED_BY',
      epistemicCategory: 'hypothesis',
      reviewStatus: 'pending_review',
      origin: 'ai',
      evidence: [],
    },
    {
      id: 'e-rej',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'decision:d-2',
      targetKind: 'decision',
      targetId: 'd-2',
      relationshipType: 'RELATED_TO',
      epistemicCategory: 'hypothesis',
      reviewStatus: 'rejected',
      origin: 'ai',
      evidence: [],
    },
  ];

  const defaultView = prepareDisplayGraph(nodes, edges, {
    showSources: false,
    showPassages: false,
    showRejected: false,
    entityTypes: [],
  });
  assert.deepEqual(
    defaultView.nodes.map((n) => n.key),
    ['incident:inc-1', 'cause_hypothesis:c-1', 'decision:d-2'],
  );
  assert.equal(defaultView.hiddenSourceCount, 1);
  assert.equal(defaultView.groupedEvidenceByNode['incident:inc-1'].length, 2);
  assert.deepEqual(defaultView.edges.map((e) => e.id), ['e-cause']);

  const evidenceView = prepareDisplayGraph(nodes, edges, {
    showSources: true,
    showPassages: true,
    showRejected: true,
    entityTypes: [],
  });
  assert.equal(evidenceView.nodes.length, 5);
  assert.equal(evidenceView.hiddenSourceCount, 0);
  assert.equal(evidenceView.edges.length, 4);
});

test('computeGraphLayout builds non-overlapping deterministic layouts across network, investigation, and timeline modes', () => {
  const nodes: KnowledgeNode[] = [
    { key: 'incident:inc-1', kind: 'incident', id: 'inc-1', label: '2024 Batch moisture failure', occurredAt: '2024-03-14T00:00:00Z', epistemicCategory: 'observed_fact', metadata: {}, hasMore: true },
    { key: 'cause_hypothesis:c-1', kind: 'cause_hypothesis', id: 'c-1', label: 'Warehouse dehumidifier fault', occurredAt: '2024-04-02T00:00:00Z', epistemicCategory: 'hypothesis', metadata: {}, hasMore: false },
    { key: 'decision:d-1', kind: 'decision', id: 'd-1', label: '2025 CAPA HVAC retrofit', occurredAt: '2025-07-01T00:00:00Z', epistemicCategory: 'confirmed_explanation', metadata: {}, hasMore: false },
    { key: 'finding:f-1', kind: 'finding', id: 'f-1', label: 'Dryer calibration drift in 2026', epistemicCategory: 'observed_fact', metadata: {}, hasMore: false },
  ];
  const edges: KnowledgeEdge[] = [
    {
      id: 'e-1',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'cause_hypothesis:c-1',
      targetKind: 'cause_hypothesis',
      targetId: 'c-1',
      relationshipType: 'POSSIBLY_CAUSED_BY',
      epistemicCategory: 'hypothesis',
      reviewStatus: 'pending_review',
      origin: 'ai',
      evidence: [],
    },
    {
      id: 'e-2',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'decision:d-1',
      targetKind: 'decision',
      targetId: 'd-1',
      relationshipType: 'ADDRESSED_BY',
      epistemicCategory: 'observed_fact',
      reviewStatus: 'approved',
      origin: 'system',
      evidence: [],
    },
    {
      id: 'e-3',
      sourceKey: 'incident:inc-1',
      sourceKind: 'incident',
      sourceId: 'inc-1',
      targetKey: 'finding:f-1',
      targetKind: 'finding',
      targetId: 'f-1',
      relationshipType: 'RELATED_TO',
      epistemicCategory: 'observed_fact',
      reviewStatus: 'approved',
      origin: 'human',
      evidence: [],
    },
  ];

  // Network mode (d3-force seeded)
  const netLayout = computeGraphLayout(nodes, edges, 'network', null);
  const firstRun = buildFlowElements(nodes, edges, netLayout, {}, 'network', 'incident:inc-1', null, null, () => {});
  const secondRun = buildFlowElements(nodes, edges, netLayout, {}, 'network', 'decision:d-1', null, null, () => {});

  const entityNodes1 = firstRun.flowNodes.filter((n) => n.type === 'knowledgeNode');
  const entityNodes2 = secondRun.flowNodes.filter((n) => n.type === 'knowledgeNode');
  assert.equal(entityNodes1.length, 4);

  // Selection changes must not mutate positions
  for (const n1 of entityNodes1) {
    const n2 = entityNodes2.find((item) => item.id === n1.id)!;
    assert.deepEqual(n1.position, n2.position);
  }

  // No overlapping nodes
  for (let i = 0; i < entityNodes1.length; i += 1) {
    for (let j = i + 1; j < entityNodes1.length; j += 1) {
      const dist = Math.hypot(
        entityNodes1[i].position.x - entityNodes1[j].position.x,
        entityNodes1[i].position.y - entityNodes1[j].position.y,
      );
      assert.ok(dist >= 50, `Nodes ${entityNodes1[i].id} and ${entityNodes1[j].id} overlap (${dist})`);
    }
  }

  // Semantic edge styles + directional markers + hover labels
  const incData = entityNodes1.find((n) => n.id === 'incident:inc-1')!.data as FlowNodeData;
  assert.equal(incData.dimmed, false);
  const pendingEdge = firstRun.flowEdges.find((e) => e.id === 'e-1')!;
  const approvedDirectional = firstRun.flowEdges.find((e) => e.id === 'e-2')!;
  const nonDirectional = firstRun.flowEdges.find((e) => e.id === 'e-3')!;
  assert.equal(pendingEdge.style?.strokeDasharray, '5 4');
  assert.equal(approvedDirectional.style?.strokeDasharray, undefined);
  assert.ok(approvedDirectional.markerEnd);
  assert.equal(nonDirectional.markerEnd, undefined);
  assert.equal(pendingEdge.label, 'Possibly caused by');

  // Investigation radial mode places focal node at origin (0, 0)
  const invLayout = computeGraphLayout(nodes, edges, 'investigation', 'incident:inc-1');
  assert.deepEqual(invLayout.positions.get('incident:inc-1'), { x: 0, y: 0 });
  const causePos = invLayout.positions.get('cause_hypothesis:c-1')!;
  assert.ok(Math.hypot(causePos.x, causePos.y) >= 160);

  // Timeline mode extracts years and emits ordered chronological axis columns
  assert.equal(extractNodeYear(nodes[3]), '2026');
  const timeLayout = computeGraphLayout(nodes, edges, 'timeline', null);
  assert.deepEqual(
    timeLayout.timelineMarkers.map((m) => m.data.yearLabel),
    ['2024', '2025', '2026'],
  );
  assert.ok(timeLayout.positions.get('incident:inc-1')!.x < timeLayout.positions.get('decision:d-1')!.x);
  assert.ok(timeLayout.positions.get('decision:d-1')!.x < timeLayout.positions.get('finding:f-1')!.x);
});
