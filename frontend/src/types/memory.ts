export type Department = string;

export type EvidenceClassification =
  | 'documented_fact'
  | 'investigation_finding'
  | 'formal_recommendation'
  | 'documented_implementation'
  | 'analyst_synthesis'
  | 'unknown';

export interface PassageLocator {
  kind: 'page' | 'line' | 'record';
  start: number;
  end: number;
}

export interface EvidenceReference {
  locator?: PassageLocator | null;
  id: string;
  sourceId: string;
  sourceChunkId?: number | null;
  organizationId?: string | null;
  revisionId?: number | null;
  documentCode: string;
  documentTitle: string;
  pageNumber?: number | null;
  pdfPage?: number | null;
  verbatim?: boolean;
  section?: string | null;
  heading?: string | null;
  excerpt: string;
  evidenceClassification?: EvidenceClassification;
  capturedAt: string;
  publicationDate?: string | null;
}

export type SourceFileType = 'HTML' | 'PDF' | 'DOCX' | 'TXT' | 'CSV' | 'TSV';
export type SourceStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface SourceChunk {
  locator?: PassageLocator | null;
  id: number;
  chunkIndex: number;
  pageNumber?: number | null;
  pdfPage?: number | null;
  verbatim?: boolean;
  chapterSection?: string | null;
  heading?: string | null;
  content: string;
}

export interface Source {
  archivedAt?: string | null;
  id: string;
  code: string;
  filename: string;
  title: string;
  fileType: SourceFileType;
  fileSizeKb: number;
  department: Department;
  uploadedBy: string;
  uploadedAt: string;
  status: SourceStatus;
  extractionSummary: string;
  sourceUrl?: string | null;
  publisher?: string | null;
  publicationDate?: string | null;
  citationText?: string | null;
  checksumSha256?: string | null;
  retrievedAt?: string | null;
  pageCount?: number | null;
  pagesWithoutText?: number | null;
  errorMessage?: string | null;
  hasOriginal?: boolean;
  chunks?: SourceChunk[];
  rawExcerpt: string;
}

export type InsightSeverity = 'high' | 'medium' | 'low';
export type InsightStatus = 'open' | 'reviewed' | 'monitoring';

export interface InsightEvidenceItem {
  id?: number;
  sourceId: string;
  sourceChunkId?: number | null;
  locator?: PassageLocator | null;
  evidenceRole: 'supports' | 'challenges' | 'contextual';
  evidenceClassification?: EvidenceClassification;
  pageNumber?: number | null;
  pdfPage?: number | null;
  verbatim?: boolean;
  chapterSection?: string | null;
  heading?: string | null;
  excerpt?: string | null;
}

export interface PassageDetail {
  source: Source;
  passage: EvidenceReference;
  previous: EvidenceReference | null;
  following: EvidenceReference | null;
  superseded: boolean;
}

export interface DocumentAnalysisCitation {
  sourceChunkId: number;
  quote: string;
  locator?: PassageLocator | null;
  pageNumber?: number | null;
}

export interface DocumentFindingDraft {
  id: string;
  title: string;
  statement: string;
  evidenceClassification: EvidenceClassification;
  citations: DocumentAnalysisCitation[];
  status: 'pending' | 'approved' | 'rejected';
  insightId?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface DocumentAnalysis {
  id: string;
  sourceId: string;
  status: 'running' | 'completed' | 'partial' | 'failed';
  provider: string;
  model: string;
  promptVersion: string;
  summary?: string | null;
  findings: DocumentFindingDraft[];
  errorMessage?: string | null;
  startedAt: string;
  completedAt?: string | null;
}

export interface MemoryInsight {
  archivedAt?: string | null;
  id: string;
  code: string;
  title: string;
  category: string;
  evidenceClassification?: EvidenceClassification;
  severity: InsightSeverity;
  status: InsightStatus;
  detectedAt: string;
  department: Department;
  summary: string;
  reasoning: string;
  originalAssumption: {
    label: string;
    value: string;
    sourceCode: string;
    sourceTitle: string;
    date: string;
    pageRef?: string;
  };
  newEvidence: {
    label: string;
    value: string;
    sourceCode: string;
    sourceTitle: string;
    date: string;
    pageRef?: string;
  };
  relatedDecisionId: string;
  affectedEntityIds: string[];
  supportingSourceIds: string[];
  confidence?: number | null;
  reviewedBy?: string;
  reviewedAt?: string;
  evidence?: InsightEvidenceItem[];
}

export interface Organization {
  id: string;
  name: string;
  subtitle: string;
  disclaimer?: string | null;
  isEmpty?: boolean;
  region: string;
}

export interface WorkspaceData {
  organization: Organization;
  organizations: Organization[];
  sources: Source[];
  insights: MemoryInsight[];
}

export interface UploadSourceInput {
  file: File;
  delimiter?: ',' | ';';
  signal?: AbortSignal;
  onProgress?: (ratio: number) => void;
  department?: Department;
  organizationId?: string;
}

export interface NoteSourceInput {
  title: string;
  text: string;
  organizationId?: string;
  signal?: AbortSignal;
}

export type IntakeSource = Source & { intakeOutcome: 'created' | 'duplicate' };

export interface IntakePolicy {
  fileBytes: Record<string, number>;
  pdfPages: number;
  noteBytes: number;
  queueFiles: number;
}

export interface SourceLibrary {
  sources: Source[];
  nextCursor: string | null;
  policy: IntakePolicy;
}

export interface UpdateInsightStatusRequest {
  status: InsightStatus;
  reviewedBy?: string;
  organizationId?: string;
}

export type MembershipRole = 'owner' | 'admin' | 'member' | 'viewer';

export interface OrganizationMembership {
  organizationId: string;
  organizationName: string;
  organizationSubtitle: string;
  disclaimer?: string | null;
  isEmpty?: boolean | null;
  region: string;
  role: MembershipRole;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  memberships: OrganizationMembership[];
}

export interface AuthSessionPayload {
  user: AuthUser;
  csrfToken: string;
}

export interface SessionRecord {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  userAgent?: string | null;
  isCurrent: boolean;
}

export interface SessionListResponse {
  sessions: SessionRecord[];
}

export interface LogoutResponse {
  status: 'ok';
  revokedCount: number;
}

export interface EvidenceSearchRequest {
  organizationId: string;
  question: string;
  sourceIds: string[];
}

export interface EvidenceSearchResult {
  passages: EvidenceReference[];
}

export interface DocumentUpdate {
  title?: string;
  department?: string | null;
  archived?: boolean;
}

export interface FindingWrite {
  title: string;
  summary: string;
  chunkIds?: number[];
}

export type ManagedWorkspaceRole = 'member' | 'viewer';

export interface WorkspaceMember {
  id: string;
  name: string;
  email: string;
  role: MembershipRole;
}
