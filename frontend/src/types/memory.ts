export type NavPage =
  | 'overview'
  | 'graph'
  | 'ask'
  | 'timeline'
  | 'insights'
  | 'sources'
  | 'settings';

export type Department = string;

export type EntityType =
  | 'organization'
  | 'program'
  | 'commission'
  | 'organizational_unit'
  | 'mission'
  | 'incident'
  | 'technical_component'
  | 'decision'
  | 'finding'
  | 'recommendation'
  | 'implementation'
  | 'document'
  | 'record'
  | 'risk'
  | 'person'
  | 'department'
  | 'event'
  | 'assumption'
  | 'process';

export type SemanticGroup = 'people' | 'evidence' | 'decision' | 'event' | 'risk';

export type RelationshipType =
  | 'BELONGS_TO'
  | 'MANAGES'
  | 'AUTHORED_BY'
  | 'TRIGGERED'
  | 'DEPENDS_ON'
  | 'BASED_ON'
  | 'DOCUMENTED_IN'
  | 'CONTRADICTS'
  | 'IMPACTS'
  | 'SELECTED'
  | 'APPROVED_BY'
  | 'EXECUTES';

export type EvidenceClassification =
  | 'documented_fact'
  | 'investigation_finding'
  | 'formal_recommendation'
  | 'documented_implementation'
  | 'analyst_synthesis'
  | 'unknown';

export interface EvidenceReference {
  id: string;
  sourceId: string;
  sourceChunkId?: number | null;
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

export interface Entity {
  id: string;
  code: string;
  name: string;
  type: EntityType;
  department: Department;
  description: string;
  role?: string;
  status?: string;
  createdAt: string;
  updatedAt: string;
  metadata: Record<string, string>;
  evidenceRefs: EvidenceReference[];
  /** Deterministic preset hint coordinates for stable initial Cytoscape layout */
  layoutHint?: { x: number; y: number };
}

export type ReviewStatus = 'proposed' | 'verified' | 'rejected';
export type EvidenceStatus = 'supported' | 'missing' | 'unavailable';

export interface Relationship {
  id: string;
  sourceId: string;
  targetId: string;
  type: RelationshipType;
  label: string;
  description: string;
  verified: boolean;
  reviewStatus?: ReviewStatus;
  evidenceStatus?: EvidenceStatus;
  confidence: number | null;
  createdAt: string;
  evidenceRef?: EvidenceReference;
}

export type SourceFileType = 'HTML' | 'PDF' | 'DOCX' | 'TXT' | 'CSV';
export type SourceStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface ExtractedEntityPreview {
  code: string;
  name: string;
  type: EntityType;
  department: Department;
  matchedEntityId?: string;
}

export interface ProposedRelationshipPreview {
  sourceCode: string;
  relationType: RelationshipType;
  targetCode: string;
  rationale: string;
}

export interface SourceChunk {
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
  errorMessage?: string | null;
  hasOriginal?: boolean;
  extractedEntities: ExtractedEntityPreview[];
  proposedRelationships: ProposedRelationshipPreview[];
  chunks?: SourceChunk[];
  rawExcerpt: string;
}

export type EventCategory = 'event' | 'decision' | 'document' | 'assumption';

export interface OrganizationalEvent {
  id: string;
  timestamp: string;
  displayDate: string;
  displayTime: string;
  title: string;
  summary: string;
  category: EventCategory;
  department: Department;
  primaryEntityId: string;
  relatedEntityIds: string[];
  actorName?: string;
  evidenceCode?: string;
  assumptionShift?: {
    previous: string;
    observed: string;
  };
}

export type InsightSeverity = 'high' | 'medium' | 'low';
export type InsightStatus = 'open' | 'reviewed' | 'monitoring';

export interface InsightEvidenceItem {
  sourceId: string;
  sourceChunkId?: number | null;
  evidenceRole: 'supports' | 'challenges' | 'contextual';
  evidenceClassification?: EvidenceClassification;
  pageNumber?: number | null;
  pdfPage?: number | null;
  verbatim?: boolean;
  chapterSection?: string | null;
  heading?: string | null;
  excerpt?: string | null;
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

export interface Citation {
  id: string;
  sourceId: string;
  documentCode: string;
  documentTitle: string;
  pageNumber?: number;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  content: string;
  reasoningSummary?: string;
  referencedEntities?: Array<{
    entityId: string;
    code: string;
    name: string;
    type: EntityType;
  }>;
  citations?: Citation[];
  graphHighlightEntityIds?: string[];
  followUpSuggestions?: string[];
}

export interface ChatConversation {
  id: string;
  title: string;
  createdAt: string;
  messages: ChatMessage[];
}

export interface Organization {
  id: string;
  name: string;
  subtitle: string;
  disclaimer?: string | null;
  isEmpty?: boolean;
  region: string;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  targetPage: NavPage;
  targetEntityId?: string;
}

export interface GraphFilterState {
  searchQuery: string;
  entityTypes: EntityType[];
  departments: Department[];
  relationshipTypes: RelationshipType[];
  mode: 'global' | 'local';
  localFocusEntityId: string | null;
}

export interface CytoscapeNodeData {
  id: string;
  label: string;
  code: string;
  type: EntityType;
  department: Department;
  semantic: SemanticGroup;
  color: string;
  bgTint: string;
  borderTint: string;
}

export interface CytoscapeEdgeData {
  id: string;
  source: string;
  target: string;
  label: string;
  relType: RelationshipType;
  verified: boolean;
  isConflict: boolean;
  sourceEntityId?: string;
  targetEntityId?: string;
  semantic: SemanticGroup;
}

export interface GraphData {
  entities: Entity[];
  relationships: Relationship[];
}

export interface EntityDetailData {
  entity: Entity;
  connectedEntities: Array<{
    entity: Entity;
    relationship: Relationship;
    direction: 'outgoing' | 'incoming';
  }>;
  relatedDecisions: Entity[];
  supportingDocuments: Entity[];
}

export interface OverviewStats {
  totalEntities: number;
  totalRelationships: number;
  evidenceSupportedRelationships: number;
  totalSources: number;
  totalEvents: number;
  openInsights: number;
}

export interface WorkspaceData {
  organization: Organization;
  organizations: Organization[];
  sources: Source[];
  insights: MemoryInsight[];
}

export interface OverviewData extends WorkspaceData {
  entities: Entity[];
  relationships: Relationship[];
  events: OrganizationalEvent[];
  conversations: ChatConversation[];
  notifications: AppNotification[];
  stats?: OverviewStats;
  recentDecisions?: Entity[];
  recentEvents?: OrganizationalEvent[];
}

export interface UploadSourceInput {
  file: File;
  department?: Department;
  organizationId?: string;
}

export interface AskMemoryRequest {
  question: string;
  conversationId?: string;
  organizationId?: string;
}

export interface AskMemoryResponse {
  message: ChatMessage;
  conversationId?: string;
}

export interface TimelineFilters {
  category?: EventCategory | 'all';
  department?: Department | 'all';
  searchQuery?: string;
  organizationId?: string;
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

export interface ComparisonRequest {
  organizationId: string;
  question: string;
  sourceIds: string[];
  mode: 'find' | 'compare';
}

export interface ComparisonResult {
  outcome: 'passages' | 'comparison' | 'insufficient_evidence';
  passages: EvidenceReference[];
  stages: {
    stage: 'recommended' | 'implemented' | 'later_finding';
    claim: string | null;
    citations: EvidenceReference[];
  }[];
  canCompare: boolean;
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
