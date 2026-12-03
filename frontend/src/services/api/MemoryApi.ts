import {
  ComparisonRequest,
  ComparisonResult,
  DocumentUpdate,
  EntityDetailData,
  FindingWrite,
  GraphData,
  MemoryInsight,
  Organization,
  OrganizationalEvent,
  OverviewData,
  Source,
  TimelineFilters,
  UpdateInsightStatusRequest,
  UploadSourceInput,
  WorkspaceData,
} from '../../types/memory';

/**
 * Authoritative frontend API contract backed exclusively by the FastAPI PostgreSQL backend.
 */
export interface MemoryApi {
  createWorkspace(name: string): Promise<Organization>;
  getOrganization(organizationId?: string): Promise<Organization>;
  getOverview(organizationId?: string): Promise<OverviewData>;
  getWorkspace(organizationId: string, signal: AbortSignal): Promise<WorkspaceData>;
  getGraph(organizationId?: string, signal?: AbortSignal): Promise<GraphData>;
  getEntity(entityId: string, organizationId?: string): Promise<EntityDetailData>;
  getEntityNeighborhood(entityId: string, organizationId?: string): Promise<GraphData>;
  getSources(organizationId?: string): Promise<Source[]>;
  getSource(sourceId: string, organizationId: string, signal: AbortSignal): Promise<Source>;
  getSourceDownloadUrl(sourceId: string, organizationId: string): string;
  updateDocument(workspace: string, id: string, update: DocumentUpdate): Promise<Source>;
  archiveDocument(workspace: string, id: string): Promise<Source>;
  writeFinding(workspace: string, input: FindingWrite, id?: string): Promise<MemoryInsight>;
  setFindingArchived(workspace: string, id: string, archived: boolean): Promise<MemoryInsight>;
  uploadSource(input: UploadSourceInput): Promise<Source>;
  compareRecords(request: ComparisonRequest, signal: AbortSignal): Promise<ComparisonResult>;
  getTimeline(filters?: TimelineFilters, signal?: AbortSignal): Promise<OrganizationalEvent[]>;
  getInsights(organizationId?: string): Promise<MemoryInsight[]>;
  updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight>;
}
