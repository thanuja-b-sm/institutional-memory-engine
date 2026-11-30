import {
  ChatMessage,
  Department,
  Entity,
  EntityType,
  EventCategory,
  GraphFilterState,
  OrganizationalEvent,
  Relationship,
  Source,
  SourceFileType,
} from '../types/memory';
import {
  NEXORA_ENTITIES,
  NEXORA_RELATIONSHIPS,
  NEXORA_SOURCES,
} from '../data/nexoraData';

export interface FilteredGraphResult {
  entities: Entity[];
  relationships: Relationship[];
}

/**
 * Pure function returning the 1-hop local neighborhood (or N-hop) around a focal entity.
 */
export function getLocalNeighborhood(
  entities: Entity[],
  relationships: Relationship[],
  focusEntityId: string
): FilteredGraphResult {
  const neighborIds = new Set<string>([focusEntityId]);
  const relevantRelationships: Relationship[] = [];

  for (const rel of relationships) {
    if (rel.sourceId === focusEntityId || rel.targetId === focusEntityId) {
      neighborIds.add(rel.sourceId);
      neighborIds.add(rel.targetId);
      relevantRelationships.push(rel);
    }
  }

  // Also include edges connecting neighbors to each other for richer local context
  const allLocalEdges = relationships.filter(
    (rel) => neighborIds.has(rel.sourceId) && neighborIds.has(rel.targetId)
  );

  return {
    entities: entities.filter((e) => neighborIds.has(e.id)),
    relationships: allLocalEdges.length >= relevantRelationships.length ? allLocalEdges : relevantRelationships,
  };
}

/**
 * Filters entities and relationships deterministically according to active graph filters.
 */
