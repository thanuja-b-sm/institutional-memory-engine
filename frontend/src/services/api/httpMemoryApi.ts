import {
  EvidenceSearchRequest,
  EvidenceSearchResult,
  DocumentUpdate,
  FindingWrite,
  MemoryInsight,
  Organization,
  Source,
  UpdateInsightStatusRequest,
  UploadSourceInput,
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
      query: { organizationId },
      signal,
    });
  }

  public getSourceDownloadUrl(sourceId: string, organizationId: string): string {
    return this.client.buildUrl(`/sources/${encodeURIComponent(sourceId)}/original`, { organizationId });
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
}
