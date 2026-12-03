import {
  AskMemoryRequest,
  AskMemoryResponse,
  ChatMessage,
  Entity,
  EntityDetailData,
  GraphData,
  MemoryInsight,
  Organization,
  OrganizationalEvent,
  OverviewData,
  Relationship,
  Source,
  TimelineFilters,
  UpdateInsightStatusRequest,
  UploadSourceInput,
  WorkspaceData,
} from '../../types/memory';
import { ApiClient } from './apiClient';
import { MemoryApi, MemoryApiCapabilities } from './MemoryApi';

type RawAskResponse = AskMemoryResponse | ChatMessage;

/**
 * FastAPI HTTP implementation of MemoryApi.
 * Uses relative /api/v1 paths routed through Vite proxy in development.
 */
export class HttpMemoryApi implements MemoryApi {
  public readonly capabilities: MemoryApiCapabilities = {
    askMemory: false,
    uploadSource: true,
  };

  private readonly client: ApiClient;

  constructor(client: ApiClient = new ApiClient()) {
    this.client = client;
  }

  public async getOrganization(organizationId?: string): Promise<Organization> {
    return this.client.requestJson<Organization>('/organization', {
      query: { organizationId },
    });
  }

  public async getOverview(organizationId?: string): Promise<OverviewData> {
    return this.client.requestJson<OverviewData>('/overview', {
      query: { organizationId },
    });
  }

  public getWorkspace(organizationId: string, signal: AbortSignal): Promise<WorkspaceData> {
    return this.client.requestJson<WorkspaceData>('/workspace', {
      query: { organizationId },
      signal,
    });
  }

  public getGraph(organizationId?: string, signal?: AbortSignal): Promise<GraphData> {
    return this.client.requestJson<GraphData>('/graph', {
      query: { organizationId },
      signal,
    });
  }

  public getEntity(entityId: string, organizationId?: string): Promise<EntityDetailData> {
    return this.client.requestJson<EntityDetailData>(
      `/graph/${encodeURIComponent(entityId)}`, { query: { organizationId } }
    );
  }

  public getEntityNeighborhood(entityId: string, organizationId?: string): Promise<GraphData> {
    return this.client.requestJson<GraphData>(
      `/graph/${encodeURIComponent(entityId)}/neighborhood`, { query: { organizationId } }
    );
  }

  public async getSources(organizationId?: string): Promise<Source[]> {
    return this.client.requestJson<Source[]>('/sources', {
      query: { organizationId },
    });
  }

  public getSource(sourceId: string, organizationId: string, signal: AbortSignal): Promise<Source> {
    return this.client.requestJson<Source>(`/sources/${encodeURIComponent(sourceId)}`, {
      query: { organizationId },
      signal,
    });
  }

  public getSourceDownloadUrl(sourceId: string, organizationId: string): string {
    return this.client.buildUrl(`/sources/${encodeURIComponent(sourceId)}/original`, { organizationId });
  }

  public async uploadSource(input: UploadSourceInput): Promise<Source> {
    const formData = new FormData();
    formData.append('file', input.file);
    if (input.department) {
      formData.append('department', input.department);
    }
    if (input.organizationId) {
      formData.append('organizationId', input.organizationId);
    }

    return this.client.requestJson<Source>('/sources/upload', { method: 'POST', body: formData });
  }

  public async askMemory(request: AskMemoryRequest): Promise<AskMemoryResponse> {
    const payload = await this.client.requestJson<RawAskResponse>('/memory/ask', {
      method: 'POST',
      body: {
        question: request.question,
        conversationId: request.conversationId,
        organizationId: request.organizationId,
      },
    });

    if ('message' in payload) {
      return payload;
    }

    return {
      message: payload,
      conversationId: request.conversationId,
    };
  }

  public async getTimeline(
    filters?: TimelineFilters,
    signal?: AbortSignal
  ): Promise<OrganizationalEvent[]> {
    return this.client.requestJson<OrganizationalEvent[]>('/timeline', {
      signal,
      query: {
        organizationId: filters?.organizationId,
        category: filters?.category && filters.category !== 'all' ? filters.category : undefined,
        department:
          filters?.department && filters.department !== 'all' ? filters.department : undefined,
        q: filters?.searchQuery,
      },
    });
  }

  public async getInsights(organizationId?: string): Promise<MemoryInsight[]> {
    return this.client.requestJson<MemoryInsight[]>('/insights', {
      query: { organizationId },
    });
  }

  public async updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight> {
    return this.client.requestJson<MemoryInsight>(
      `/insights/${encodeURIComponent(insightId)}`,
      {
        method: 'PATCH',
        query: { organizationId: payload.organizationId },
        body: {
          status: payload.status,
          reviewedBy: payload.reviewedBy,
        },
      }
    );
  }
}
