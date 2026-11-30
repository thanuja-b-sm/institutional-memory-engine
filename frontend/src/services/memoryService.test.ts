import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEXORA_ENTITIES,
  NEXORA_RELATIONSHIPS,
  NEXORA_TIMELINE_EVENTS,
} from '../data/nexoraData';
import {
  filterGraphData,
  filterTimelineEvents,
  getEntityContext,
  getLocalNeighborhood,
  searchEntities,
} from './memoryService';
import {
  buildMockUploadedSource,
  generateAskMemoryResponse,
} from './mockMemoryService';

test('Nexora dataset contains 25-35 internally consistent nodes and valid relationships', () => {
  assert.ok(NEXORA_ENTITIES.length >= 25 && NEXORA_ENTITIES.length <= 35);
  const idSet = new Set(NEXORA_ENTITIES.map((e) => e.id));
  for (const rel of NEXORA_RELATIONSHIPS) {
    assert.ok(idSet.has(rel.sourceId), `Missing source entity ${rel.sourceId}`);
    assert.ok(idSet.has(rel.targetId), `Missing target entity ${rel.targetId}`);
  }
});

test('getLocalNeighborhood returns focal node and direct neighbors only', () => {
  const local = getLocalNeighborhood(NEXORA_ENTITIES, NEXORA_RELATIONSHIPS, 'D-014');
  const ids = new Set(local.entities.map((e) => e.id));
  assert.ok(ids.has('D-014'));
  assert.ok(ids.has('SUP-A'));
  assert.ok(ids.has('ASM-004'));
  assert.ok(ids.has('MTG-012'));
  assert.ok(ids.has('PR-087'));
  assert.ok(local.entities.length < NEXORA_ENTITIES.length);
});

test('filterGraphData narrows by entity type, department, and relationship type', () => {
  const decisionsOnly = filterGraphData(NEXORA_ENTITIES, NEXORA_RELATIONSHIPS, {
    searchQuery: '',
    entityTypes: ['decision'],
    departments: [],
    relationshipTypes: [],
    mode: 'global',
    localFocusEntityId: null,
  });
  assert.ok(decisionsOnly.entities.length >= 3);
  assert.ok(decisionsOnly.entities.every((e) => e.type === 'decision'));

  const contradictsOnly = filterGraphData(NEXORA_ENTITIES, NEXORA_RELATIONSHIPS, {
    searchQuery: '',
    entityTypes: [],
    departments: [],
    relationshipTypes: ['CONTRADICTS'],
    mode: 'global',
    localFocusEntityId: null,
  });
  assert.ok(contradictsOnly.relationships.every((r) => r.type === 'CONTRADICTS'));
  assert.ok(contradictsOnly.entities.some((e) => e.id === 'REP-009'));
  assert.ok(contradictsOnly.entities.some((e) => e.id === 'ASM-004'));
});

test('searchEntities ranks exact code and name matches first', () => {
  const results = searchEntities(NEXORA_ENTITIES, 'ORD-1042');
  assert.equal(results[0]?.id, 'ORD-1042');

  const supplierResults = searchEntities(NEXORA_ENTITIES, 'Supplier A');
  assert.equal(supplierResults[0]?.id, 'SUP-A');
});

test('getEntityContext resolves connected entities, decisions, and supporting documents', () => {
  const ctx = getEntityContext('D-014', NEXORA_ENTITIES, NEXORA_RELATIONSHIPS);
  assert.ok(ctx);
  assert.equal(ctx.entity.code, 'D-014');
  assert.ok(ctx.supportingDocuments.some((d) => d.id === 'MTG-012'));
  assert.ok(ctx.connectedEntities.some((c) => c.entity.id === 'SUP-A'));
});

test('generateAskMemoryResponse connects all 7 required entities for Order #1042 delay query', () => {
  const response = generateAskMemoryResponse('Why is Order #1042 delayed?');
  const requiredIds = ['ORD-1042', 'INV-022', 'PR-087', 'D-014', 'MTG-012', 'REP-009', 'DEL-042'];
  for (const id of requiredIds) {
    assert.ok(response.entityIds?.includes(id), `Expected entity ${id} in Ask Memory response`);
  }
  assert.ok((response.citations?.length ?? 0) >= 3);
  assert.ok(response.citations?.some((c) => c.documentCode === 'REP-009' && c.pageNumber === 6));
});

test('filterTimelineEvents filters by category and department accurately', () => {
  const decisions = filterTimelineEvents(NEXORA_TIMELINE_EVENTS, 'decision', 'all', '');
  assert.ok(decisions.length >= 2);
  assert.ok(decisions.every((e) => e.category === 'decision'));

  const assumptionEvents = filterTimelineEvents(NEXORA_TIMELINE_EVENTS, 'assumption', 'Procurement', '');
  assert.equal(assumptionEvents.length, 1);
  assert.equal(assumptionEvents[0].primaryEntityId, 'ASM-004');
});

test('buildMockUploadedSource derives file type and pending status deterministically', () => {
  const src = buildMockUploadedSource('Contingency_Plan_1042.docx', 184, 'Logistics');
  assert.equal(src.fileType, 'DOCX');
  assert.equal(src.status, 'pending');
  assert.equal(src.department, 'Logistics');
  assert.ok(src.extractedEntities.length >= 2);
});