export function filterGraphData(
  entities: Entity[],
  relationships: Relationship[],
  filters: GraphFilterState
): FilteredGraphResult {
  let baseEntities = entities;
  let baseRelationships = relationships;

  if (filters.mode === 'local' && filters.localFocusEntityId) {
    const local = getLocalNeighborhood(entities, relationships, filters.localFocusEntityId);
    baseEntities = local.entities;
    baseRelationships = local.relationships;
  }

  const query = filters.searchQuery.trim().toLowerCase();

  let matchedEntities = baseEntities.filter((entity) => {
    if (filters.entityTypes.length > 0 && !filters.entityTypes.includes(entity.type)) {
      return false;
    }
    if (filters.departments.length > 0 && !filters.departments.includes(entity.department)) {
      return false;
    }
    if (query.length > 0) {
      const haystack = `${entity.code} ${entity.name} ${entity.description} ${entity.department} ${entity.role ?? ''}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });

  // Always retain the local focus entity in local mode even if filters narrow peers
  if (
    filters.mode === 'local' &&
    filters.localFocusEntityId &&
    !matchedEntities.some((e) => e.id === filters.localFocusEntityId)
  ) {
    const focal = baseEntities.find((e) => e.id === filters.localFocusEntityId);
    if (focal) {
      matchedEntities = [focal, ...matchedEntities];
    }
  }

  const visibleIds = new Set(matchedEntities.map((e) => e.id));

  let matchedRelationships = baseRelationships.filter((rel) => {
    if (!visibleIds.has(rel.sourceId) || !visibleIds.has(rel.targetId)) {
      return false;
    }
    if (
      filters.relationshipTypes.length > 0 &&
      !filters.relationshipTypes.includes(rel.type)
    ) {
      return false;
    }
    return true;
  });

  // If relationship filter is active, keep only nodes participating in those relationships
  if (filters.relationshipTypes.length > 0) {
    const connectedIds = new Set<string>();
    for (const rel of matchedRelationships) {
      connectedIds.add(rel.sourceId);
      connectedIds.add(rel.targetId);
    }
    matchedEntities = matchedEntities.filter((e) => connectedIds.has(e.id));
  }

  return {
    entities: matchedEntities,
    relationships: matchedRelationships,
  };
}

/**
 * Global entity search ranked by exact code match, name prefix, then body match.
 */
export function searchEntities(entities: Entity[], query: string, limit = 8): Entity[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const scored = entities
    .map((entity) => {
      const code = entity.code.toLowerCase();
      const name = entity.name.toLowerCase();
      const desc = entity.description.toLowerCase();
      const dept = entity.department.toLowerCase();

      let score = 0;
      if (code === q || name === q) score = 100;
      else if (code.includes(q)) score = 80;
      else if (name.startsWith(q)) score = 70;
      else if (name.includes(q)) score = 55;
      else if (dept.includes(q)) score = 35;
      else if (desc.includes(q)) score = 20;

      return { entity, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.entity.name.localeCompare(b.entity.name));

  return scored.slice(0, limit).map((item) => item.entity);
}

export interface EntityContext {
  entity: Entity;
  connectedEntities: Array<{
    entity: Entity;
    relationship: Relationship;
    direction: 'outgoing' | 'incoming';
  }>;
  relatedDecisions: Entity[];
  supportingDocuments: Entity[];
}

export function getEntityContext(
  entityId: string,
  entities: Entity[],
  relationships: Relationship[]
): EntityContext | null {
  const entity = entities.find((e) => e.id === entityId);
  if (!entity) return null;

  const entityMap = new Map(entities.map((e) => [e.id, e]));
  const connectedEntities: EntityContext['connectedEntities'] = [];

  for (const rel of relationships) {
    if (rel.sourceId === entityId) {
      const target = entityMap.get(rel.targetId);
      if (target) {
        connectedEntities.push({ entity: target, relationship: rel, direction: 'outgoing' });
      }
    } else if (rel.targetId === entityId) {
      const source = entityMap.get(rel.sourceId);
      if (source) {
        connectedEntities.push({ entity: source, relationship: rel, direction: 'incoming' });
      }
    }
  }

  const relatedDecisions = connectedEntities
    .map((c) => c.entity)
    .filter((e) => e.type === 'decision');

  const supportingDocuments = connectedEntities
    .map((c) => c.entity)
    .filter((e) => e.type === 'document' || e.type === 'record');

  return {
    entity,
    connectedEntities,
    relatedDecisions,
    supportingDocuments,
  };
}

export function filterTimelineEvents(
  events: OrganizationalEvent[],
  category: EventCategory | 'all',
  department: Department | 'all',
  searchQuery: string
): OrganizationalEvent[] {
  const q = searchQuery.trim().toLowerCase();
  return events.filter((evt) => {
    if (category !== 'all' && evt.category !== category) return false;
    if (department !== 'all' && evt.department !== department) return false;
    if (q) {
      const hay = `${evt.title} ${evt.summary} ${evt.department} ${evt.evidenceCode ?? ''} ${evt.relatedEntityIds.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Deterministic Ask Memory mock engine designed to be swapped directly with a FastAPI /ask endpoint.
 */
export function generateAskMemoryResponse(query: string): ChatMessage {
  const normalized = query.trim().toLowerCase();
  const nowLabel = 'Just now';

  if (
    normalized.includes('1042') &&
    (normalized.includes('delay') || normalized.includes('late') || normalized.includes('risk') || normalized.includes('why'))
  ) {
    return {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      timestamp: nowLabel,
      summary:
        'Order #1042 (50 units) is delayed because Warehouse B held only 12 units (INV-022), triggering a 38-unit requisition (PR-087) awarded to Supplier A via Decision D-014 on an assumed 48-hour delivery time. Report REP-009 now shows Supplier A averaging 10 days, placing Delivery DEL-042 at risk.',
      content:
        'Reconstructed causal trace across Nexora Trading & Distribution records:',
      causalChain: [
        {
          label: '1. Stock Deficit Identified',
          detail:
            'Order #1042 requested 50 units of HV-400, but Inventory Record INV-022 confirmed only 12 uncommitted units in Warehouse B.',
          entityIds: ['ORD-1042', 'INV-022'],
        },
        {
          label: '2. Expedited Replenishment Decision',
          detail:
            'Procurement issued PR-087 for 38 units. In Meeting MTG-012 (p. 3), Decision D-014 selected Supplier A based on a historical 48-hour delivery assumption.',
          entityIds: ['PR-087', 'D-014', 'MTG-012', 'SUP-A'],
        },
        {
          label: '3. Contradicting Performance Audit',
          detail:
            'Report REP-009 (p. 6) documented that Supplier A’s actual rolling lead time expanded to 10 days, creating an 8-day gap that holds outbound Delivery DEL-042.',
          entityIds: ['REP-009', 'DEL-042', 'RSK-003'],
        },
      ],
      entityIds: ['ORD-1042', 'INV-022', 'PR-087', 'D-014', 'MTG-012', 'REP-009', 'DEL-042'],
      focusSubgraphIds: ['ORD-1042', 'INV-022', 'PR-087', 'D-014', 'SUP-A', 'ASM-004', 'MTG-012', 'REP-009', 'DEL-042', 'RSK-003'],
      citations: [
        {
          id: 'c-ord',
          sourceId: 'SRC-004',
          documentCode: 'ERP-ORD-1042',
          documentTitle: 'Sales Order Ledger Export — Order #1042',
          fileType: 'DOCX',
          pageNumber: 2,
          department: 'Sales',
          excerpt: '50 units HV-400 committed for Nov 16 arrival at Northstar Manufacturing.',
        },
        {
          id: 'c-mtg',
          sourceId: 'SRC-001',
          documentCode: 'MTG-012',
          documentTitle: 'Meeting MTG-012 — Emergency Replenishment Review',
          fileType: 'PDF',
          pageNumber: 3,
          department: 'Management',
          excerpt: 'Decision D-014 approved Supplier A under the assumed 48-hour regional dispatch SLA.',
        },
        {
          id: 'c-rep',
          sourceId: 'SRC-002',
          documentCode: 'REP-009',
          documentTitle: 'Supplier Performance Report REP-009',
          fileType: 'PDF',
          pageNumber: 6,
          department: 'Procurement',
          excerpt: 'Supplier A rolling 30-day average delivery expanded to 10.0 days; expedited lane suspended.',
        },
      ],
      caveat: 'Deterministic demonstration response generated from structured local memory graph.',
    };
  }

  if (normalized.includes('supplier a') || normalized.includes('selected')) {
    return {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      timestamp: nowLabel,
      summary:
        'Supplier A was selected through Decision D-014 (documented in Meeting MTG-012) because Q2 dispatch records indicated a 48-hour expedited turnaround—faster than Supplier B’s 5-day SLA—and qualified for the <72-hour fast-track waiver under Decision D-011.',
      content: 'Evidence-backed selection rationale:',
      causalChain: [
        {
          label: '1. Shortfall Urgency',
          detail:
            'Purchase Request PR-087 needed 38 units delivered by Nov 11 to preserve outbound Delivery DEL-042.',
          entityIds: ['PR-087', 'DEL-042'],
        },
        {
          label: '2. Vendor Comparison in MTG-012',
          detail:
            'David Chen and Alex Morgan selected Supplier A on its assumed 48-hour turnaround (ASM-004) and 6% unit cost advantage over Supplier B.',
          entityIds: ['D-014', 'MTG-012', 'SUP-A', 'SUP-B', 'ASM-004'],
        },
      ],
      entityIds: ['D-014', 'SUP-A', 'MTG-012', 'ASM-004', 'D-011', 'PR-087'],
      focusSubgraphIds: ['D-014', 'SUP-A', 'SUP-B', 'ASM-004', 'MTG-012', 'D-011', 'PR-087'],
      citations: [
        {
          id: 'c-sup-mtg',
          sourceId: 'SRC-001',
          documentCode: 'MTG-012',
          documentTitle: 'Meeting MTG-012 — Emergency Replenishment Review',
          fileType: 'PDF',
          pageNumber: 3,
          department: 'Management',
          excerpt: 'Resolution 2.1: Approved Supplier A over Supplier B based on assumed 48-hour turnaround.',
        },
        {
          id: 'c-sup-pol',
          sourceId: 'SRC-007',
          documentCode: 'POL-04',
          documentTitle: 'Vendor SLA Verification Guidelines (POL-04)',
          fileType: 'PDF',
          pageNumber: 5,
          department: 'Management',
          excerpt: 'Clause 4.2 allows single-vendor fast-track approval for <72h lead-time suppliers.',
        },
      ],
      caveat: 'Deterministic demonstration response generated from structured local memory graph.',
    };
  }

  if (normalized.includes('decision') || normalized.includes('affected')) {
    return {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      timestamp: nowLabel,
      summary:
        'Three recorded decisions directly shaped Order #1042: Decision D-014 (vendor selection of Supplier A), Decision D-015 ($47,500 emergency Finance credit release), and Decision D-011 (the Q4 fast-track single-source waiver that enabled D-014).',
      content: 'Decision dependency map for Order #1042:',
      causalChain: [
        {
          label: 'D-011 — Q4 Single-Source Expedite Policy (Oct 4)',
          detail:
            'Authorized bypassing dual-vendor bidding when assumed lead time is below 72 hours.',
          entityIds: ['D-011', 'DOC-POL-04'],
        },
        {
          label: 'D-014 — Select Supplier A for PR-087 (Nov 9)',
          detail:
            'Awarded 38 replenishment units to Supplier A on a 48-hour lead-time assumption.',
          entityIds: ['D-014', 'PR-087', 'SUP-A'],
        },
        {
          label: 'D-015 — Finance Emergency Credit Release (Nov 9)',
          detail:
            'Sarah Wilson approved $47,500 disbursement contingent on holding the Nov 16 SLA.',
          entityIds: ['D-015', 'PER-SARAH', 'ORD-1042'],
        },
      ],
      entityIds: ['D-014', 'D-015', 'D-011', 'ORD-1042', 'PR-087', 'MTG-012'],
      focusSubgraphIds: ['ORD-1042', 'PR-087', 'D-014', 'D-015', 'D-011', 'MTG-012', 'DOC-POL-04'],
      citations: [
        {
          id: 'c-dec-1',
          sourceId: 'SRC-001',
          documentCode: 'MTG-012',
          documentTitle: 'Meeting MTG-012 — Emergency Replenishment Review',
          fileType: 'PDF',
          pageNumber: 4,
          department: 'Finance',
          excerpt: 'Sarah Wilson authorized expedited $47.5k release (D-015) alongside vendor approval D-014.',
        },
      ],
      caveat: 'Deterministic demonstration response generated from structured local memory graph.',
    };
  }

  if (normalized.includes('assumption') || normalized.includes('challenge') || normalized.includes('drift') || normalized.includes('recent')) {
    return {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      timestamp: nowLabel,
      summary:
        'Two active assumptions are currently challenged by newer operational evidence: Supplier A’s 48-hour delivery assumption (ASM-004, contradicted by Report REP-009 showing 10-day lead times) and Warehouse B’s 25-unit safety stock buffer (ASM-002, breached by INV-022).',
      content: 'Active assumption conflicts in organizational memory:',
      causalChain: [
        {
          label: 'ASM-004 — Supplier A 48-Hour Delivery (High Impact)',
          detail:
            'Originally logged in MTG-012 (p. 3), now contradicted by REP-009 (p. 6) showing 10.0-day actual turnaround across 9 Q4 deliveries.',
          entityIds: ['ASM-004', 'REP-009', 'D-014', 'RSK-003'],
        },
        {
          label: 'ASM-002 — Warehouse B 25-Unit Safety Buffer (Medium Impact)',
          detail:
            'Stock snapshot INV-022 showed 12 units available when Order #1042 demanded 50 units, demonstrating buffer under-sizing.',
          entityIds: ['ASM-002', 'INV-022', 'EVT-001'],
        },
      ],
      entityIds: ['ASM-004', 'REP-009', 'MTG-012', 'D-014', 'ASM-002', 'INV-022'],
      focusSubgraphIds: ['ASM-004', 'REP-009', 'MTG-012', 'D-014', 'RSK-003', 'ASM-002', 'INV-022'],
      citations: [
        {
          id: 'c-asm-1',
          sourceId: 'SRC-002',
          documentCode: 'REP-009',
          documentTitle: 'Supplier Performance Report REP-009',
          fileType: 'PDF',
          pageNumber: 6,
          department: 'Procurement',
          excerpt: 'Supplier A rolling 30-day average fulfillment increased from 2.1 days to 10.0 days.',
        },
        {
          id: 'c-asm-2',
          sourceId: 'SRC-003',
          documentCode: 'INV-022',
          documentTitle: 'Warehouse B Stock Audit CSV (INV-022)',
          fileType: 'CSV',
          pageNumber: 1,
          department: 'Inventory',
          excerpt: 'SKU HV-400 physical count: 12 available; 25-unit safety stock threshold breached.',
        },
      ],
      caveat: 'Deterministic demonstration response generated from structured local memory graph.',
    };
  }

  // General deterministic entity-aware search fallback
  const matched = searchEntities(NEXORA_ENTITIES, query, 4);
  if (matched.length > 0) {
    const ids = matched.map((m) => m.id);
    const primary = matched[0];
    return {
      id: `msg-a-${Date.now()}`,
      role: 'assistant',
      timestamp: nowLabel,
      summary: `Found ${matched.length} matching memory records related to "${query}", anchored by ${primary.name} (${primary.code}) in ${primary.department}.`,
      content: primary.description,
      causalChain: matched.map((m, idx) => ({
        label: `${idx + 1}. ${m.name} (${m.code})`,
        detail: m.description,
        entityIds: [m.id],
      })),
      entityIds: ids,
      focusSubgraphIds: ids,
      citations: NEXORA_SOURCES.slice(0, 2).map((s) => ({
        id: `c-gen-${s.id}`,
        sourceId: s.id,
        documentCode: s.code,
        documentTitle: s.title,
        fileType: s.fileType,
        pageNumber: 1,
        department: s.department,
        excerpt: s.rawExcerpt.slice(0, 160) + '…',
      })),
      caveat: 'Deterministic demonstration response from local Nexora dataset.',
    };
  }

  return {
    id: `msg-a-${Date.now()}`,
    role: 'assistant',
    timestamp: nowLabel,
    summary:
      'No direct entity match was found for that phrasing in the Nexora Trading & Distribution demonstration dataset. Try querying Order #1042, Decision D-014, Supplier A, Meeting MTG-012, or Report REP-009.',
    content:
      'In a connected FastAPI deployment, this query would run hybrid semantic + graph traversal across indexed organizational documents.',
    entityIds: ['ORD-1042', 'D-014', 'REP-009'],
    focusSubgraphIds: ['ORD-1042', 'D-014', 'ASM-004', 'REP-009'],
    caveat: 'Local demonstration service — no live LLM call executed.',
  };
}

/**
 * Creates a deterministic mock uploaded source record for the Sources workspace.
 */
export function buildMockUploadedSource(
  filename: string,
  fileSizeKb: number,
  department: Department
): Source {
  const ext = filename.split('.').pop()?.toUpperCase() ?? 'PDF';
  const validExt: SourceFileType =
    ext === 'DOCX' || ext === 'TXT' || ext === 'CSV' ? ext : 'PDF';
  const idNum = Math.floor(100 + (filename.length * 17) % 899);
  const code = `DOC-${idNum}`;

  return {
    id: `SRC-UP-${Date.now()}`,
    code,
    filename,
    title: filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
    fileType: validExt,
    fileSizeKb: Math.max(12, Math.round(fileSizeKb)),
    department,
    uploadedBy: 'Alex Morgan',
    uploadedAt: 'Just now',
    status: 'pending',
    extractionSummary: 'Queued for entity & relationship extraction',
    pageCount: validExt === 'CSV' || validExt === 'TXT' ? 1 : 4,
    rawExcerpt: `Simulated ingestion preview for ${filename}. Detected references to Order #1042, Supplier B backup capacity (4.8-day SLA), and Delivery DEL-042 carrier rescheduling options.`,
    extractedEntities: [
      { code: 'ORD-1042', name: 'Order #1042', type: 'order', department: 'Sales', matchedEntityId: 'ORD-1042' },
      { code: 'SUP-B', name: 'Supplier B', type: 'supplier', department: 'Procurement', matchedEntityId: 'SUP-B' },
      { code: 'DEL-042', name: 'Delivery DEL-042', type: 'order', department: 'Logistics', matchedEntityId: 'DEL-042' },
    ],
    proposedRelationships: [
      {
        sourceCode: 'SUP-B',
        relationType: 'IMPACTS',
        targetCode: 'ORD-1042',
        rationale: 'Proposed split-order contingency referenced in uploaded document',
      },
      {
        sourceCode: code,
        relationType: 'DOCUMENTED_IN',
        targetCode: 'DEL-042',
        rationale: 'Updated carrier slot extension memo linked to DEL-042',
      },
    ],
  };
}

export function getGraphMetrics(entities: Entity[], relationships: Relationship[]) {
  const verifiedRelationships = relationships.filter((r) => r.verified).length;
  const decisionsCount = entities.filter((e) => e.type === 'decision').length;
  const riskCount = entities.filter((e) => e.type === 'risk').length;
  return {
    totalEntities: entities.length,
    verifiedRelationships,
    decisionsCount,
    riskCount,
  };
}

export function getEntityById(id: string, entities: Entity[] = NEXORA_ENTITIES): Entity | undefined {
  return entities.find((e) => e.id === id);
}

export function getRelationshipById(
  id: string,
  relationships: Relationship[] = NEXORA_RELATIONSHIPS
): Relationship | undefined {
  return relationships.find((r) => r.id === id);
}
