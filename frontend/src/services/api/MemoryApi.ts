import type { AskMemoryApi } from '../../types/askMemory';
import type { DecisionApi } from '../../types/decision';
import type { KnowledgeMapApi } from '../../types/knowledgeMap';
import type { TimelineApi } from '../../types/timeline';
import {
  EvidenceSearchRequest,
  EvidenceSearchResult,
  DocumentUpdate,
  FindingWrite,
  MemoryInsight,
  Organization,
  PassageDetail,
  Source,
  DocumentAnalysis,
  UpdateInsightStatusRequest,
  UploadSourceInput,
  IntakeSource,
  NoteSourceInput,
  SourceLibrary,
  WorkspaceData,
  WorkspaceMember,
  ManagedWorkspaceRole,
} from '../../types/memory';

/**
 * Authoritative frontend API contract backed exclusively by the FastAPI PostgreSQL backend.
 */
export interface MemoryApi extends DecisionApi, AskMemoryApi, KnowledgeMapApi, TimelineApi {
  renameWorkspace(workspace: string, name: string): Promise<Organization>;
  listMembers(workspace: string, signal: AbortSignal): Promise<{ members: WorkspaceMember[] }>;
  assignMember(workspace: string, email: string, role: ManagedWorkspaceRole): Promise<WorkspaceMember>;
  changeMemberRole(workspace: string, id: string, role: ManagedWorkspaceRole): Promise<WorkspaceMember>;
  removeMember(workspace: string, id: string): Promise<void>;
  createWorkspace(name: string): Promise<Organization>;
  getOrganization(organizationId?: string): Promise<Organization>;
  getWorkspace(organizationId: string, signal: AbortSignal): Promise<WorkspaceData>;
  getSources(organizationId?: string): Promise<Source[]>;
  getSource(sourceId: string, organizationId: string, signal: AbortSignal): Promise<Source>;
  getPassage(sourceId: string, passageId: string, organizationId: string, signal: AbortSignal): Promise<PassageDetail>;
  getDocumentAnalysis(sourceId: string, organizationId: string, signal: AbortSignal): Promise<DocumentAnalysis | null>;
  retryDocumentAnalysis(sourceId: string, organizationId: string): Promise<DocumentAnalysis>;
  updateDocumentFindingDraft(sourceId: string, organizationId: string, analysisId: string, findingId: string,
    update: { title?: string; statement?: string; rejected?: boolean }): Promise<DocumentAnalysis>;
  approveDocumentFinding(sourceId: string, organizationId: string, analysisId: string, findingId: string,
    update: { title?: string; statement?: string }): Promise<DocumentAnalysis>;
  getSourceDownloadUrl(sourceId: string, organizationId: string): string;
  updateDocument(workspace: string, id: string, update: DocumentUpdate): Promise<Source>;
  archiveDocument(workspace: string, id: string): Promise<Source>;
  writeFinding(workspace: string, input: FindingWrite, id?: string): Promise<MemoryInsight>;
  setFindingArchived(workspace: string, id: string, archived: boolean): Promise<MemoryInsight>;
  uploadSource(input: UploadSourceInput): Promise<IntakeSource>;
  createNote(input: NoteSourceInput): Promise<IntakeSource>;
  getSourceLibrary(workspace: string, options: {
    query?: string; archived?: boolean; cursor?: string; signal: AbortSignal;
  }): Promise<SourceLibrary>;
  searchEvidence(request: EvidenceSearchRequest, signal: AbortSignal): Promise<EvidenceSearchResult>;
  getInsights(organizationId?: string): Promise<MemoryInsight[]>;
  updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight>;
}
