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
} from '../../types/memory';

export interface MemoryApiCapabilities {
  askMemory: boolean;
  uploadSource: boolean;
  reprocessSource: boolean;
}

/**
 * Authoritative frontend API contract backed exclusively by the FastAPI PostgreSQL backend.
 */
export interface MemoryApi {
  readonly capabilities: MemoryApiCapabilities;
  getOrganization(organizationId?: string): Promise<Organization>;
  getOverview(organizationId?: string): Promise<OverviewData>;
  getGraph(organizationId?: string): Promise<GraphData>;
  getEntity(entityId: string, organizationId?: string): Promise<EntityDetailData>;
  getEntityNeighborhood(entityId: string, organizationId?: string): Promise<GraphData>;
  getSources(organizationId?: string): Promise<Source[]>;
  uploadSource(input: UploadSourceInput): Promise<Source>;
  reprocessSource?(sourceId: string): Promise<Source>;
  askMemory(request: AskMemoryRequest): Promise<AskMemoryResponse>;
  getTimeline(filters?: TimelineFilters): Promise<OrganizationalEvent[]>;
  getInsights(organizationId?: string): Promise<MemoryInsight[]>;
  updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight>;
}
