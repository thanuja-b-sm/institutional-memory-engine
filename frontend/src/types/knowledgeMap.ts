import type { PassageLocator } from './memory';

export type KnowledgeNodeKind =
  | 'incident'
  | 'finding'
  | 'decision'
  | 'cause_hypothesis'
  | 'source'
  | 'passage'
  | 'department'
  | 'responsibility'
  | 'action'
  | 'outcome'
  | 'reassessment';

export type KnowledgeRelationshipType =
  | 'INCIDENT_SIMILAR_TO'
  | 'SUPPORTED_BY'
  | 'CONTRADICTED_BY'
  | 'POSSIBLY_CAUSED_BY'
  | 'CAUSED_BY'
  | 'ADDRESSED_BY'
  | 'JUSTIFIED_BY'
  | 'RESPONSIBLE_FOR'
  | 'OWNED_BY'
  | 'RESULTED_IN'
  | 'SUPERSEDES'
  | 'RELATED_TO';

export type EpistemicCategory = 'observed_fact' | 'hypothesis' | 'confirmed_explanation';
export type EdgeReviewStatus = 'pending_review' | 'approved' | 'rejected' | 'superseded';
export type HypothesisStatus =
  | 'under_investigation'
  | 'supported'
  | 'rejected'
  | 'inconclusive'
  | 'superseded';
export type EvidenceRole = 'supports' | 'challenges' | 'contextual';

export interface EdgeEvidenceInput {
  evidenceRole: EvidenceRole;
  sourceId?: string;
  sourceChunkId?: number;
  incidentId?: string;
  decisionVersionId?: string;
  quote?: string;
}

export interface KnowledgeEdgeEvidence {
  id: number;
  evidenceRole: EvidenceRole;
  sourceId?: string | null;
  sourceChunkId?: number | null;
  incidentId?: string | null;
  decisionVersionId?: string | null;
  quote?: string | null;
  documentTitle?: string | null;
  locator?: PassageLocator | null;
  pageNumber?: number | null;
}

export interface KnowledgeNode {
  key: string;
  kind: KnowledgeNodeKind;
  id: string;
  label: string;
  subtitle?: string | null;
  description?: string | null;
  epistemicCategory: EpistemicCategory;
  status?: string | null;
  occurredAt?: string | null;
  department?: string | null;
  metadata: Record<string, unknown>;
  hasMore: boolean;
}

export interface KnowledgeEdge {
  id: string;
  sourceKey: string;
  sourceKind: KnowledgeNodeKind;
  sourceId: string;
  targetKey: string;
  targetKind: KnowledgeNodeKind;
  targetId: string;
  relationshipType: KnowledgeRelationshipType;
  epistemicCategory: EpistemicCategory;
  reviewStatus: EdgeReviewStatus;
  hypothesisStatus?: HypothesisStatus | null;
  confidence?: number | null;
  rationale?: string | null;
  origin: 'system' | 'ai' | 'human';
  analysisId?: string | null;
  supersedesEdgeId?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  evidence: KnowledgeEdgeEvidence[];
}

export interface KnowledgeGraphResponse {
  focalKey?: string | null;
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  truncated: boolean;
  totalMatchingNodes: number;
}

export interface KnowledgeGraphFilters {
  focalKind?: KnowledgeNodeKind;
  focalId?: string;
  q?: string;
  entityTypes?: KnowledgeNodeKind[];
  relationshipTypes?: KnowledgeRelationshipType[];
  reviewStatuses?: EdgeReviewStatus[];
  includePassages?: boolean;
  limit?: number;
}

export interface KnowledgeExtractionResult {
  summary: string;
  model: string;
  createdEntities: number;
  proposedEdges: number;
  omittedItems: number;
}

export interface VerifiedAnalysisCitation {
  label: string;
  kind: KnowledgeNodeKind;
  recordId: string;
  quote: string;
  evidenceRole: EvidenceRole;
  sourceId?: string | null;
  sourceChunkId?: number | null;
  incidentId?: string | null;
  decisionVersionId?: string | null;
  documentTitle?: string | null;
  locator?: PassageLocator | null;
  pageNumber?: number | null;
}

