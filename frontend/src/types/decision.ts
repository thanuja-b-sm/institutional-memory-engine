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
  getReviewProvider(workspace: string, signal: AbortSignal): Promise<ReviewProviderState>;
  setReviewProvider(workspace: string, enabled: boolean, termsConfirmed: boolean): Promise<ReviewProviderState>;
  previewGemini(workspace: string, decisionId: string, reviewId: string, passageIds: number[]): Promise<GeminiPreview>;
  compareWithGemini(workspace: string, decisionId: string, reviewId: string, requestId: string): Promise<GeminiComparison>;
  matchRecords(workspace: string, input: MatchRequest, signal: AbortSignal): Promise<MatchResult>;
}

export interface ReviewProviderState {
  configured: boolean;
  enabled: boolean;
  approvedAt: string | null;
}

export interface GeminiPreview {
  requestId: string;
  model: string;
  expiresAt: string;
  context: Pick<DecisionFields, 'title' | 'rationale' | 'assumptions' | 'scope'>;
  passages: { label: string; excerpt: string; reference: EvidenceReference }[];
}

export interface GeminiComparison {
  status: 'comparison' | 'insufficient_evidence';
  findings: {
    kind: 'supports' | 'challenges' | 'conflict';
    statement: string;
    citations: { quote: string; reference: EvidenceReference }[];
  }[];
  gaps: string[];
}
