import {
  Department,
  Entity,
  EventCategory,
  GraphFilterState,
  OrganizationalEvent,
  Relationship,
} from '../types/memory';

export interface FilteredGraphResult {
  entities: Entity[];
  relationships: Relationship[];
}

/**
 * Pure function returning the 1-hop local neighborhood around a focal entity.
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

export function getEntityById(id: string, entities: Entity[]): Entity | undefined {
  return entities.find((e) => e.id === id);
}

export function getRelationshipById(
  id: string,
  relationships: Relationship[]
): Relationship | undefined {
  return relationships.find((r) => r.id === id);
}
