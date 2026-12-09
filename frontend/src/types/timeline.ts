export type TimelineItemKind = 'activity' | 'milestone' | 'review' | 'outcome' | 'deadline' | 'event';

export type TimelineEntryKind =
  | TimelineItemKind
  | 'incident'
  | 'decision'
  | 'finding';

export type TimelineSide = 'history' | 'execution';
export type TimelinePriority = 'low' | 'medium' | 'high' | 'critical';
export type TimelineStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'planned'
  | 'in_progress'
  | 'at_risk'
  | 'blocked'
  | 'on_hold'
  | 'completed'
  | 'cancelled';
export type TimelineReviewState = 'pending_review' | 'approved' | 'rejected';
export type DatePrecision = 'exact' | 'month' | 'quarter' | 'year' | 'approximate' | 'unknown';
export type ResponsibilityRole =
  | 'planned_by'
  | 'approved_by'
  | 'accountable_owner'
  | 'responsible_person'
  | 'responsible_team'
  | 'execution_lead'
  | 'contributor';
export type DependencyType = 'depends_on' | 'blocks' | 'related_to';
export type SummaryFilter =
  | 'all'
  | 'upcoming'
  | 'in_progress'
  | 'overdue'
  | 'at_risk'
  | 'completed'
  | 'pending_review';

export interface TimelineEvidenceRef {
  sourceId?: string | null;
  sourceChunkId?: number | null;
  documentTitle?: string | null;
  quote?: string | null;
  locator?: Record<string, unknown> | null;
}

export interface RelatedRecordLink {
  kind: 'incident' | 'decision' | 'finding';
  id: string;
  title?: string | null;
}

export interface TimelineAssignmentInput {
  role: ResponsibilityRole;
  assigneeUserId?: string | null;
  assigneeName?: string | null;
  teamName?: string | null;
  isExternalUnverified?: boolean;
  changeReason?: string | null;
}

export interface TimelineAssignment {
  id: string;
  role: ResponsibilityRole;
  assigneeUserId?: string | null;
  assigneeName: string;
  teamName?: string | null;
  isExternalUnverified: boolean;
  active: boolean;
  assignedByName: string;
  assignedAt: string;
  endedAt?: string | null;
  changeReason?: string | null;
}

export interface TimelineDependency {
  id: string;
  sourceItemId: string;
  targetItemId: string;
  sourceTitle: string;
  targetTitle: string;
  dependencyType: DependencyType;
  note?: string | null;
  createdByName: string;
  createdAt: string;
}

export interface TimelineHistoryEvent {
  id: number;
  targetKind: 'initiative' | 'timeline_item';
  targetId: string;
  eventType: string;
  fieldName?: string | null;
  previousValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
  actorName: string;
  occurredAt: string;
}

export interface Initiative {
  id: string;
  title: string;
  description: string;
  objectives: string;
  priority: TimelinePriority;
  status: TimelineStatus;
  reviewState: TimelineReviewState;
  origin: 'human' | 'ai';
  plannedStart?: string | null;
  plannedEnd?: string | null;
  revisedEnd?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  datePrecision: DatePrecision;
  periodLabel?: string | null;
  delayReason?: string | null;
  delayDays?: number | null;
  expectedOutcome: string;
  actualOutcome?: string | null;
  ownerUserId?: string | null;
  ownerName?: string | null;
  plannedByName?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  teams: string[];
  relatedRecords: RelatedRecordLink[];
  evidenceRefs: TimelineEvidenceRef[];
  totalItems: number;
  completedItems: number;
  overdueItems: number;
  progressPercent: number;
  assignments: TimelineAssignment[];
  history: TimelineHistoryEvent[];
}

export interface TimelineEntry {
  id: string;
  side: TimelineSide;
  entryKind: TimelineEntryKind;
  title: string;
  description: string;
  initiativeId?: string | null;
  initiativeTitle?: string | null;
  activityType?: string | null;
  priority?: TimelinePriority | null;
  status: string;
  reviewState: TimelineReviewState;
  origin: 'human' | 'ai' | 'system';
  plannedStart?: string | null;
  plannedEnd?: string | null;
  revisedStart?: string | null;
  revisedEnd?: string | null;
  revisionReason?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  displayStart?: string | null;
  displayEnd?: string | null;
  datePrecision: DatePrecision;
  periodLabel?: string | null;
  isOverdue: boolean;
  delayDays?: number | null;
  delayReason?: string | null;
  expectedOutcome?: string | null;
  successCriteria?: string | null;
  actualOutcome?: string | null;
  ownerName?: string | null;
  teamName?: string | null;
  workstream: string;
  relatedIncidentId?: string | null;
  relatedDecisionId?: string | null;
  relatedFindingId?: string | null;
  sourceRecordKind?: 'incident' | 'decision' | 'finding' | null;
  sourceRecordId?: string | null;
  assignments: TimelineAssignment[];
  dependencies: TimelineDependency[];
  evidenceRefs: TimelineEvidenceRef[];
  history: TimelineHistoryEvent[];
}

export interface TimelineOverview {
  upcoming: number;
  inProgress: number;
  overdue: number;
  atRisk: number;
  completed: number;
  pendingReview: number;
  historicalEvents: number;
  totalInitiatives: number;
}

export interface ExecutionPattern {
  patternKey: string;
  title: string;
  detail: string;
  count: number;
}

