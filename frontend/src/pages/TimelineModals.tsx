import { useState, type FormEvent } from 'react';
import { WorkspaceDialog } from '../components/common/WorkspaceDialog';
import type { Source } from '../types/memory';
import type {
  DatePrecision,
  Initiative,
  TimelineApi,
  TimelineEntry,
  TimelineExtractionResult,
  TimelineItemKind,
  TimelineMemberOption,
  TimelinePriority,
  TimelineStatus,
} from '../types/timeline';
import { showError } from './DecisionReview';

export function CreateInitiativeDialog({
  workspace,
  api,
  members,
  canApprove,
  onClose,
  onCreated,
}: {
  workspace: string;
  api: TimelineApi;
  members: TimelineMemberOption[];
  canApprove: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [objectives, setObjectives] = useState('');
  const [priority, setPriority] = useState<TimelinePriority>('high');
  const [status, setStatus] = useState<TimelineStatus>('planned');
  const [plannedStart, setPlannedStart] = useState('');
  const [plannedEnd, setPlannedEnd] = useState('');
  const [datePrecision, setDatePrecision] = useState<DatePrecision>('exact');
  const [periodLabel, setPeriodLabel] = useState('');
  const [expectedOutcome, setExpectedOutcome] = useState('');
  const [ownerUserId, setOwnerUserId] = useState('');
  const [teamsRaw, setTeamsRaw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.createInitiative(workspace, {
        title: title.trim(),
        description: description.trim(),
        objectives: objectives.trim(),
        priority,
        status,
        plannedStart: plannedStart || null,
        plannedEnd: plannedEnd || null,
        datePrecision,
        periodLabel: periodLabel.trim() || null,
        expectedOutcome: expectedOutcome.trim(),
        ownerUserId: ownerUserId || null,
        teams: teamsRaw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
      onCreated();
      onClose();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t create initiative.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog title="New organizational initiative" onClose={onClose} busy={busy} wide>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        {error && <p className="text-xs text-feedback" role="alert">{error}</p>}
        <label className="grid gap-1 text-xs font-semibold">
          Initiative title
          <input required className="field font-normal" placeholder="e.g. Warehouse Quality Improvement Programme" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="grid gap-1 text-xs font-semibold">
          Description &amp; scope
          <textarea className="field min-h-16 font-normal" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-semibold">
            Objectives
            <input className="field font-normal" value={objectives} onChange={(e) => setObjectives(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Expected outcome
            <input className="field font-normal" value={expectedOutcome} onChange={(e) => setExpectedOutcome(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold">
            Priority
            <select className="field font-normal" value={priority} onChange={(e) => setPriority(e.target.value as TimelinePriority)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Initial status
            <select className="field font-normal" value={status} onChange={(e) => setStatus(e.target.value as TimelineStatus)}>
              <option value="draft">Draft</option>
              <option value="pending_approval">Pending approval</option>
              <option value="planned">Planned</option>
              {canApprove && <option value="approved">Approved</option>}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Accountable owner
            <select className="field font-normal" value={ownerUserId} onChange={(e) => setOwnerUserId(e.target.value)}>
              <option value="">Select member…</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.fullName}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold">
            Planned start
            <input type="date" className="field font-normal" value={plannedStart} onChange={(e) => setPlannedStart(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Planned end
            <input type="date" className="field font-normal" value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Date precision
            <select className="field font-normal" value={datePrecision} onChange={(e) => setDatePrecision(e.target.value as DatePrecision)}>
              <option value="exact">Exact</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
              <option value="year">Year</option>
              <option value="approximate">Approximate</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Period label
            <input className="field font-normal" placeholder="e.g. Q1 2026" value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
          </label>
        </div>
        <label className="grid gap-1 text-xs font-semibold">
          Responsible teams (comma-separated)
          <input className="field font-normal" placeholder="Quality, Maintenance, Warehouse" value={teamsRaw} onChange={(e) => setTeamsRaw(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="action">Cancel</button>
          <button type="submit" disabled={busy} className="action action-primary">
            {busy ? 'Creating…' : 'Create initiative'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

export function CreateTimelineItemDialog({
  workspace,
  api,
  initiatives,
  members,
  initialInitiativeId,
  canApprove,
  onClose,
  onCreated,
}: {
  workspace: string;
  api: TimelineApi;
  initiatives: Initiative[];
  members: TimelineMemberOption[];
  initialInitiativeId?: string;
  canApprove: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [itemKind, setItemKind] = useState<TimelineItemKind>('activity');
  const [initiativeId, setInitiativeId] = useState(initialInitiativeId ?? '');
  const [activityType, setActivityType] = useState('corrective_action');
  const [priority, setPriority] = useState<TimelinePriority>('medium');
  const [status, setStatus] = useState<TimelineStatus>('planned');
  const [plannedStart, setPlannedStart] = useState('');
  const [plannedEnd, setPlannedEnd] = useState('');
  const [datePrecision, setDatePrecision] = useState<DatePrecision>('exact');
  const [periodLabel, setPeriodLabel] = useState('');
  const [expectedOutcome, setExpectedOutcome] = useState('');
  const [accountableUserId, setAccountableUserId] = useState('');
  const [responsibleUserId, setResponsibleUserId] = useState('');
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError('');
    const assignments = [];
    if (accountableUserId) assignments.push({ role: 'accountable_owner' as const, assigneeUserId: accountableUserId });
    if (responsibleUserId) assignments.push({ role: 'responsible_person' as const, assigneeUserId: responsibleUserId });
    if (teamName.trim()) assignments.push({ role: 'responsible_team' as const, teamName: teamName.trim() });

    try {
      await api.createTimelineItem(workspace, {
        initiativeId: initiativeId || null,
        itemKind,
        activityType,
        title: title.trim(),
        description: description.trim(),
        priority,
        status,
        plannedStart: plannedStart || null,
        plannedEnd: plannedEnd || null,
        datePrecision,
        periodLabel: periodLabel.trim() || null,
        expectedOutcome: expectedOutcome.trim(),
        assignments,
      });
      onCreated();
      onClose();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t create timeline item.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog title="New activity or milestone" onClose={onClose} busy={busy} wide>
      <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
        {error && <p className="text-xs text-feedback" role="alert">{error}</p>}
        <label className="grid gap-1 text-xs font-semibold">
          Title
          <input required className="field font-normal" placeholder="e.g. Inspect Warehouse Bay 2 dehumidifiers" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold">
            Category
            <select className="field font-normal" value={itemKind} onChange={(e) => setItemKind(e.target.value as TimelineItemKind)}>
              <option value="activity">Activity</option>
              <option value="milestone">Milestone</option>
              <option value="review">Review</option>
              <option value="deadline">Deadline</option>
              <option value="outcome">Outcome</option>
              <option value="event">Organizational Event</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Initiative
            <select className="field font-normal" value={initiativeId} onChange={(e) => setInitiativeId(e.target.value)}>
              <option value="">Standalone</option>
              {initiatives.map((init) => (
                <option key={init.id} value={init.id}>{init.title}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Activity type
            <input className="field font-normal" value={activityType} onChange={(e) => setActivityType(e.target.value)} />
          </label>
        </div>
        <label className="grid gap-1 text-xs font-semibold">
          Description &amp; reason
          <textarea className="field min-h-16 font-normal" value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold">
            Planned start
            <input type="date" className="field font-normal" value={plannedStart} onChange={(e) => setPlannedStart(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Planned target
            <input type="date" className="field font-normal" value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} />
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Precision
            <select className="field font-normal" value={datePrecision} onChange={(e) => setDatePrecision(e.target.value as DatePrecision)}>
              <option value="exact">Exact</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
              <option value="year">Year</option>
              <option value="approximate">Approximate</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Period label
            <input className="field font-normal" placeholder="e.g. Feb 2026" value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold">
            Accountable owner
            <select className="field font-normal" value={accountableUserId} onChange={(e) => setAccountableUserId(e.target.value)}>
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.fullName}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Responsible person
            <select className="field font-normal" value={responsibleUserId} onChange={(e) => setResponsibleUserId(e.target.value)}>
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.fullName}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Responsible team
            <input className="field font-normal" placeholder="e.g. Maintenance" value={teamName} onChange={(e) => setTeamName(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-semibold">
            Priority
            <select className="field font-normal" value={priority} onChange={(e) => setPriority(e.target.value as TimelinePriority)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Status
            <select className="field font-normal" value={status} onChange={(e) => setStatus(e.target.value as TimelineStatus)}>
              <option value="draft">Draft</option>
              <option value="pending_approval">Pending approval</option>
              <option value="planned">Planned</option>
              <option value="in_progress">In progress</option>
              {canApprove && <option value="approved">Approved</option>}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">
            Expected outcome
            <input className="field font-normal" value={expectedOutcome} onChange={(e) => setExpectedOutcome(e.target.value)} />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="action">Cancel</button>
          <button type="submit" disabled={busy} className="action action-primary">
            {busy ? 'Saving…' : 'Create timeline item'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}

export function ExtractTimelineDialog({
  workspace,
  api,
  sources,
  onClose,
  onExtracted,
  onSelectSuggestion,
}: {
  workspace: string;
  api: TimelineApi;
  sources: Source[];
  onClose: () => void;
  onExtracted: () => void;
  onSelectSuggestion: (entry: TimelineEntry) => void;
}) {
  const [sourceId, setSourceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TimelineExtractionResult | null>(null);

  async function runExtraction(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.extractTimelineSuggestions(workspace, {
        sourceId: sourceId || null,
      });
      setResult(res);
      onExtracted();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t extract timeline suggestions.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog title="Extract Timeline Suggestions" onClose={onClose} busy={busy} wide>
      <form onSubmit={(e) => void runExtraction(e)} className="mt-4 space-y-3">
        <p className="text-xs text-text-muted">
          Extracts evidence-backed activities, milestones, dates, and provisional roles using OpenRouter. Extracted suggestions remain pending review until approved by a workspace owner or admin.
        </p>
        {error && <p className="text-xs text-feedback" role="alert">{error}</p>}
        <label className="grid gap-1 text-xs font-semibold">
          Source scope
          <select className="field font-normal" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            <option value="">All recent workspace documents &amp; records</option>
            {sources.filter((s) => !s.archivedAt).map((src) => (
              <option key={src.id} value={src.id}>{src.title}</option>
            ))}
          </select>
        </label>

        {result && (
          <div className="space-y-2 rounded-lg border border-border-subtle bg-elevated/60 p-3 text-xs">
            <div className="font-semibold text-text-main">{result.summary}</div>
            <div className="text-text-muted">
              Suggested initiatives: {result.suggestedInitiatives} · Suggested items: {result.suggestedItems} · Matched existing history: {result.historicalMatches} · Omitted unverified/duplicate: {result.omittedItems}
            </div>
            {result.createdSuggestions.length > 0 && (
              <div className="space-y-1 pt-1">
                {result.createdSuggestions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectSuggestion(item);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between rounded border border-border-subtle bg-surface px-2.5 py-1.5 text-left hover:border-link"
                  >
                    <span className="truncate font-medium text-text-main">{item.title}</span>
                    <span className="shrink-0 text-[11px] text-purple-200">Review →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="action">Close</button>
          <button type="submit" disabled={busy} className="action action-primary">
            {busy ? 'Analyzing…' : 'Extract suggestions'}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  );
}
