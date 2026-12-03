import {
  AskMemoryRequest,
  AskMemoryResponse,
  EntityDetailData,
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

export interface MemoryApiCapabilities {
  askMemory: boolean;
  uploadSource: boolean;
}

/**
 * Authoritative frontend API contract backed exclusively by the FastAPI PostgreSQL backend.
 */
export interface MemoryApi {
  readonly capabilities: MemoryApiCapabilities;
  getOrganization(organizationId?: string): Promise<Organization>;
  getOverview(organizationId?: string): Promise<OverviewData>;
  getWorkspace(organizationId: string, signal: AbortSignal): Promise<WorkspaceData>;
  getGraph(organizationId?: string, signal?: AbortSignal): Promise<GraphData>;
  getEntity(entityId: string, organizationId?: string): Promise<EntityDetailData>;
  getEntityNeighborhood(entityId: string, organizationId?: string): Promise<GraphData>;
  getSources(organizationId?: string): Promise<Source[]>;
  getSource(sourceId: string, organizationId: string, signal: AbortSignal): Promise<Source>;
  getSourceDownloadUrl(sourceId: string, organizationId: string): string;
  uploadSource(input: UploadSourceInput): Promise<Source>;
  askMemory(request: AskMemoryRequest): Promise<AskMemoryResponse>;
  getTimeline(filters?: TimelineFilters, signal?: AbortSignal): Promise<OrganizationalEvent[]>;
  getInsights(organizationId?: string): Promise<MemoryInsight[]>;
  updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight>;
}
