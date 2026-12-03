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
} from '../../types/memory';
import { getEntityContext, getLocalNeighborhood } from '../memoryService';
import { ApiClient } from './apiClient';
import { MemoryApi, MemoryApiCapabilities } from './MemoryApi';

type RawGraphEntityDetail =
  | EntityDetailData
  | {
      entity: Entity;
      entities?: Entity[];
      relationships?: Relationship[];
    }
  | GraphData;

type RawAskResponse = AskMemoryResponse | ChatMessage;

function isEntityDetailData(value: RawGraphEntityDetail): value is EntityDetailData {
  return 'entity' in value && 'connectedEntities' in value;
}

function isGraphData(value: RawGraphEntityDetail): value is GraphData {
  return 'entities' in value && 'relationships' in value && !('entity' in value);
}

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

  public async getGraph(organizationId?: string): Promise<GraphData> {
    return this.client.requestJson<GraphData>('/graph', {
      query: { organizationId },
    });
  }

  public async getEntity(
    entityId: string,
    organizationId?: string
  ): Promise<EntityDetailData> {
    const payload = await this.client.requestJson<RawGraphEntityDetail>(
      `/graph/${encodeURIComponent(entityId)}`,
      { query: { organizationId } }
    );

    if (isEntityDetailData(payload)) {
      return payload;
    }

    if (isGraphData(payload)) {
      const ctx = getEntityContext(entityId, payload.entities, payload.relationships);
      if (ctx) return ctx;
      throw new Error(`Entity "${entityId}" not present in /graph/${entityId} response.`);
    }

    const entities = payload.entities ?? [payload.entity];
    const relationships = payload.relationships ?? [];
    const ctx = getEntityContext(entityId, entities, relationships);
    if (ctx) return ctx;

    return {
      entity: payload.entity,
      connectedEntities: [],
      relatedDecisions: [],
      supportingDocuments: [],
    };
  }

  public async getEntityNeighborhood(
    entityId: string,
    organizationId?: string
  ): Promise<GraphData> {
    const payload = await this.client.requestJson<RawGraphEntityDetail>(
      `/graph/${encodeURIComponent(entityId)}/neighborhood`,
      { query: { organizationId } }
    );

    if (isGraphData(payload)) {
      return payload;
    }

    if (isEntityDetailData(payload)) {
      const neighborEntities = payload.connectedEntities.map((c) => c.entity);
      const uniqueEntities = [
        payload.entity,
        ...neighborEntities.filter((e) => e.id !== payload.entity.id),
      ];
      const relationships = payload.connectedEntities.map((c) => c.relationship);
      return { entities: uniqueEntities, relationships };
    }

    const entities = payload.entities ?? [payload.entity];
    const relationships = payload.relationships ?? [];
    return getLocalNeighborhood(entities, relationships, entityId);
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
    filters?: TimelineFilters
  ): Promise<OrganizationalEvent[]> {
    return this.client.requestJson<OrganizationalEvent[]>('/timeline', {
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
