import type { DecisionStatus, ReviewProviderState } from './decision';
import type { EvidenceReference } from './memory';

export type EvidenceKind = 'documents' | 'decisions' | 'incidents';
export type EvidenceLocation =
  | { kind: 'passage'; passageId: number; reference: EvidenceReference }
  | { kind: 'decision'; decisionId: string; versionId: string; number: number; field: string; title: string; status: DecisionStatus }
  | { kind: 'incident'; incidentId: string; field: 'title' | 'description'; title: string; occurredAt: string };

export type EvidenceKey =
  | Pick<Extract<EvidenceLocation, { kind: 'passage' }>, 'kind' | 'passageId'>
  | Pick<Extract<EvidenceLocation, { kind: 'decision' }>, 'kind' | 'versionId' | 'field'>
  | Pick<Extract<EvidenceLocation, { kind: 'incident' }>, 'kind' | 'incidentId' | 'field'>;

export interface AskEvidence { location: EvidenceLocation; excerpt: string }
export interface AskSearch { question: string; kinds: EvidenceKind[]; sourceIds?: string[] }
export type AskMatches = Record<EvidenceKind, AskEvidence[]> & { retrieval: 'keyword' | 'indexing' | 'hybrid' };
export interface AskPreview {
  requestId: string;
  model: string;
  expiresAt: string;
  question: string;
  evidence: (AskEvidence & { label: string })[];
}

export interface AskAnswer {
  status: 'answer' | 'insufficient_evidence';
  claims: { statement: string; citations: { quote: string; location: EvidenceLocation }[] }[];
  gaps: string[];
}

export interface AskMemoryApi {
  getAskProvider(workspace: string, signal: AbortSignal): Promise<ReviewProviderState>;
  setAskProvider(workspace: string, enabled: boolean, termsConfirmed: boolean): Promise<ReviewProviderState>;
  askSearch(workspace: string, input: AskSearch): Promise<AskMatches>;
  askPreview(workspace: string, question: string, evidence: EvidenceKey[]): Promise<AskPreview>;
  askGenerate(workspace: string, question: string, requestId: string): Promise<AskAnswer>;
}
