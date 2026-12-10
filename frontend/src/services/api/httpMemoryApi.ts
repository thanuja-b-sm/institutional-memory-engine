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
import { ApiClient } from './apiClient';
import { MemoryApi } from './MemoryApi';

/**
 * FastAPI HTTP implementation of MemoryApi.
 * Uses relative /api/v1 paths routed through Vite proxy in development.
 */
export class HttpMemoryApi implements MemoryApi {
  private readonly client: ApiClient;

  constructor(client: ApiClient = new ApiClient()) {
    this.client = client;
  }

  private workspacePath(workspace: string, ...parts: string[]): string {
    return ['/workspaces', encodeURIComponent(workspace), ...parts.map(encodeURIComponent)].join('/');
  }

  public listDecisions: DecisionApi['listDecisions'] = (workspace, offset, signal, filters = {}) => {
    const query = { offset: String(offset) };
    for (const [key, value] of Object.entries(filters)) {
      if (value) Object.assign(query, { [key]: String(value) });
    }
    return this.client.requestJson(this.workspacePath(workspace, 'decisions'), { query, signal });
  };

  public setDecisionArchived: DecisionApi['setDecisionArchived'] = (workspace, id, archived) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', id, 'archive'), {
      method: 'PATCH', body: { archived },
    });

  public createDecision: DecisionApi['createDecision'] = (workspace, title, incidentId) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions'), { method: 'POST', body: { title, incidentId } });

  public getDecision: DecisionApi['getDecision'] = (workspace, id, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', id), { signal });

  public listIncidents: DecisionApi['listIncidents'] = (workspace, offset, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents'), { query: { offset: String(offset) }, signal });

  public logIncident: DecisionApi['logIncident'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents'), { method: 'POST', body });

  public getIncident: DecisionApi['getIncident'] = (workspace, id, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents', id), { signal });

  public startDecisionReview: DecisionApi['startDecisionReview'] = (workspace, decisionId, incidentId) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', decisionId, 'reviews'), {
      method: 'POST', body: { incidentId },
    });

  public saveDecisionReview: DecisionApi['saveDecisionReview'] = (workspace, decisionId, reviewId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', decisionId, 'reviews', reviewId), {
      method: 'PUT', body,
    });

  public submitDecisionReview: DecisionApi['submitDecisionReview'] = (workspace, decisionId, reviewId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', decisionId, 'reviews', reviewId, 'outcome'), {
      method: 'POST', body,
    });

  public matchRecords: DecisionApi['matchRecords'] = (workspace, body, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'matches'), { method: 'POST', body, signal });

  public getReviewProvider: DecisionApi['getReviewProvider'] = (workspace, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'review-provider'), { signal });

  public setReviewProvider: DecisionApi['setReviewProvider'] = (workspace, enabled, termsConfirmed) =>
    this.client.requestJson(this.workspacePath(workspace, 'review-provider'), {
      method: 'PUT', body: { enabled, termsConfirmed },
    });

  public previewGemini: DecisionApi['previewGemini'] = (workspace, decisionId, reviewId, passageIds) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', decisionId, 'reviews', reviewId, 'assistance', 'preview'), {
      method: 'POST', body: { passageIds },
    });

  public compareWithGemini: DecisionApi['compareWithGemini'] = (workspace, decisionId, reviewId, requestId) =>
    this.client.requestJson(this.workspacePath(workspace, 'decisions', decisionId, 'reviews', reviewId, 'assistance', 'generate'), {
      method: 'POST', body: { requestId },
    });

  public getAskProvider: AskMemoryApi['getAskProvider'] = (workspace, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'ask', 'provider'), { signal });

  public setAskProvider: AskMemoryApi['setAskProvider'] = (workspace, enabled, termsConfirmed) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'ask', 'provider'), {
      method: 'PUT', body: { enabled, termsConfirmed },
    });

  public askSearch: AskMemoryApi['askSearch'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'ask', 'search'), { method: 'POST', body });

  public askPreview: AskMemoryApi['askPreview'] = (workspace, question, evidence) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'ask', 'preview'), {
      method: 'POST', body: { question, evidence },
    });

  public askGenerate: AskMemoryApi['askGenerate'] = (workspace, question, requestId) =>
    this.client.requestJson(this.workspacePath(workspace, 'memory', 'ask', 'generate'), {
      method: 'POST', body: { question, requestId },
    });

  public getDecisionAuditPacketUrl: DecisionApi['getDecisionAuditPacketUrl'] = (workspace, decisionId, format) =>
    this.client.buildUrl(this.workspacePath(workspace, 'decisions', decisionId, 'audit-packet'), { format });

  public downloadDecisionAuditPacket: DecisionApi['downloadDecisionAuditPacket'] = (workspace, decisionId, format) =>
    this.client.requestBlob(this.workspacePath(workspace, 'decisions', decisionId, 'audit-packet'), {
      query: { format },
      accept: format === 'json' ? 'application/json' : 'text/markdown',
      fallbackFilename: `decision-${decisionId.slice(0, 8)}-audit-packet.${format === 'markdown' ? 'md' : 'json'}`,
    });

  public renameWorkspace(workspace: string, name: string): Promise<Organization> {
    return this.client.requestJson(`/organization/${encodeURIComponent(workspace)}`, {
      method: 'PATCH', body: { name },
    });
  }

  public listMembers(workspace: string, signal: AbortSignal): Promise<{ members: WorkspaceMember[] }> {
    return this.client.requestJson(`/organization/${encodeURIComponent(workspace)}/members`, { signal });
  }

  public assignMember(workspace: string, email: string, role: ManagedWorkspaceRole): Promise<WorkspaceMember> {
    return this.client.requestJson(`/organization/${encodeURIComponent(workspace)}/members`, {
      method: 'POST', body: { email, role },
    });
  }

  public changeMemberRole(workspace: string, id: string, role: ManagedWorkspaceRole): Promise<WorkspaceMember> {
    return this.client.requestJson(`/organization/${encodeURIComponent(workspace)}/members/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: { role },
    });
  }

  public removeMember(workspace: string, id: string): Promise<void> {
    return this.client.requestJson(`/organization/${encodeURIComponent(workspace)}/members/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public createWorkspace(name: string): Promise<Organization> {
    return this.client.requestJson<Organization>('/organization', { method: 'POST', body: { name } });
  }

  public async getOrganization(organizationId?: string): Promise<Organization> {
    return this.client.requestJson<Organization>('/organization', {
      query: { organizationId },
    });
  }

  public getWorkspace(organizationId: string, signal: AbortSignal): Promise<WorkspaceData> {
    return this.client.requestJson<WorkspaceData>('/workspace', {
      query: { organizationId },
      signal,
    });
  }

  public async getSources(organizationId?: string): Promise<Source[]> {
    return this.client.requestJson<Source[]>('/sources', {
      query: { organizationId },
    });
  }

  public getSource(sourceId: string, organizationId: string, signal: AbortSignal): Promise<Source> {
    return this.client.requestJson<Source>(`/sources/${encodeURIComponent(sourceId)}`, {
      query: { organizationId, includePassages: 'false' },
      signal,
    });
  }

  public getSourceDownloadUrl(sourceId: string, organizationId: string): string {
    return this.client.buildUrl(`/sources/${encodeURIComponent(sourceId)}/original`, { organizationId });
  }

  public getPassage(sourceId: string, passageId: string, organizationId: string, signal: AbortSignal): Promise<PassageDetail> {
    return this.client.requestJson(`/sources/${encodeURIComponent(sourceId)}/passages/${encodeURIComponent(passageId)}`, {
      query: { organizationId },
      signal,
    });
  }

  public getDocumentAnalysis(sourceId: string, organizationId: string, signal: AbortSignal): Promise<DocumentAnalysis | null> {
    return this.client.requestJson(`/sources/${encodeURIComponent(sourceId)}/analysis`, {
      query: { organizationId }, signal,
    });
  }

  public retryDocumentAnalysis(sourceId: string, organizationId: string): Promise<DocumentAnalysis> {
    return this.client.requestJson(`/sources/${encodeURIComponent(sourceId)}/analysis`, {
      method: 'POST', query: { organizationId },
    });
  }

  public updateDocumentFindingDraft(sourceId: string, organizationId: string, analysisId: string, findingId: string,
    update: { title?: string; statement?: string; rejected?: boolean }): Promise<DocumentAnalysis> {
    return this.client.requestJson(
      `/sources/${encodeURIComponent(sourceId)}/analysis/${encodeURIComponent(analysisId)}/findings/${encodeURIComponent(findingId)}`,
      { method: 'PATCH', query: { organizationId }, body: update },
    );
  }

  public approveDocumentFinding(sourceId: string, organizationId: string, analysisId: string, findingId: string,
    update: { title?: string; statement?: string }): Promise<DocumentAnalysis> {
    return this.client.requestJson(
      `/sources/${encodeURIComponent(sourceId)}/analysis/${encodeURIComponent(analysisId)}/findings/${encodeURIComponent(findingId)}/approve`,
      { method: 'POST', query: { organizationId }, body: update },
    );
  }

  public updateDocument(workspace: string, id: string, update: DocumentUpdate): Promise<Source> {
    return this.client.requestJson<Source>(`/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: update, query: { organizationId: workspace },
    });
  }

  public archiveDocument(workspace: string, id: string): Promise<Source> {
    return this.client.requestJson<Source>(`/sources/${encodeURIComponent(id)}`, {
      method: 'DELETE', query: { organizationId: workspace },
    });
  }

  public writeFinding(workspace: string, input: FindingWrite, id?: string): Promise<MemoryInsight> {
    return this.client.requestJson<MemoryInsight>(id ? `/insights/${encodeURIComponent(id)}` : '/insights', {
      method: id ? 'PUT' : 'POST', body: input, query: { organizationId: workspace },
    });
  }

  public setFindingArchived(workspace: string, id: string, archived: boolean): Promise<MemoryInsight> {
    const path = `/insights/${encodeURIComponent(id)}`;
    return this.client.requestJson<MemoryInsight>(archived ? path : `${path}/restore`, {
      method: archived ? 'DELETE' : 'POST', query: { organizationId: workspace },
    });
  }

  public getSourceLibrary(workspace: string, options: {
    query?: string; archived?: boolean; cursor?: string; signal: AbortSignal;
  }): Promise<SourceLibrary> {
    return this.client.requestJson('/sources/library', {
      query: {
        organizationId: workspace, q: options.query, cursor: options.cursor,
        archived: options.archived ? 'true' : undefined,
      },
      signal: options.signal,
    });
  }

  public uploadSource(input: UploadSourceInput): Promise<IntakeSource> {
    const body = new FormData();
    body.append('file', input.file);
    if (input.department) body.append('department', input.department);
    if (input.delimiter) body.append('delimiter', input.delimiter);
    return this.client.requestJson('/sources/upload', {
      method: 'POST', body, query: { organizationId: input.organizationId },
      signal: input.signal, onUploadProgress: input.onProgress,
    });
  }

  public createNote({ organizationId, signal, ...body }: NoteSourceInput): Promise<IntakeSource> {
    return this.client.requestJson('/sources/note', { method: 'POST', body, query: { organizationId }, signal });
  }

  public searchEvidence(request: EvidenceSearchRequest, signal: AbortSignal): Promise<EvidenceSearchResult> {
    return this.client.requestJson<EvidenceSearchResult>('/memory/search', {
      method: 'POST', body: request, signal,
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

  public getKnowledgeGraph: KnowledgeMapApi['getKnowledgeGraph'] = (workspace, filters, signal) => {
    const params = new URLSearchParams();
    if (filters.focalKind) params.set('focalKind', filters.focalKind);
    if (filters.focalId) params.set('focalId', filters.focalId);
    if (filters.q?.trim()) params.set('q', filters.q.trim());
    if (filters.includePassages) params.set('includePassages', 'true');
    if (filters.limit) params.set('limit', String(filters.limit));
    for (const item of filters.entityTypes ?? []) params.append('entityTypes', item);
    for (const item of filters.relationshipTypes ?? []) params.append('relationshipTypes', item);
    for (const item of filters.reviewStatuses ?? []) params.append('reviewStatuses', item);
    const qs = params.toString();
    const base = this.workspacePath(workspace, 'knowledge-map', 'graph');
    return this.client.requestJson(qs ? `${base}?${qs}` : base, { signal });
  };

  public extractWorkspaceKnowledge: KnowledgeMapApi['extractWorkspaceKnowledge'] = (workspace) =>
    this.client.requestJson(this.workspacePath(workspace, 'knowledge-map', 'extract'), {
      method: 'POST',
    });

  public getIncidentKnowledge: KnowledgeMapApi['getIncidentKnowledge'] = (workspace, incidentId, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents', incidentId, 'knowledge'), { signal });

  public analyzeIncidentHistory: KnowledgeMapApi['analyzeIncidentHistory'] = (workspace, incidentId, force = false) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents', incidentId, 'analyze'), {
      method: 'POST', body: { force },
    });

  public reassessIncident: KnowledgeMapApi['reassessIncident'] = (workspace, incidentId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'incidents', incidentId, 'reassessments'), {
      method: 'POST', body,
    });

  public createKnowledgeEdge: KnowledgeMapApi['createKnowledgeEdge'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'knowledge-map', 'edges'), {
      method: 'POST', body,
    });

  public reviewKnowledgeEdge: KnowledgeMapApi['reviewKnowledgeEdge'] = (workspace, edgeId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'knowledge-map', 'edges', edgeId, 'review'), {
      method: 'POST', body,
    });

  public createCauseHypothesis: KnowledgeMapApi['createCauseHypothesis'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'knowledge-map', 'causes'), {
      method: 'POST', body,
    });

  public reviewCauseHypothesis: KnowledgeMapApi['reviewCauseHypothesis'] = (workspace, causeId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'knowledge-map', 'causes', causeId, 'review'), {
      method: 'POST', body,
    });

  public getTimelineFeed: TimelineApi['getTimelineFeed'] = (workspace, filters, signal) => {
    const params = new URLSearchParams();
    if (filters.side && filters.side !== 'all') params.set('side', filters.side);
    if (filters.entryKind) params.set('entryKind', filters.entryKind);
    if (filters.summaryFilter && filters.summaryFilter !== 'all') params.set('summaryFilter', filters.summaryFilter);
    if (filters.initiativeId) params.set('initiativeId', filters.initiativeId);
    if (filters.status) params.set('status', filters.status);
    if (filters.priority) params.set('priority', filters.priority);
    if (filters.activityType) params.set('activityType', filters.activityType);
    if (filters.team) params.set('team', filters.team);
    if (filters.ownerUserId) params.set('ownerUserId', filters.ownerUserId);
    if (filters.incidentId) params.set('incidentId', filters.incidentId);
    if (filters.decisionId) params.set('decisionId', filters.decisionId);
    if (filters.q?.trim()) params.set('q', filters.q.trim());
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    const base = this.workspacePath(workspace, 'timeline');
    return this.client.requestJson(qs ? `${base}?${qs}` : base, { signal });
  };

  public createInitiative: TimelineApi['createInitiative'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'initiatives'), { method: 'POST', body });

  public getInitiative: TimelineApi['getInitiative'] = (workspace, initiativeId, signal) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'initiatives', initiativeId), { signal });

  public updateInitiative: TimelineApi['updateInitiative'] = (workspace, initiativeId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'initiatives', initiativeId), {
      method: 'PATCH', body,
    });

  public createTimelineItem: TimelineApi['createTimelineItem'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'items'), { method: 'POST', body });

  public updateTimelineItem: TimelineApi['updateTimelineItem'] = (workspace, itemId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'items', itemId), { method: 'PATCH', body });

  public reviewTimelineSuggestion: TimelineApi['reviewTimelineSuggestion'] = (workspace, itemId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'items', itemId, 'review'), {
      method: 'POST', body,
    });

  public replaceTimelineAssignment: TimelineApi['replaceTimelineAssignment'] = (workspace, itemId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'items', itemId, 'assignments'), {
      method: 'POST', body,
    });

  public addTimelineDependency: TimelineApi['addTimelineDependency'] = (workspace, itemId, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'items', itemId, 'dependencies'), {
      method: 'POST', body,
    });

  public removeTimelineDependency: TimelineApi['removeTimelineDependency'] = (workspace, dependencyId) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'dependencies', dependencyId), {
      method: 'DELETE',
    });

  public extractTimelineSuggestions: TimelineApi['extractTimelineSuggestions'] = (workspace, body) =>
    this.client.requestJson(this.workspacePath(workspace, 'timeline', 'extract'), { method: 'POST', body });
}
