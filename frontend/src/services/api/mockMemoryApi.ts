import {
  INITIAL_CHAT_CONVERSATIONS,
  INITIAL_NOTIFICATIONS,
  NEXORA_ENTITIES,
  NEXORA_INSIGHTS,
  NEXORA_RELATIONSHIPS,
  NEXORA_SOURCES,
  NEXORA_TIMELINE_EVENTS,
  ORGANIZATIONS,
} from '../../data/nexoraData';
import {
  AppNotification,
  AskMemoryRequest,
  AskMemoryResponse,
  ChatConversation,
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
import {
  filterTimelineEvents,
  getEntityContext,
  getLocalNeighborhood,
} from '../memoryService';
import {
  buildMockUploadedSource,
  generateAskMemoryResponse,
} from '../mockMemoryService';
import { MemoryApi, MemoryApiCapabilities } from './MemoryApi';

const MAX_UPLOAD_SIZE_MB = 25;
const MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['pdf', 'docx', 'txt', 'csv']);

function cloneData<T>(value: T): T {
  return structuredClone(value);
}

export interface MockMemoryApiOptions {
  /** Enable timed pending -> processing -> completed transitions for uploaded demo files */
  simulateAsyncIngestion?: boolean;
}

/**
 * Deterministic demonstration implementation of MemoryApi backed by nexoraData.ts.
 */
export class MockMemoryApi implements MemoryApi {
  public readonly capabilities: MemoryApiCapabilities = {
    askMemory: true,
    uploadSource: true,
    reprocessSource: true,
    resetDemoState: true,
  };

  private organizations: Organization[] = [];
  private sources: Source[] = [];
  private insights: MemoryInsight[] = [];
  private conversations: ChatConversation[] = [];
  private notifications: AppNotification[] = [];
  private timers: Set<ReturnType<typeof setTimeout>> = new Set();
  private readonly simulateAsyncIngestion: boolean;

  constructor(options: MockMemoryApiOptions = {}) {
    this.simulateAsyncIngestion = options.simulateAsyncIngestion ?? true;
    this.initializeState();
  }

  private initializeState(): void {
    this.clearTimers();
    this.organizations = cloneData(ORGANIZATIONS);
    this.sources = cloneData(NEXORA_SOURCES);
    this.insights = cloneData(NEXORA_INSIGHTS);
    this.conversations = cloneData(INITIAL_CHAT_CONVERSATIONS);
    this.notifications = cloneData(INITIAL_NOTIFICATIONS);
  }

  private clearTimers(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private schedule(fn: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, delayMs);
    this.timers.add(timer);
  }

  private resolveOrganization(organizationId?: string): Organization {
    if (!organizationId) {
      return this.organizations[0];
    }
    return (
      this.organizations.find((org) => org.id === organizationId) ??
      this.organizations[0]
    );
  }

  public dispose(): void {
    this.clearTimers();
  }

  public async getOrganization(organizationId?: string): Promise<Organization> {
    return cloneData(this.resolveOrganization(organizationId));
  }

  public async getOverview(organizationId?: string): Promise<OverviewData> {
    const organization = this.resolveOrganization(organizationId);
    if (organization.isEmpty) {
      return {
        organization: cloneData(organization),
        organizations: cloneData(this.organizations),
        entities: [],
        relationships: [],
        sources: [],
        events: [],
        insights: [],
        conversations: [],
        notifications: [],
      };
    }

    return {
      organization: cloneData(organization),
      organizations: cloneData(this.organizations),
      entities: cloneData(NEXORA_ENTITIES),
      relationships: cloneData(NEXORA_RELATIONSHIPS),
      sources: cloneData(this.sources),
      events: cloneData(NEXORA_TIMELINE_EVENTS),
      insights: cloneData(this.insights),
      conversations: cloneData(this.conversations),
      notifications: cloneData(this.notifications),
    };
  }

  public async getGraph(organizationId?: string): Promise<GraphData> {
    const org = this.resolveOrganization(organizationId);
    if (org.isEmpty) {
      return { entities: [], relationships: [] };
    }
    return {
      entities: cloneData(NEXORA_ENTITIES),
      relationships: cloneData(NEXORA_RELATIONSHIPS),
    };
  }

  public async getEntity(
    entityId: string,
    organizationId?: string
  ): Promise<EntityDetailData> {
    const org = this.resolveOrganization(organizationId);
    if (org.isEmpty) {
      throw new Error(`Entity "${entityId}" not found in empty workspace "${org.name}".`);
    }
    const context = getEntityContext(entityId, NEXORA_ENTITIES, NEXORA_RELATIONSHIPS);
    if (!context) {
      throw new Error(`Entity "${entityId}" was not found.`);
    }
    return cloneData(context);
  }

