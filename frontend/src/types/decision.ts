import type { EvidenceReference } from './memory';

export interface Identifier {
  kind: 'asset' | 'lot';
  value: string;
}

export interface DecisionFields {
  title: string;
  rationale: string;
  assumptions: string;
  scope: string;
  authority: string;
  effectiveDate: string | null;
  reviewCondition: string;
  identifiers: Identifier[];
}

export interface DecisionSummary {
  id: string;
  title: string;
  activeVersion: number | null;
  hasOpenReview: boolean;
  updatedAt: string;
}

export interface IncidentSummary {
  id: string;
  title: string;
  occurredAt: string;
}

export interface IncidentDetail extends IncidentSummary {
  description: string;
  identifiers: Identifier[];
  evidence: EvidenceReference[];
  decisions: DecisionSummary[];
}

export interface IncidentWrite {
  title: string;
  description: string;
  occurredAt: string;
  identifiers: Identifier[];
  passageIds: number[];
}

export type ReviewOutcome = 'approve' | 'revise' | 'reaffirm' | 'defer';
export type AuditPacketFormat = 'markdown' | 'json';

export interface ReviewView {
  id: string;
  revision: number;
  incidentId: string | null;
  baseVersionId: string | null;
  approvedVersionId: string | null;
  fields: DecisionFields;
  evidence: EvidenceReference[];
  outcome: ReviewOutcome | null;
  reason: string | null;
  reviewerName: string | null;
  closedAt: string | null;
}

export interface ReviewWrite {
  revision: number;
  fields: DecisionFields;
  passageIds: number[];
}

export interface ReviewSubmit extends ReviewWrite {
  outcome: ReviewOutcome;
  reason: string;
}

export interface DecisionVersion {
  id: string;
  number: number;
  fields: DecisionFields;
  evidence: EvidenceReference[];
}

export interface DecisionDetail extends DecisionSummary {
  openReview: ReviewView | null;
  history: ReviewView[];
  versions: DecisionVersion[];
}

export interface RelatedRecord {
  id: string;
  title: string;
  reason: 'linked' | 'identifier' | 'text';
}

export interface MatchRequest {
  question?: string;
  identifiers?: Identifier[];
  decisionId?: string;
  incidentId?: string;
  sourceIds?: string[];
}

export interface MatchResult {
  decisions: RelatedRecord[];
  incidents: RelatedRecord[];
  passages: EvidenceReference[];
  retrieval: 'keyword' | 'indexing' | 'hybrid';
}

export interface DecisionApi {
  listDecisions(workspace: string, offset: number, signal: AbortSignal): Promise<DecisionSummary[]>;
  createDecision(workspace: string, title: string, incidentId?: string): Promise<DecisionDetail>;
  getDecision(workspace: string, id: string, signal: AbortSignal): Promise<DecisionDetail>;
  listIncidents(workspace: string, offset: number, signal: AbortSignal): Promise<IncidentSummary[]>;
  logIncident(workspace: string, input: IncidentWrite): Promise<IncidentDetail>;
  getIncident(workspace: string, id: string, signal: AbortSignal): Promise<IncidentDetail>;
  startDecisionReview(workspace: string, decisionId: string, incidentId?: string): Promise<ReviewView>;
  saveDecisionReview(workspace: string, decisionId: string, reviewId: string, input: ReviewWrite): Promise<ReviewView>;
  submitDecisionReview(workspace: string, decisionId: string, reviewId: string, input: ReviewSubmit): Promise<ReviewView>;
  matchRecords(workspace: string, input: MatchRequest, signal: AbortSignal): Promise<MatchResult>;
  getDecisionAuditPacketUrl(workspace: string, decisionId: string, format: AuditPacketFormat): string;
  downloadDecisionAuditPacket(workspace: string, decisionId: string, format: AuditPacketFormat): Promise<{ blob: Blob; filename: string }>;
}