export interface TimelineMemberOption {
  userId: string;
  fullName: string;
  role: string;
}

export interface TimelineFeedResponse {
  overview: TimelineOverview;
  patterns: ExecutionPattern[];
  entries: TimelineEntry[];
  initiatives: Initiative[];
  dependencies: TimelineDependency[];
  members: TimelineMemberOption[];
  totalEntries: number;
  truncated: boolean;
}

export interface TimelineFeedFilters {
  side?: 'all' | TimelineSide;
  entryKind?: string;
  summaryFilter?: SummaryFilter;
  initiativeId?: string;
  status?: string;
  priority?: string;
  activityType?: string;
  team?: string;
  ownerUserId?: string;
  incidentId?: string;
  decisionId?: string;
  q?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
}

export interface InitiativeCreateInput {
  title: string;
  description?: string;
  objectives?: string;
  priority?: TimelinePriority;
  status?: TimelineStatus;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  datePrecision?: DatePrecision;
  periodLabel?: string | null;
  expectedOutcome?: string;
  ownerUserId?: string | null;
  ownerName?: string | null;
  teams?: string[];
  relatedRecords?: RelatedRecordLink[];
  evidenceRefs?: TimelineEvidenceRef[];
}

export interface InitiativeUpdateInput {
  title?: string;
  description?: string;
  objectives?: string;
  priority?: TimelinePriority;
  status?: TimelineStatus;
  revisedEnd?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  datePrecision?: DatePrecision;
  periodLabel?: string | null;
  delayReason?: string | null;
  expectedOutcome?: string;
  actualOutcome?: string | null;
  ownerUserId?: string | null;
  ownerName?: string | null;
  teams?: string[];
  changeReason?: string | null;
}

export interface TimelineItemCreateInput {
  initiativeId?: string | null;
  itemKind?: TimelineItemKind;
  activityType?: string;
  title: string;
  description?: string;
  priority?: TimelinePriority;
  status?: TimelineStatus;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  datePrecision?: DatePrecision;
  periodLabel?: string | null;
  expectedOutcome?: string;
  successCriteria?: string;
  relatedIncidentId?: string | null;
  relatedDecisionId?: string | null;
  relatedFindingId?: string | null;
  assignments?: TimelineAssignmentInput[];
  evidenceRefs?: TimelineEvidenceRef[];
}

export interface TimelineItemUpdateInput {
  initiativeId?: string | null;
  itemKind?: TimelineItemKind;
  activityType?: string;
  title?: string;
  description?: string;
  priority?: TimelinePriority;
  status?: TimelineStatus;
  plannedStart?: string | null;
  plannedEnd?: string | null;
  revisedStart?: string | null;
  revisedEnd?: string | null;
  revisionReason?: string | null;
  actualStart?: string | null;
  actualEnd?: string | null;
  datePrecision?: DatePrecision;
  periodLabel?: string | null;
  delayReason?: string | null;
  expectedOutcome?: string;
  successCriteria?: string;
  actualOutcome?: string | null;
  relatedIncidentId?: string | null;
  relatedDecisionId?: string | null;
  relatedFindingId?: string | null;
  changeReason?: string | null;
}

export interface TimelineExtractionResult {
  summary: string;
  model: string;
  suggestedInitiatives: number;
  suggestedItems: number;
  historicalMatches: number;
  omittedItems: number;
  createdSuggestions: TimelineEntry[];
}

export interface TimelineApi {
  getTimelineFeed(workspace: string, filters: TimelineFeedFilters, signal: AbortSignal): Promise<TimelineFeedResponse>;
  createInitiative(workspace: string, body: InitiativeCreateInput): Promise<Initiative>;
  getInitiative(workspace: string, initiativeId: string, signal: AbortSignal): Promise<Initiative>;
  updateInitiative(workspace: string, initiativeId: string, body: InitiativeUpdateInput): Promise<Initiative>;
  createTimelineItem(workspace: string, body: TimelineItemCreateInput): Promise<TimelineEntry>;
  updateTimelineItem(workspace: string, itemId: string, body: TimelineItemUpdateInput): Promise<TimelineEntry>;
  reviewTimelineSuggestion(
    workspace: string,
    itemId: string,
    body: {
      decision: 'approve' | 'reject';
      title?: string;
      itemKind?: TimelineItemKind;
      initiativeId?: string | null;
      plannedStart?: string | null;
      plannedEnd?: string | null;
      datePrecision?: DatePrecision;
      periodLabel?: string | null;
      assignments?: TimelineAssignmentInput[];
      note?: string;
    },
  ): Promise<TimelineEntry>;
  replaceTimelineAssignment(
    workspace: string,
    itemId: string,
    body: {
      role: ResponsibilityRole;
      assigneeUserId?: string | null;
      assigneeName?: string | null;
      teamName?: string | null;
      isExternalUnverified?: boolean;
      reason?: string | null;
    },
  ): Promise<TimelineEntry>;
  addTimelineDependency(
    workspace: string,
    itemId: string,
    body: { targetItemId: string; dependencyType: DependencyType; note?: string },
  ): Promise<TimelineDependency>;
  removeTimelineDependency(workspace: string, dependencyId: string): Promise<void>;
  extractTimelineSuggestions(
    workspace: string,
    body: { sourceId?: string | null; incidentId?: string | null; decisionId?: string | null },
  ): Promise<TimelineExtractionResult>;
}
