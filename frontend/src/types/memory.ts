export type NavPage =
  | 'overview'
  | 'graph'
  | 'ask'
  | 'timeline'
  | 'insights'
  | 'sources'
  | 'settings';

export type Department =
  | 'Sales'
  | 'Procurement'
  | 'Inventory'
  | 'Finance'
  | 'Logistics'
  | 'Management';

export type EntityType =
  | 'person'
  | 'department'
  | 'supplier'
  | 'order'
  | 'decision'
  | 'document'
  | 'record'
  | 'event'
  | 'assumption'
  | 'process'
  | 'risk';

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
  | 'SUPPLIED_BY'
  | 'APPROVED_BY'
  | 'EXECUTES';

export interface EvidenceReference {
  id: string;
  sourceId: string;
  documentCode: string;
  documentTitle: string;
  pageNumber?: number;
  section?: string;
  excerpt: string;
  capturedAt: string;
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

export type SourceFileType = 'PDF' | 'DOCX' | 'TXT' | 'CSV';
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

export interface Source {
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
  pageCount?: number;
  errorMessage?: string;
  extractedEntities: ExtractedEntityPreview[];
  proposedRelationships: ProposedRelationshipPreview[];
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
  evidenceRole: 'supports' | 'challenges' | 'contextual';
  pageNumber?: number | null;
  excerpt?: string | null;
}

export interface MemoryInsight {
  id: string;
  code: string;
  title: string;
  category: 'Assumption Drift' | 'Dependency Concentration' | 'Policy Alignment';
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

export interface EvidenceCitation {
  id: string;
  sourceId: string;
  documentCode: string;
  documentTitle: string;
  fileType: SourceFileType;
  pageNumber?: number;
  excerpt: string;
  department: Department;
}

export interface StructuredAnswerStep {
  label: string;
  detail: string;
  entityIds: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  content: string;
  summary?: string;
  causalChain?: StructuredAnswerStep[];
  entityIds?: string[];
  citations?: EvidenceCitation[];
  focusSubgraphIds?: string[];
  caveat?: string;
}

export interface ChatConversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface Organization {
  id: string;
  name: string;
  subtitle: string;
  isDemo: boolean;
  isEmpty?: boolean;
  region: string;
}

export interface GraphFilterState {
  searchQuery: string;
  entityTypes: EntityType[];
  departments: Department[];
  relationshipTypes: RelationshipType[];
  mode: 'global' | 'local';
  localFocusEntityId: string | null;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  targetPage: NavPage;
  targetEntityId?: string;
  semantic: SemanticGroup;
}

export type DataMode = 'mock' | 'api';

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

export interface OverviewData {
  organization: Organization;
  organizations: Organization[];
  entities: Entity[];
  relationships: Relationship[];
  sources: Source[];
  events: OrganizationalEvent[];
  insights: MemoryInsight[];
  conversations: ChatConversation[];
  notifications: AppNotification[];
  stats?: OverviewStats;
  recentDecisions?: Entity[];
  recentEvents?: OrganizationalEvent[];
}

export interface UploadSourceInput {
  file?: File;
  filename: string;
  fileSizeBytes: number;
  department: Department;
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
  isDemo: boolean;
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