export interface IncidentComparisonData {
  status?: 'comparison' | 'insufficient_evidence';
  incidentSummary?: string;
  similarIncidents?: {
    incidentId: string;
    title: string;
    occurredAt?: string;
    similarities: string[];
    differences: string[];
    citations: VerifiedAnalysisCitation[];
  }[];
  previouslyIdentifiedCauses?: string[];
  potentialCauses?: {
    causeEntityId: string;
    title: string;
    explanation: string;
    epistemicCategory: EpistemicCategory;
    previouslyIdentified: boolean;
    supportingCitations: VerifiedAnalysisCitation[];
    contradictingCitations: VerifiedAnalysisCitation[];
    uncertaintyNote: string;
  }[];
  previousDecisions?: {
    decisionId: string;
    decisionTitle: string;
    correctiveActions: string[];
    addressedIssue: 'yes' | 'partially' | 'no' | 'unknown';
    assessment: string;
    citations: VerifiedAnalysisCitation[];
  }[];
  responsibleTeams?: string[];
  remainingUnknowns?: string[];
  suggestedQuestions?: string[];
  proposedEdgeIds?: string[];
}

export interface IncidentAnalysis {
  id: string;
  incidentId: string;
  status: 'running' | 'completed' | 'partial' | 'failed';
  provider: string;
  model: string;
  promptVersion: string;
  summary?: string | null;
  analysisData: IncidentComparisonData;
  errorMessage?: string | null;
  startedAt: string;
  completedAt?: string | null;
}

export interface IncidentReassessment {
  id: string;
  incidentId: string;
  supersedesReassessmentId?: string | null;
  causeEntityId?: string | null;
  previousExplanation?: string | null;
  newExplanation: string;
  epistemicCategory: 'hypothesis' | 'confirmed_explanation';
  assessmentStatus: HypothesisStatus;
  rationale: string;
  evidenceRefs: Record<string, unknown>[];
  approvedByName: string;
  approvedAt: string;
}

export interface KnowledgeReviewEvent {
  id: number;
  targetKind: 'edge' | 'cause_hypothesis';
  targetId: string;
  action: string;
  previousStatus?: string | null;
  newStatus: string;
  note?: string | null;
  actorName: string;
  occurredAt: string;
}

export interface IncidentKnowledgeDetail {
  incidentId: string;
  latestAnalysis?: IncidentAnalysis | null;
  reassessments: IncidentReassessment[];
  edges: KnowledgeEdge[];
  reviewEvents: KnowledgeReviewEvent[];
}

export interface KnowledgeMapApi {
  getKnowledgeGraph(
    workspace: string,
    filters: KnowledgeGraphFilters,
    signal: AbortSignal
  ): Promise<KnowledgeGraphResponse>;
  extractWorkspaceKnowledge(workspace: string): Promise<KnowledgeExtractionResult>;
  getIncidentKnowledge(
    workspace: string,
    incidentId: string,
    signal: AbortSignal
  ): Promise<IncidentKnowledgeDetail>;
  analyzeIncidentHistory(
    workspace: string,
    incidentId: string,
    force?: boolean
  ): Promise<IncidentAnalysis>;
  reassessIncident(
    workspace: string,
    incidentId: string,
    input: {
      causeEntityId?: string;
      previousExplanation?: string;
      newExplanation: string;
      epistemicCategory: 'hypothesis' | 'confirmed_explanation';
      assessmentStatus: HypothesisStatus;
      rationale: string;
      supersedesReassessmentId?: string;
      supersedesEdgeId?: string;
      evidence: EdgeEvidenceInput[];
    }
  ): Promise<IncidentReassessment>;
  createKnowledgeEdge(
    workspace: string,
    input: {
      sourceKind: KnowledgeNodeKind;
      sourceId: string;
      targetKind: KnowledgeNodeKind;
      targetId: string;
      relationshipType: KnowledgeRelationshipType;
      epistemicCategory: EpistemicCategory;
      hypothesisStatus?: HypothesisStatus;
      rationale?: string;
      evidence: EdgeEvidenceInput[];
    }
  ): Promise<KnowledgeEdge>;
  reviewKnowledgeEdge(
    workspace: string,
    edgeId: string,
    input: {
      decision: 'approve' | 'reject' | 'supersede';
      hypothesisStatus?: HypothesisStatus;
      epistemicCategory?: EpistemicCategory;
      note?: string;
    }
  ): Promise<KnowledgeEdge>;
  createCauseHypothesis(
    workspace: string,
    input: {
      title: string;
      description: string;
      incidentId?: string;
      department?: string;
      epistemicCategory: 'hypothesis' | 'confirmed_explanation';
      assessmentStatus: HypothesisStatus;
      evidence: EdgeEvidenceInput[];
    }
  ): Promise<{ id: string; title: string; edge?: KnowledgeEdge | null }>;
  reviewCauseHypothesis(
    workspace: string,
    causeId: string,
    input: {
      assessmentStatus: HypothesisStatus;
      epistemicCategory?: 'hypothesis' | 'confirmed_explanation';
      note?: string;
      evidence?: EdgeEvidenceInput[];
    }
  ): Promise<{ id: string; assessmentStatus: HypothesisStatus; epistemicCategory: EpistemicCategory }>;
}
