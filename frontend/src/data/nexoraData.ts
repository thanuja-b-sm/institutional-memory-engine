import organizationFixture from '../../../data/sample/nexora/organization.json';
import entitiesFixture from '../../../data/sample/nexora/entities.json';
import relationshipsFixture from '../../../data/sample/nexora/relationships.json';
import sourcesFixture from '../../../data/sample/nexora/sources.json';
import eventsFixture from '../../../data/sample/nexora/events.json';
import insightsFixture from '../../../data/sample/nexora/insights.json';
import {
  Department,
  Entity,
  EntityType,
  EventCategory,
  EvidenceReference,
  EvidenceStatus,
  ExtractedEntityPreview,
  InsightEvidenceItem,
  InsightSeverity,
  InsightStatus,
  MemoryInsight,
  Organization,
  OrganizationalEvent,
  ProposedRelationshipPreview,
  Relationship,
  RelationshipType,
  ReviewStatus,
  Source,
  SourceFileType,
  SourceStatus,
} from '../types/memory';
import {
  EMPTY_SANDBOX_ORGANIZATION,
  INITIAL_CHAT_CONVERSATIONS,
  INITIAL_NOTIFICATIONS,
} from './mockUiData';

export { INITIAL_CHAT_CONVERSATIONS, INITIAL_NOTIFICATIONS };

const PRIMARY_ORGANIZATION: Organization = {
  id: organizationFixture.id,
  name: organizationFixture.name,
  subtitle: organizationFixture.description,
  isDemo: Boolean(organizationFixture.metadata.isDemo),
  region: organizationFixture.metadata.region,
};

export const ORGANIZATIONS: Organization[] = [
  PRIMARY_ORGANIZATION,
  EMPTY_SANDBOX_ORGANIZATION,
];

export const NEXORA_ENTITIES: Entity[] = entitiesFixture.map((raw) => {
  const rawMeta = { ...(raw.metadata as Record<string, unknown>) };
  const role = typeof rawMeta.role === 'string' ? rawMeta.role : undefined;
  const status = typeof rawMeta.status === 'string' ? rawMeta.status : undefined;
  const evidenceRefs = Array.isArray(rawMeta.evidenceRefs)
    ? (rawMeta.evidenceRefs as EvidenceReference[])
    : [];

  delete rawMeta.role;
  delete rawMeta.status;
  delete rawMeta.evidenceRefs;

  const cleanMetadata: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMeta)) {
    if (v !== null && v !== undefined) {
      cleanMetadata[k] = String(v);
    }
  }

  return {
    id: raw.id,
    code: raw.code ?? raw.id,
    name: raw.name,
    type: raw.type as EntityType,
    department: (raw.department ?? 'Management') as Department,
    description: raw.description ?? '',
    role,
    status,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    metadata: cleanMetadata,
    evidenceRefs,
    layoutHint: raw.layout_hint ?? undefined,
  };
});

const SOURCE_NAME_BY_ID = new Map(sourcesFixture.map((s) => [s.id, s.name]));

export const NEXORA_SOURCES: Source[] = sourcesFixture.map((raw) => {
  const meta = raw.metadata as {
    code: string;
    uploadedBy: string;
    extractionSummary: string;
    pageCount?: number | null;
    extractedEntities?: ExtractedEntityPreview[];
    proposedRelationships?: ProposedRelationshipPreview[];
  };

  return {
    id: raw.id,
    code: meta.code,
    filename: raw.original_filename ?? raw.name,
    title: raw.name,
    fileType: raw.file_type as SourceFileType,
    fileSizeKb: Math.max(0, Math.round((raw.file_size_bytes ?? 0) / 1024)),
    department: (raw.department ?? 'Management') as Department,
    uploadedBy: meta.uploadedBy,
    uploadedAt: raw.uploaded_at,
    status: raw.status as SourceStatus,
    extractionSummary: meta.extractionSummary,
    pageCount: meta.pageCount ?? undefined,
    errorMessage: raw.error_message ?? undefined,
    extractedEntities: meta.extractedEntities ?? [],
    proposedRelationships: meta.proposedRelationships ?? [],
    rawExcerpt: raw.chunks.map((c) => c.content).join('\n\n'),
  };
});

