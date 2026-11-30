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
import { MemoryApi } from './MemoryApi';

const DEFAULT_API_ORGANIZATION: Organization = {
  id: 'org-api-primary',
  name: 'Institutional Memory Workspace',
  subtitle: 'Connected FastAPI Backend',
  isDemo: false,
  region: 'FastAPI /api/v1',
};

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
  private readonly client: ApiClient;

  constructor(client: ApiClient = new ApiClient()) {
    this.client = client;
  }

  public async getOrganization(organizationId?: string): Promise<Organization> {
    return {
      ...DEFAULT_API_ORGANIZATION,
      id: organizationId || DEFAULT_API_ORGANIZATION.id,
    };
  }

  public async getOverview(organizationId?: string): Promise<OverviewData> {
    const [organization, graph, sources, events, insights] = await Promise.all([
      this.getOrganization(organizationId),
      this.getGraph(organizationId),
      this.getSources(organizationId),
      this.getTimeline({ organizationId }),
      this.getInsights(organizationId),
    ]);

    return {
      organization,
      organizations: [organization],
      entities: graph.entities,
      relationships: graph.relationships,
      sources,
      events,
      insights,
      conversations: [],
      notifications: [],
    };
  }

  public async getGraph(organizationId?: string): Promise<GraphData> {
    return this.client.requestJson<GraphData>('/graph', {
      query: { organization_id: organizationId },
    });
  }

  public async getEntity(
    entityId: string,
    organizationId?: string
  ): Promise<EntityDetailData> {
    const payload = await this.client.requestJson<RawGraphEntityDetail>(
      `/graph/${encodeURIComponent(entityId)}`,
      { query: { organization_id: organizationId } }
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
      `/graph/${encodeURIComponent(entityId)}`,
      { query: { organization_id: organizationId } }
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
      query: { organization_id: organizationId },
    });
  }

  public async uploadSource(input: UploadSourceInput): Promise<Source> {
    if (!input.file) {
      throw new Error('A File object is required when uploading to FastAPI in API mode.');
    }

    const formData = new FormData();
    formData.append('file', input.file, input.filename);
    formData.append('department', input.department);
    if (input.organizationId) {
      formData.append('organization_id', input.organizationId);
    }

    return this.client.uploadFormData<Source>('/sources/upload', formData);
  }

  public async askMemory(request: AskMemoryRequest): Promise<AskMemoryResponse> {
    const payload = await this.client.requestJson<RawAskResponse>('/memory/ask', {
      method: 'POST',
      body: {
        question: request.question,
        conversation_id: request.conversationId,
        organization_id: request.organizationId,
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
        organization_id: filters?.organizationId,
        category: filters?.category && filters.category !== 'all' ? filters.category : undefined,
        department:
          filters?.department && filters.department !== 'all' ? filters.department : undefined,
        q: filters?.searchQuery,
      },
    });
  }

  public async getInsights(organizationId?: string): Promise<MemoryInsight[]> {
    return this.client.requestJson<MemoryInsight[]>('/insights', {
      query: { organization_id: organizationId },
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
        body: {
          status: payload.status,
          reviewed_by: payload.reviewedBy,
        },
      }
    );
  }
}