  public async getEntityNeighborhood(
    entityId: string,
    organizationId?: string
  ): Promise<GraphData> {
    const org = this.resolveOrganization(organizationId);
    if (org.isEmpty) {
      return { entities: [], relationships: [] };
    }
    const exists = NEXORA_ENTITIES.some((e) => e.id === entityId);
    if (!exists) {
      throw new Error(`Entity "${entityId}" was not found.`);
    }
    return cloneData(
      getLocalNeighborhood(NEXORA_ENTITIES, NEXORA_RELATIONSHIPS, entityId)
    );
  }

  public async getSources(organizationId?: string): Promise<Source[]> {
    const org = this.resolveOrganization(organizationId);
    if (org.isEmpty) return [];
    return cloneData(this.sources);
  }

  public async uploadSource(input: UploadSourceInput): Promise<Source> {
    const ext = input.filename.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new Error(
        `Unsupported file format ".${ext || 'unknown'}". Supported formats: PDF, DOCX, TXT, and CSV.`
      );
    }

    if (input.fileSizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw new Error(
        `File "${input.filename}" exceeds the ${MAX_UPLOAD_SIZE_MB} MB upload limit.`
      );
    }

    const sizeKb = Math.max(12, input.fileSizeBytes / 1024);
    const created = buildMockUploadedSource(input.filename, sizeKb, input.department);
    this.sources = [created, ...this.sources];

    if (this.simulateAsyncIngestion) {
      this.schedule(() => {
        this.sources = this.sources.map((s) =>
          s.id === created.id
            ? {
                ...s,
                status: 'processing',
                extractionSummary:
                  'Simulated demonstration ingestion: previewing sample entities & graph edges',
              }
            : s
        );
      }, 650);

      this.schedule(() => {
        this.sources = this.sources.map((s) =>
          s.id === created.id
            ? {
                ...s,
                status: 'completed',
                extractionSummary: `Simulated preview: ${s.extractedEntities.length} sample entities · ${s.proposedRelationships.length} proposed relationships`,
                errorMessage: undefined,
              }
            : s
        );
      }, 1750);
    }

    return cloneData(created);
  }

  public async reprocessSource(sourceId: string): Promise<Source> {
    const existing = this.sources.find((s) => s.id === sourceId);
    if (!existing) {
      throw new Error(`Source "${sourceId}" was not found.`);
    }

    this.sources = this.sources.map((s) =>
      s.id === sourceId
        ? {
            ...s,
            status: 'processing',
            extractionSummary: 'Running simulated demonstration ingestion…',
          }
        : s
    );

    if (this.simulateAsyncIngestion) {
      this.schedule(() => {
        this.sources = this.sources.map((s) =>
          s.id === sourceId
            ? {
                ...s,
                status: 'completed',
                extractionSummary:
                  s.extractedEntities.length > 0
                    ? `Simulated preview: ${s.extractedEntities.length} entities linked`
                    : 'Simulated preview completed — ready for future backend extraction',
                errorMessage: undefined,
              }
            : s
        );
      }, 1100);
    }

    const updated = this.sources.find((s) => s.id === sourceId)!;
    return cloneData(updated);
  }

  public async askMemory(request: AskMemoryRequest): Promise<AskMemoryResponse> {
    const org = this.resolveOrganization(request.organizationId);
    if (org.isEmpty) {
      throw new Error(`Workspace "${org.name}" has no indexed memory to query.`);
    }

    const trimmed = request.question.trim();
    if (!trimmed) {
      throw new Error('Question must not be empty.');
    }

    const message = generateAskMemoryResponse(trimmed);
    return {
      message: cloneData(message),
      conversationId: request.conversationId,
    };
  }

  public async getTimeline(
    filters?: TimelineFilters
  ): Promise<OrganizationalEvent[]> {
    const org = this.resolveOrganization(filters?.organizationId);
    if (org.isEmpty) return [];

    const filtered = filterTimelineEvents(
      NEXORA_TIMELINE_EVENTS,
      filters?.category ?? 'all',
      filters?.department ?? 'all',
      filters?.searchQuery ?? ''
    );
    return cloneData(filtered);
  }

  public async getInsights(organizationId?: string): Promise<MemoryInsight[]> {
    const org = this.resolveOrganization(organizationId);
    if (org.isEmpty) return [];
    return cloneData(this.insights);
  }

  public async updateInsightStatus(
    insightId: string,
    payload: UpdateInsightStatusRequest
  ): Promise<MemoryInsight> {
    const index = this.insights.findIndex((i) => i.id === insightId);
    if (index === -1) {
      throw new Error(`Insight "${insightId}" was not found.`);
    }

    const current = this.insights[index];
    const updated: MemoryInsight =
      payload.status === 'reviewed'
        ? {
            ...current,
            status: 'reviewed',
            reviewedBy: payload.reviewedBy ?? 'Alex Morgan',
            reviewedAt: 'Just now',
          }
        : {
            ...current,
            status: payload.status,
            reviewedBy: undefined,
            reviewedAt: undefined,
          };

    this.insights = this.insights.map((ins) =>
      ins.id === insightId ? updated : ins
    );
    return cloneData(updated);
  }

  public async resetDemoState(): Promise<void> {
    this.initializeState();
  }
}