export const NEXORA_RELATIONSHIPS: Relationship[] = relationshipsFixture.map((raw) => {
  const availableEv = raw.evidence.find(
    (ev) => ev.availability_status === 'available' && Boolean(ev.excerpt)
  );

  let evidenceRef: EvidenceReference | undefined;
  if (availableEv && availableEv.excerpt) {
    const evMeta = availableEv.metadata as {
      evidenceRefId?: string;
      documentCode?: string;
      section?: string | null;
    };
    evidenceRef = {
      id: evMeta.evidenceRefId ?? `rel-ev-${raw.id}`,
      sourceId: availableEv.source_id,
      documentCode: evMeta.documentCode ?? availableEv.source_id,
      documentTitle: SOURCE_NAME_BY_ID.get(availableEv.source_id) ?? availableEv.source_id,
      pageNumber: availableEv.page_number ?? undefined,
      section: evMeta.section ?? undefined,
      excerpt: availableEv.excerpt,
      capturedAt: raw.created_at,
    };
  }

  return {
    id: raw.id,
    sourceId: raw.source_entity_id,
    targetId: raw.target_entity_id,
    type: raw.type as RelationshipType,
    label: raw.metadata.label,
    description: raw.metadata.description,
    verified: raw.review_status === 'verified',
    reviewStatus: raw.review_status as ReviewStatus,
    evidenceStatus: raw.evidence_status as EvidenceStatus,
    confidence: raw.confidence,
    createdAt: raw.created_at,
    evidenceRef,
  };
});

export const NEXORA_TIMELINE_EVENTS: OrganizationalEvent[] = eventsFixture.map((raw) => {
  const meta = raw.metadata as {
    displayDate: string;
    displayTime: string;
    actorName?: string;
    evidenceCode?: string;
    assumptionShift?: { previous: string; observed: string };
  };
  const primary = raw.entities.find((e) => e.role === 'primary')?.entity_id ?? '';
  const related = raw.entities
    .filter((e) => e.role !== 'primary')
    .map((e) => e.entity_id);

  return {
    id: raw.id,
    timestamp: raw.occurred_at,
    displayDate: meta.displayDate,
    displayTime: meta.displayTime,
    title: raw.title,
    summary: raw.description,
    category: raw.type as EventCategory,
    department: (raw.department ?? 'Management') as Department,
    primaryEntityId: primary,
    relatedEntityIds: related,
    actorName: meta.actorName,
    evidenceCode: meta.evidenceCode,
    assumptionShift: meta.assumptionShift,
  };
});

export const NEXORA_INSIGHTS: MemoryInsight[] = insightsFixture.map((raw) => {
  const meta = raw.metadata as {
    code: string;
    detectedAt: string;
    department: Department;
    reasoning: string;
    originalAssumption: MemoryInsight['originalAssumption'];
    newEvidence: MemoryInsight['newEvidence'];
    relatedDecisionId: string;
    affectedEntityIds: string[];
  };

  const evidence: InsightEvidenceItem[] = raw.evidence.map((ev) => ({
    sourceId: ev.source_id,
    evidenceRole: ev.evidence_role as InsightEvidenceItem['evidenceRole'],
    pageNumber: ev.page_number,
    excerpt: ev.excerpt,
  }));

  return {
    id: raw.id,
    code: meta.code,
    title: raw.title,
    category: raw.type as MemoryInsight['category'],
    severity: raw.severity as InsightSeverity,
    status: raw.status as InsightStatus,
    detectedAt: meta.detectedAt,
    department: meta.department,
    summary: raw.description,
    reasoning: meta.reasoning,
    originalAssumption: meta.originalAssumption,
    newEvidence: meta.newEvidence,
    relatedDecisionId: meta.relatedDecisionId,
    affectedEntityIds: meta.affectedEntityIds,
    supportingSourceIds: evidence.map((e) => e.sourceId),
    confidence: raw.confidence,
    evidence,
  };
});
