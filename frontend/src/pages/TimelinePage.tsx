import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { useRequest } from '../services/useRequest';
import type { Source } from '../types/memory';
import type {
  SummaryFilter,
  TimelineApi,
  TimelineEntry,
  TimelineFeedFilters,
  TimelineSide,
} from '../types/timeline';
import { TimelineInitiativesView } from './TimelineInitiativesView';
import { TimelineInspector } from './TimelineInspector';
import { TimelineListView } from './TimelineListView';
import {
  CreateInitiativeDialog,
  CreateTimelineItemDialog,
  ExtractTimelineDialog,
} from './TimelineModals';
import { TimelineVisualCanvas } from './TimelineVisualCanvas';
import {
  getPeriodBounds,
  shiftPeriod,
  type TimelineViewMode,
  type TimelineZoom,
} from './timelineModel';
import { showError } from './DecisionReview';

interface TimelinePageProps {
  workspace: string;
  api: TimelineApi;
  sources: Source[];
  canEdit: boolean;
  canApprove: boolean;
}

export function TimelinePage({ workspace, api, sources, canEdit, canApprove }: TimelinePageProps) {
  const [viewMode, setViewMode] = useState<TimelineViewMode>('visual');
  const [zoom, setZoom] = useState<TimelineZoom>('year');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [showFilters, setShowFilters] = useState(false);

  const [sideFilter, setSideFilter] = useState<'all' | TimelineSide>('all');
  const [summaryFilter, setSummaryFilter] = useState<SummaryFilter>('all');
  const [entryKind, setEntryKind] = useState('');
  const [initiativeId, setInitiativeId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [ownerUserId, setOwnerUserId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [showCreateInitiative, setShowCreateInitiative] = useState(false);
  const [createItemInitiativeId, setCreateItemInitiativeId] = useState<string | null | undefined>(undefined);
  const [showExtractModal, setShowExtractModal] = useState(false);

  const bounds = useMemo(() => getPeriodBounds(zoom, anchorDate), [zoom, anchorDate]);

  const filters: TimelineFeedFilters = useMemo(
    () => ({
      side: sideFilter,
      entryKind: entryKind || undefined,
      summaryFilter,
      initiativeId: initiativeId || undefined,
      status: statusFilter || undefined,
      priority: priorityFilter || undefined,
      team: teamFilter || undefined,
      ownerUserId: ownerUserId || undefined,
      q: searchQuery || undefined,
      limit: 180,
    }),
    [
      sideFilter,
      entryKind,
      summaryFilter,
      initiativeId,
      statusFilter,
      priorityFilter,
      teamFilter,
      ownerUserId,
      searchQuery,
    ],
  );

  const loadFeed = useCallback(
    (signal: AbortSignal) => api.getTimelineFeed(workspace, filters, signal),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, workspace, filters, refreshTick],
  );
  const { data, failed, error: loadError, retry } = useRequest(loadFeed);

  // Switch default to List View automatically on narrow viewports only on initial mount
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 720) {
      setViewMode('list');
    }
  }, []);

  const triggerReload = () => setRefreshTick((prev) => prev + 1);

  const entries = data?.entries ?? [];
  const initiatives = data?.initiatives ?? [];
  const members = data?.members ?? [];
  const selectedEntry = entries.find((e) => e.id === selectedEntryId) ?? null;
  const executionItems = useMemo(() => entries.filter((e) => e.side === 'execution'), [entries]);

  const availableTeams = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) if (e.teamName) set.add(e.teamName);
    for (const init of initiatives) for (const t of init.teams) set.add(t);
    return [...set].sort();
  }, [entries, initiatives]);

  function clearFilters() {
    setSideFilter('all');
    setSummaryFilter('all');
    setEntryKind('');
    setInitiativeId('');
    setStatusFilter('');
    setPriorityFilter('');
    setTeamFilter('');
    setOwnerUserId('');
    setSearchQuery('');
  }

  const hasActiveFilter = Boolean(
    sideFilter !== 'all' ||
      summaryFilter !== 'all' ||
      entryKind ||
      initiativeId ||
      statusFilter ||
      priorityFilter ||
      teamFilter ||
      ownerUserId ||
      searchQuery.trim(),
  );

  if (failed) {
    return (
      <div className="page">
        <PageState error retry={retry}>
          {showError(loadError, 'Couldn’t load the Organizational Timeline.')}
        </PageState>
      </div>
    );
  }

  return (
    <div className="page space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeading title="Organizational Timeline">
          Track what happened, what was planned, who owns it, and what comes next.
        </PageHeading>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateItemInitiativeId('')}
              className="action action-primary inline-flex items-center gap-1.5 text-xs"
            >
              <Plus className="size-3.5" aria-hidden="true" /> New activity
            </button>
            <button
              type="button"
              onClick={() => setShowCreateInitiative(true)}
              className="action inline-flex items-center gap-1.5 text-xs"
            >
              <FolderPlus className="size-3.5" aria-hidden="true" /> New initiative
            </button>
            <button
              type="button"
              onClick={() => setShowExtractModal(true)}
              className="action inline-flex items-center gap-1.5 text-xs"
            >
              <Sparkles className="size-3.5 text-purple-300" aria-hidden="true" /> Extract Timeline Suggestions
            </button>
          </div>
        )}
      </div>

      {/* A. Timeline Overview Summary Strip */}
      {data && (
        <section aria-label="Timeline overview" className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'All items', count: data.totalEntries },
              { key: 'upcoming', label: 'Upcoming', count: data.overview.upcoming },
              { key: 'in_progress', label: 'In progress', count: data.overview.inProgress },
              { key: 'overdue', label: 'Overdue', count: data.overview.overdue, warn: data.overview.overdue > 0 },
              { key: 'at_risk', label: 'At risk', count: data.overview.atRisk },
              { key: 'completed', label: 'Completed', count: data.overview.completed },
              { key: 'pending_review', label: 'Pending review', count: data.overview.pendingReview },
            ] as const
          ).map((chip) => {
            const active = summaryFilter === chip.key && sideFilter === 'all';
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setSideFilter('all');
                  setSummaryFilter(chip.key);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-link bg-elevated text-text-main'
                    : 'border-border-subtle bg-surface text-text-muted hover:border-link/50 hover:text-text-main'
                }`}
              >
                <span>{chip.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    'warn' in chip && chip.warn ? 'bg-rose-500/25 text-rose-200' : 'bg-canvas text-text-main'
                  }`}
                >
                  {chip.count}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setSummaryFilter('all');
              setSideFilter((prev) => (prev === 'history' ? 'all' : 'history'));
            }}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              sideFilter === 'history'
                ? 'border-amber-400/80 bg-amber-500/15 text-amber-100'
                : 'border-border-subtle bg-surface text-text-muted hover:border-amber-400/50 hover:text-text-main'
            }`}
          >
            <span>Historical events</span>
            <span className="rounded-full bg-canvas px-1.5 text-[10px] text-amber-200">
              {data.overview.historicalEvents}
            </span>
          </button>
        </section>
      )}

      {/* Execution Intelligence Patterns (strictly data-derived) */}
      {data && data.patterns.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-border-subtle bg-elevated/45 px-3 py-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-link">
            <TrendingUp className="size-3.5" aria-hidden="true" /> Execution intelligence:
          </span>
          {data.patterns.map((p) => (
            <span key={p.patternKey} className="text-text-muted" title={p.detail}>
              <strong className="font-medium text-text-main">{p.count}</strong> {p.title.toLowerCase()}
            </span>
          ))}
        </div>
      )}

      {/* Compact Control Bar: Views + Period Navigation + Search + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border-subtle bg-canvas p-0.5 text-xs" role="tablist" aria-label="Timeline views">
            {(
              [
                { id: 'visual', label: 'Visual Timeline' },
                { id: 'list', label: 'List View' },
                { id: 'initiatives', label: `Initiatives (${initiatives.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={viewMode === tab.id}
                onClick={() => setViewMode(tab.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  viewMode === tab.id ? 'bg-elevated text-text-main' : 'text-text-muted hover:text-text-main'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode === 'visual' && (
            <div className="flex items-center gap-1.5 text-xs">
              <div className="inline-flex rounded-lg border border-border-subtle bg-canvas p-0.5">
                {(['month', 'quarter', 'year'] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`rounded px-2 py-0.5 capitalize ${
                      zoom === z ? 'bg-elevated text-text-main' : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => setAnchorDate((d) => shiftPeriod(zoom, d, -1))}
                className="action icon-action p-1"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate(new Date())}
                className="rounded border border-border-subtle px-2 py-1 text-[11px] font-medium text-text-main hover:border-link"
              >
                {bounds.title} · Today
              </button>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => setAnchorDate((d) => shiftPeriod(zoom, d, 1))}
                className="action icon-action p-1"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-text-muted" aria-hidden="true" />
            <input
              type="search"
              placeholder="Search activities, initiatives, owners…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="field py-1 pl-8 pr-2.5 text-xs sm:w-56"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilters((p) => !p)}
            aria-expanded={showFilters}
            className={`action inline-flex items-center gap-1.5 text-xs ${
              hasActiveFilter ? 'border-link text-link' : ''
            }`}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            Filters
          </button>
          {hasActiveFilter && (
            <button type="button" onClick={clearFilters} className="quiet-link text-xs">
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Expandable Advanced Filters */}
      {showFilters && (
        <div className="grid gap-2.5 rounded-xl border border-border-subtle bg-surface p-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <label className="grid gap-1">
            Side
            <select className="field py-1 text-xs" value={sideFilter} onChange={(e) => setSideFilter(e.target.value as 'all' | TimelineSide)}>
              <option value="all">History &amp; Execution</option>
              <option value="execution">Planned &amp; Execution</option>
              <option value="history">Organizational History</option>
            </select>
          </label>
          <label className="grid gap-1">
            Entity / Activity Kind
            <select className="field py-1 text-xs" value={entryKind} onChange={(e) => setEntryKind(e.target.value)}>
              <option value="">All kinds</option>
              <option value="activity">Activity</option>
              <option value="milestone">Milestone</option>
              <option value="review">Review</option>
              <option value="deadline">Deadline</option>
              <option value="outcome">Outcome</option>
              <option value="incident">Incident (History)</option>
              <option value="decision">Decision (History)</option>
              <option value="finding">Finding (History)</option>
            </select>
          </label>
          <label className="grid gap-1">
            Initiative
            <select className="field py-1 text-xs" value={initiativeId} onChange={(e) => setInitiativeId(e.target.value)}>
              <option value="">All initiatives</option>
              {initiatives.map((init) => (
                <option key={init.id} value={init.id}>{init.title}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Status
            <select className="field py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">Any status</option>
              <option value="planned">Planned</option>
              <option value="approved">Approved</option>
              <option value="in_progress">In progress</option>
              <option value="at_risk">At risk</option>
              <option value="blocked">Blocked</option>
              <option value="completed">Completed</option>
              <option value="pending_approval">Pending approval</option>
            </select>
          </label>
          <label className="grid gap-1">
            Responsible Team
            <select className="field py-1 text-xs" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
              <option value="">All teams</option>
              {availableTeams.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Accountable / Assigned Member
            <select className="field py-1 text-xs" value={ownerUserId} onChange={(e) => setOwnerUserId(e.target.value)}>
              <option value="">Anyone</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.fullName}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Main Content + Contextual Collapsible Inspector */}
      {!data ? (
        <PageState>Loading timeline…</PageState>
      ) : (
        <div className={selectedEntry ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_370px]' : ''}>
          <div className="min-w-0">
            {viewMode === 'visual' && (
              <TimelineVisualCanvas
                entries={entries}
                dependencies={data.dependencies}
                bounds={bounds}
                selectedId={selectedEntry?.id ?? null}
                onSelect={(e) => setSelectedEntryId(e.id)}
              />
            )}
            {viewMode === 'list' && (
              <TimelineListView
                entries={entries}
                selectedId={selectedEntry?.id ?? null}
                onSelect={(e) => setSelectedEntryId(e.id)}
              />
            )}
            {viewMode === 'initiatives' && (
              <TimelineInitiativesView
                workspace={workspace}
                api={api}
                initiatives={initiatives}
                entries={entries}
                canEdit={canEdit}
                canApprove={canApprove}
                onSelectEntry={(e) => setSelectedEntryId(e.id)}
                onCreateActivityForInitiative={(initId) => setCreateItemInitiativeId(initId)}
                onUpdated={triggerReload}
              />
            )}
          </div>

          {selectedEntry && (
            <TimelineInspector
              key={selectedEntry.id}
              workspace={workspace}
              api={api}
              entry={selectedEntry}
              allExecutionItems={executionItems}
              members={members}
              canEdit={canEdit}
              canApprove={canApprove}
              onClose={() => setSelectedEntryId(null)}
              onUpdated={triggerReload}
              onSelectEntryById={(id) => setSelectedEntryId(id)}
            />
          )}
        </div>
      )}

      {showCreateInitiative && (
        <CreateInitiativeDialog
          workspace={workspace}
          api={api}
          members={members}
          canApprove={canApprove}
          onClose={() => setShowCreateInitiative(false)}
          onCreated={triggerReload}
        />
      )}

      {createItemInitiativeId !== undefined && (
        <CreateTimelineItemDialog
          workspace={workspace}
          api={api}
          initiatives={initiatives}
          members={members}
          initialInitiativeId={createItemInitiativeId ?? undefined}
          canApprove={canApprove}
          onClose={() => setCreateItemInitiativeId(undefined)}
          onCreated={triggerReload}
        />
      )}

      {showExtractModal && (
        <ExtractTimelineDialog
          workspace={workspace}
          api={api}
          sources={sources}
          onClose={() => setShowExtractModal(false)}
          onExtracted={triggerReload}
          onSelectSuggestion={(item) => setSelectedEntryId(item.id)}
        />
      )}
    </div>
  );
}
