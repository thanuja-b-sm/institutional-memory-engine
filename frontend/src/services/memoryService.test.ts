import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Entity,
  OrganizationalEvent,
  Relationship,
} from '../types/memory';
import {
  filterGraphData,
  filterTimelineEvents,
  getEntityContext,
  getLocalNeighborhood,
  searchEntities,
} from './memoryService';

const TEST_ENTITIES: Entity[] = [
  {
    id: 'ENT-REC',
    code: 'REC-01',
    name: 'Independent Oversight Recommendation',
    type: 'recommendation',
    department: 'Safety Oversight',
    description: 'Recommendation for direct agency-wide safety authority.',
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
    metadata: { classification: 'formal_recommendation' },
    evidenceRefs: [],
  },
  {
    id: 'ENT-IMP',
    code: 'IMP-01',
    name: 'Headquarters Safety Directorate',
    type: 'implementation',
    department: 'Safety Oversight',
    description: 'Established safety directorate with center reporting lines.',
    createdAt: '2024-02-01',
    updatedAt: '2024-02-01',
    metadata: { classification: 'documented_implementation' },
    evidenceRefs: [],
  },
  {
    id: 'ENT-FND',
    code: 'FND-01',
    name: 'Board Authority Assessment',
    type: 'finding',
    department: 'External Investigation',
    description: 'Assessment finding HQ lacked direct authority over centers.',
    createdAt: '2024-03-01',
    updatedAt: '2024-03-01',
    metadata: { classification: 'investigation_finding' },
    evidenceRefs: [],
  },
  {
    id: 'ENT-DOC',
    code: 'DOC-01',
    name: 'Investigation Volume I',
    type: 'document',
    department: 'External Investigation',
    description: 'Published official investigation report.',
    createdAt: '2024-03-01',
    updatedAt: '2024-03-01',
    metadata: { classification: 'documented_fact' },
    evidenceRefs: [],
  },
];

const TEST_RELATIONSHIPS: Relationship[] = [
  {
    id: 'REL-1',
    sourceId: 'ENT-IMP',
    targetId: 'ENT-REC',
    type: 'BASED_ON',
    label: 'Implemented Recommendation',
    description: 'Directorate created following formal recommendation.',
    verified: true,
    reviewStatus: 'verified',
    evidenceStatus: 'supported',
    confidence: null,
    createdAt: '2024-02-01',
  },
  {
    id: 'REL-2',
    sourceId: 'ENT-FND',
    targetId: 'ENT-IMP',
    type: 'CONTRADICTS',
    label: 'Challenges / Diverges From',
    description: 'Finding documents absence of direct center authority.',
    verified: true,
    reviewStatus: 'verified',
    evidenceStatus: 'supported',
    confidence: null,
    createdAt: '2024-03-01',
  },
  {
    id: 'REL-3',
    sourceId: 'ENT-FND',
    targetId: 'ENT-DOC',
    type: 'DOCUMENTED_IN',
    label: 'Documented In',
    description: 'Recorded in Volume I Chapter 5.',
    verified: true,
    reviewStatus: 'verified',
    evidenceStatus: 'supported',
    confidence: null,
    createdAt: '2024-03-01',
  },
];

const TEST_EVENTS: OrganizationalEvent[] = [
  {
    id: 'EVT-1',
    timestamp: '2024-01-10T09:00:00Z',
    displayDate: 'Jan 10, 2024',
    displayTime: 'Report Release',
    title: 'Recommendation Issued',
    summary: 'Recommendation for independent authority issued.',
    category: 'decision',
    department: 'Safety Oversight',
    primaryEntityId: 'ENT-REC',
    relatedEntityIds: ['ENT-IMP'],
  },
  {
    id: 'EVT-2',
    timestamp: '2024-03-15T12:00:00Z',
    displayDate: 'Mar 15, 2024',
    displayTime: 'Section 5.1',
    title: 'Retrospective Authority Assessment',
    summary: 'Assessment documented dual reporting lines.',
    category: 'assumption',
    department: 'External Investigation',
    primaryEntityId: 'ENT-FND',
    relatedEntityIds: ['ENT-IMP', 'ENT-DOC'],
  },
];

test('getLocalNeighborhood returns focal node and direct neighbors only', () => {
  const local = getLocalNeighborhood(TEST_ENTITIES, TEST_RELATIONSHIPS, 'ENT-IMP');
  const ids = new Set(local.entities.map((e) => e.id));
  assert.ok(ids.has('ENT-IMP'));
  assert.ok(ids.has('ENT-REC'));
  assert.ok(ids.has('ENT-FND'));
  assert.equal(ids.has('ENT-DOC'), false);
});

test('filterGraphData narrows by entity type and relationship type', () => {
  const findingsOnly = filterGraphData(TEST_ENTITIES, TEST_RELATIONSHIPS, {
    searchQuery: '',
    entityTypes: ['finding'],
    departments: [],
    relationshipTypes: [],
    mode: 'global',
    localFocusEntityId: null,
  });
  assert.equal(findingsOnly.entities.length, 1);
  assert.equal(findingsOnly.entities[0].id, 'ENT-FND');

  const contradictsOnly = filterGraphData(TEST_ENTITIES, TEST_RELATIONSHIPS, {
    searchQuery: '',
    entityTypes: [],
    departments: [],
    relationshipTypes: ['CONTRADICTS'],
    mode: 'global',
    localFocusEntityId: null,
  });
  assert.equal(contradictsOnly.relationships.length, 1);
  assert.ok(contradictsOnly.entities.some((e) => e.id === 'ENT-FND'));
  assert.ok(contradictsOnly.entities.some((e) => e.id === 'ENT-IMP'));
});

test('searchEntities ranks exact code and name matches first', () => {
  const results = searchEntities(TEST_ENTITIES, 'REC-01');
  assert.equal(results[0]?.id, 'ENT-REC');

  const nameResults = searchEntities(TEST_ENTITIES, 'Board Authority');
  assert.equal(nameResults[0]?.id, 'ENT-FND');
});

test('getEntityContext resolves connected entities and supporting documents', () => {
  const ctx = getEntityContext('ENT-FND', TEST_ENTITIES, TEST_RELATIONSHIPS);
  assert.ok(ctx);
  assert.equal(ctx.entity.code, 'FND-01');
  assert.ok(ctx.supportingDocuments.some((d) => d.id === 'ENT-DOC'));
  assert.ok(ctx.connectedEntities.some((c) => c.entity.id === 'ENT-IMP'));
});

test('filterTimelineEvents handles category, department, and empty inputs accurately', () => {
  const decisions = filterTimelineEvents(TEST_EVENTS, 'decision', 'all', '');
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].primaryEntityId, 'ENT-REC');

  const assumptionEvents = filterTimelineEvents(
    TEST_EVENTS,
    'assumption',
    'External Investigation',
    'dual'
  );
  assert.equal(assumptionEvents.length, 1);
  assert.equal(assumptionEvents[0].id, 'EVT-2');

  assert.deepEqual(filterTimelineEvents([], 'all', 'all', ''), []);
});
