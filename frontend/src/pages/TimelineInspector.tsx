import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  Check,
  History,
  Link2,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { RouteLink } from '../components/common/RouteLink';
import type {
  DatePrecision,
  DependencyType,
  ResponsibilityRole,
  TimelineApi,
  TimelineEntry,
  TimelineMemberOption,
  TimelineStatus,
} from '../types/timeline';
import { workspaceHref } from '../utils/workspaceRoute';
import { showError } from './DecisionReview';
import { formatDateWithPrecision, ROLE_LABELS, STATUS_LABELS } from './timelineModel';

interface TimelineInspectorProps {
  workspace: string;
  api: TimelineApi;
  entry: TimelineEntry;
  allExecutionItems: TimelineEntry[];
  members: TimelineMemberOption[];
  canEdit: boolean;
  canApprove: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onSelectEntryById: (id: string) => void;
}

export function TimelineInspector({
  workspace,
  api,
  entry,
  allExecutionItems,
  members,
  canEdit,
  canApprove,
  onClose,
  onUpdated,
  onSelectEntryById,
}: TimelineInspectorProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Status & completion state
  const [nextStatus, setNextStatus] = useState<TimelineStatus>((entry.status as TimelineStatus) || 'planned');
  const [actualOutcome, setActualOutcome] = useState(entry.actualOutcome ?? '');
  const [delayReason, setDelayReason] = useState(entry.delayReason ?? '');
  const [actualEndInput, setActualEndInput] = useState(entry.actualEnd ? entry.actualEnd.slice(0, 10) : '');

  // Date revision state (never overwrites planned dates)
  const [showRevision, setShowRevision] = useState(false);
  const [revEndInput, setRevEndInput] = useState(entry.revisedEnd ? entry.revisedEnd.slice(0, 10) : '');
  const [revReasonInput, setRevReasonInput] = useState('');

  // Assignment transfer state
  const [showAssign, setShowAssign] = useState(false);
  const [assignRole, setAssignRole] = useState<ResponsibilityRole>('responsible_person');
  const [assignUserId, setAssignUserId] = useState('');
  const [assignText, setAssignText] = useState('');
  const [assignReason, setAssignReason] = useState('');

  // Dependency add state
  const [depTargetId, setDepTargetId] = useState('');
  const [depType, setDepType] = useState<DependencyType>('depends_on');

  // AI suggestion confirmation overrides
  const [confirmTitle, setConfirmTitle] = useState(entry.title);
  const [confirmDate, setConfirmDate] = useState(entry.plannedEnd ? entry.plannedEnd.slice(0, 10) : '');
  const [confirmPrecision, setConfirmPrecision] = useState<DatePrecision>(entry.datePrecision);
  const [reviewNote, setReviewNote] = useState('');

  async function saveExecutionUpdate(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.updateTimelineItem(workspace, entry.id, {
        status: nextStatus,
        actualEnd: actualEndInput || undefined,
        actualOutcome: actualOutcome.trim() || undefined,
        delayReason: delayReason.trim() || undefined,
        changeReason: delayReason.trim() || 'Updated execution state',
      });
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t update timeline item.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveDateRevision(event: FormEvent) {
    event.preventDefault();
    if (busy || !revEndInput) return;
    setBusy(true);
    setError('');
    try {
      await api.updateTimelineItem(workspace, entry.id, {
        revisedEnd: revEndInput,
        revisionReason: revReasonInput.trim() || 'Target date revised',
      });
      setShowRevision(false);
      setRevReasonInput('');
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t revise target date.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitAssignment(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.replaceTimelineAssignment(workspace, entry.id, {
        role: assignRole,
        assigneeUserId: assignRole === 'responsible_team' ? null : assignUserId || null,
        assigneeName: assignRole === 'responsible_team' ? undefined : assignUserId ? undefined : assignText.trim() || undefined,
        teamName: assignRole === 'responsible_team' ? assignText.trim() : undefined,
        isExternalUnverified: !assignUserId && assignRole !== 'responsible_team',
        reason: assignReason.trim() || 'Responsibility updated',
      });
      setShowAssign(false);
      setAssignText('');
      setAssignReason('');
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t update responsibility.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitDependency(event: FormEvent) {
    event.preventDefault();
    if (busy || !depTargetId) return;
    setBusy(true);
    setError('');
    try {
      await api.addTimelineDependency(workspace, entry.id, {
        targetItemId: depTargetId,
        dependencyType: depType,
      });
      setDepTargetId('');
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t add dependency.'));
    } finally {
      setBusy(false);
    }
  }

  async function removeDependency(depId: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.removeTimelineDependency(workspace, depId);
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t remove dependency.'));
    } finally {
      setBusy(false);
    }
  }

  async function submitReview(decision: 'approve' | 'reject') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.reviewTimelineSuggestion(workspace, entry.id, {
        decision,
        title: confirmTitle.trim() || undefined,
        plannedStart: confirmDate || undefined,
        plannedEnd: confirmDate || undefined,
        datePrecision: confirmPrecision,
        note: reviewNote.trim() || undefined,
      });
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t review suggestion.'));
    } finally {
      setBusy(false);
    }
  }

  const activeAssignments = entry.assignments.filter((a) => a.active);
  const pastAssignments = entry.assignments.filter((a) => !a.active);
  const otherItems = allExecutionItems.filter((item) => item.id !== entry.id);

  const sourceRecordHref =
    entry.sourceRecordKind === 'incident' && entry.sourceRecordId
      ? workspaceHref({ page: 'decisions', workspace, records: 'incidents', record: entry.sourceRecordId })
      : entry.sourceRecordKind === 'decision' && entry.sourceRecordId
      ? workspaceHref({ page: 'decisions', workspace, records: 'decisions', record: entry.sourceRecordId })
      : entry.sourceRecordKind === 'finding' && entry.sourceRecordId
      ? workspaceHref({ page: 'overview', workspace, finding: entry.sourceRecordId })
      : null;

  return (
    <aside
      aria-label="Timeline item details"
      className="flex h-full flex-col overflow-y-auto rounded-xl border border-border-subtle bg-surface p-4 text-xs"
    >
      <div className="flex items-start justify-between gap-2 border-b border-border-subtle pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                entry.side === 'history'
                  ? 'bg-amber-500/20 text-amber-200'
                  : 'bg-accent/20 text-link'
              }`}
            >
              {entry.side === 'history' ? `History · ${entry.entryKind}` : entry.entryKind}
            </span>
            <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-text-muted">
              {STATUS_LABELS[entry.status] ?? entry.status}
            </span>
            {entry.isOverdue && (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                Overdue +{entry.delayDays}d
              </span>
            )}
          </div>
          <h2 className="mt-1.5 text-sm font-semibold text-text-main">{entry.title}</h2>
          {entry.initiativeTitle && (
            <p className="mt-0.5 text-[11px] text-text-muted">Initiative: {entry.initiativeTitle}</p>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close inspector" className="action icon-action shrink-0">
          <X className="size-4" />
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded border border-feedback/40 bg-feedback/10 px-2.5 py-1.5 text-xs text-feedback">
          {error}
        </p>
      )}

      <div className="mt-3 space-y-4">
        {entry.description && <p className="leading-relaxed text-text-muted">{entry.description}</p>}

        {sourceRecordHref && (
          <RouteLink
            href={sourceRecordHref}
            className="inline-flex items-center gap-1 font-medium text-link hover:underline"
          >
            Open original IME {entry.sourceRecordKind} record
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </RouteLink>
        )}

        {/* AI Pending Review Confirmation Box */}
        {entry.side === 'execution' && entry.reviewState === 'pending_review' && (
          <section className="space-y-2 rounded-lg border border-purple-400/40 bg-purple-500/10 p-3">
            <div className="flex items-center gap-1.5 font-semibold text-purple-200">
              <Sparkles className="size-3.5" aria-hidden="true" />
              AI-Suggested Commitment (Pending Review)
            </div>
            <p className="text-[11px] text-text-muted">
              Verify evidence below and confirm the title, dates, precision, and ownership before admitting this item to the official execution timeline.
            </p>
            {canApprove ? (
              <div className="space-y-2">
                <label className="grid gap-1 text-[11px]">
                  Title
                  <input className="field py-1 text-xs" value={confirmTitle} onChange={(e) => setConfirmTitle(e.target.value)} />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="grid gap-1 text-[11px]">
                    Target date
                    <input type="date" className="field py-1 text-xs" value={confirmDate} onChange={(e) => setConfirmDate(e.target.value)} />
                  </label>
                  <label className="grid gap-1 text-[11px]">
                    Precision
                    <select className="field py-1 text-xs" value={confirmPrecision} onChange={(e) => setConfirmPrecision(e.target.value as DatePrecision)}>
                      <option value="exact">Exact date</option>
                      <option value="month">Month</option>
                      <option value="quarter">Quarter</option>
                      <option value="year">Year</option>
                      <option value="approximate">Approximate</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </label>
                </div>
                <input
                  className="field py-1 text-xs"
                  placeholder="Review note (optional)…"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void submitReview('approve')} className="action action-primary flex-1 text-xs">
                    <Check className="mr-1 inline size-3.5" /> Approve
                  </button>
                  <button type="button" disabled={busy} onClick={() => void submitReview('reject')} className="action flex-1 text-xs">
                    Reject
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-amber-200">
                Workspace owner or admin approval is required to approve or reject AI suggestions.
              </p>
            )}
          </section>
        )}

        {/* Plan vs Actual Dimensions */}
        <section className="space-y-1.5 rounded-lg border border-border-subtle bg-canvas/50 p-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-semibold text-text-main">
              <CalendarClock className="size-3.5 text-link" aria-hidden="true" />
              {entry.side === 'history' ? 'Recorded Time' : 'Plan vs Actual'}
            </span>
            <span className="text-[10px] uppercase text-text-muted">Precision: {entry.datePrecision}</span>
          </div>

          {entry.side === 'history' ? (
            <div className="text-text-main">
              Occurred: {formatDateWithPrecision(entry.displayStart, entry.datePrecision, entry.periodLabel)}
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex justify-between gap-2">
                <span className="text-text-muted">Original plan:</span>
                <span className="text-text-main">
                  {formatDateWithPrecision(entry.plannedStart, entry.datePrecision, entry.periodLabel)} →{' '}
                  {formatDateWithPrecision(entry.plannedEnd, entry.datePrecision, entry.periodLabel)}
                </span>
              </div>
              {entry.revisedEnd && (
                <div className="flex justify-between gap-2 text-amber-200">
                  <span>Revised target:</span>
                  <span>{formatDateWithPrecision(entry.revisedEnd, entry.datePrecision)}</span>
                </div>
              )}
              {entry.revisionReason && (
                <div className="text-[11px] text-amber-200/80">Revision note: {entry.revisionReason}</div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-text-muted">Actual completion:</span>
                <span className={entry.actualEnd ? 'text-emerald-300' : 'text-text-muted'}>
                  {entry.actualEnd ? formatDateWithPrecision(entry.actualEnd, 'exact') : 'Not completed'}
                </span>
              </div>
              {entry.delayDays !== null && entry.delayDays !== undefined && entry.delayDays > 0 && (
                <div className="flex justify-between gap-2 text-rose-300">
                  <span>Schedule variance:</span>
                  <span>+{entry.delayDays} day(s)</span>
                </div>
              )}
              <div className="text-[11px] text-text-muted">
                Delay reason: {entry.delayReason?.trim() ? entry.delayReason : 'Not recorded'}
              </div>
              <div className="text-[11px] text-text-muted">
                Expected outcome: {entry.expectedOutcome?.trim() ? entry.expectedOutcome : 'Not recorded'}
              </div>
              <div className="text-[11px] text-text-muted">
                Actual outcome: {entry.actualOutcome?.trim() ? entry.actualOutcome : 'Not recorded'}
              </div>
            </div>
          )}

          {entry.side === 'execution' && canEdit && (
            <div className="pt-1.5">
              <button type="button" onClick={() => setShowRevision((p) => !p)} className="quiet-link text-[11px]">
                {showRevision ? 'Cancel target revision' : 'Revise target date (preserves original plan)'}
              </button>
              {showRevision && (
                <form onSubmit={(e) => void saveDateRevision(e)} className="mt-2 space-y-1.5 border-t border-border-subtle pt-2">
                  <input type="date" required className="field py-1 text-xs" value={revEndInput} onChange={(e) => setRevEndInput(e.target.value)} />
                  <input
                    required
                    className="field py-1 text-xs"
                    placeholder="Reason for target revision…"
                    value={revReasonInput}
                    onChange={(e) => setRevReasonInput(e.target.value)}
                  />
                  <button type="submit" disabled={busy} className="action action-primary w-full text-xs">
                    Save revised target
                  </button>
                </form>
              )}
            </div>
          )}
        </section>

        {/* Execution Progress Update Form */}
        {entry.side === 'execution' && canEdit && entry.reviewState === 'approved' && (
          <form onSubmit={(e) => void saveExecutionUpdate(e)} className="space-y-2 rounded-lg border border-border-subtle bg-canvas/50 p-3">
            <div className="font-semibold text-text-main">Execution Status &amp; Outcome</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-[11px]">
                Status
                <select className="field py-1 text-xs" value={nextStatus} onChange={(e) => setNextStatus(e.target.value as TimelineStatus)}>
                  <option value="planned">Planned</option>
                  {canApprove && <option value="approved">Approved</option>}
                  <option value="in_progress">In progress</option>
                  <option value="at_risk">At risk</option>
                  <option value="blocked">Blocked</option>
                  <option value="on_hold">On hold</option>
                  <option value="completed">Completed</option>
                  {canApprove && <option value="cancelled">Cancelled</option>}
                </select>
              </label>
              <label className="grid gap-1 text-[11px]">
                Actual end
                <input type="date" className="field py-1 text-xs" value={actualEndInput} onChange={(e) => setActualEndInput(e.target.value)} />
              </label>
            </div>
            <input
              className="field py-1 text-xs"
              placeholder="Delay / change reason (if any)…"
              value={delayReason}
              onChange={(e) => setDelayReason(e.target.value)}
            />
            <textarea
              className="field min-h-14 text-xs"
              placeholder="Document actual outcome…"
              value={actualOutcome}
              onChange={(e) => setActualOutcome(e.target.value)}
            />
            <button type="submit" disabled={busy} className="action action-primary w-full text-xs">
              {busy ? 'Saving…' : 'Update execution record'}
            </button>
          </form>
        )}

        {/* Accountability & Reassignment History */}
        {entry.side === 'execution' && (
          <section className="space-y-2 rounded-lg border border-border-subtle bg-canvas/50 p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-text-main">
                <UserCheck className="size-3.5 text-link" aria-hidden="true" />
                Responsibility &amp; Accountability
              </span>
              {canEdit && (
                <button type="button" onClick={() => setShowAssign((p) => !p)} className="quiet-link text-[11px]">
                  {showAssign ? 'Cancel' : 'Assign / Transfer'}
                </button>
              )}
            </div>

            {activeAssignments.length === 0 ? (
              <p className="text-[11px] text-text-muted">No roles assigned yet.</p>
            ) : (
              <ul className="space-y-1">
                {activeAssignments.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 text-[11px]">
                    <span className="text-text-muted">{ROLE_LABELS[a.role] ?? a.role}:</span>
                    <span className="text-right font-medium text-text-main">
                      {a.assigneeName}
                      {a.isExternalUnverified && (
                        <span className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-200">
                          Unverified
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {showAssign && (
              <form onSubmit={(e) => void submitAssignment(e)} className="space-y-1.5 border-t border-border-subtle pt-2">
                <select className="field py-1 text-xs" value={assignRole} onChange={(e) => setAssignRole(e.target.value as ResponsibilityRole)}>
                  {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k} disabled={k === 'approved_by' && !canApprove}>
                      {lbl}
                    </option>
                  ))}
                </select>
                {assignRole !== 'responsible_team' && (
                  <select className="field py-1 text-xs" value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)}>
                    <option value="">External / Named person (below)…</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.fullName} ({m.role})
                      </option>
                    ))}
                  </select>
                )}
                {(assignRole === 'responsible_team' || !assignUserId) && (
                  <input
                    required
                    className="field py-1 text-xs"
                    placeholder={assignRole === 'responsible_team' ? 'Team name (e.g. Maintenance)' : 'External person name'}
                    value={assignText}
                    onChange={(e) => setAssignText(e.target.value)}
                  />
                )}
                <input
                  className="field py-1 text-xs"
                  placeholder="Reason for assignment / transfer…"
                  value={assignReason}
                  onChange={(e) => setAssignReason(e.target.value)}
                />
                <button type="submit" disabled={busy} className="action action-primary w-full text-xs">
                  Save role assignment
                </button>
              </form>
            )}

            {pastAssignments.length > 0 && (
              <div className="border-t border-border-subtle/70 pt-2">
                <div className="text-[10px] font-semibold uppercase text-text-muted">Prior Assignments</div>
                <ul className="mt-1 space-y-1">
                  {pastAssignments.map((p) => (
                    <li key={p.id} className="text-[11px] text-text-muted">
                      {ROLE_LABELS[p.role] ?? p.role}: <span className="line-through">{p.assigneeName}</span>
                      {p.changeReason ? ` — ${p.changeReason}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* Dependencies */}
        {entry.side === 'execution' && (
          <section className="space-y-2 rounded-lg border border-border-subtle bg-canvas/50 p-3">
            <div className="inline-flex items-center gap-1.5 font-semibold text-text-main">
              <Link2 className="size-3.5 text-link" aria-hidden="true" />
              Dependencies ({entry.dependencies.length})
            </div>
            {entry.dependencies.length > 0 && (
              <ul className="space-y-1">
                {entry.dependencies.map((d) => {
                  const isSource = d.sourceItemId === entry.id;
                  const peerId = isSource ? d.targetItemId : d.sourceItemId;
                  const peerTitle = isSource ? d.targetTitle : d.sourceTitle;
                  return (
                    <li key={d.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <button type="button" onClick={() => onSelectEntryById(peerId)} className="min-w-0 truncate text-left text-link hover:underline">
                        {isSource ? d.dependencyType.replace('_', ' ') : `← ${d.dependencyType.replace('_', ' ')}`}: {peerTitle}
                      </button>
                      {canEdit && (
                        <button type="button" onClick={() => void removeDependency(d.id)} aria-label="Remove dependency" className="text-text-muted hover:text-feedback">
                          <Trash2 className="size-3" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {canEdit && otherItems.length > 0 && (
              <form onSubmit={(e) => void submitDependency(e)} className="grid grid-cols-[110px_1fr_auto] gap-1.5 pt-1">
                <select className="field py-1 text-[11px]" value={depType} onChange={(e) => setDepType(e.target.value as DependencyType)}>
                  <option value="depends_on">Depends on</option>
                  <option value="blocks">Blocks</option>
                  <option value="related_to">Related to</option>
                </select>
                <select className="field py-1 text-[11px]" value={depTargetId} onChange={(e) => setDepTargetId(e.target.value)}>
                  <option value="">Select item…</option>
                  {otherItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.title}
                    </option>
                  ))}
                </select>
                <button type="submit" disabled={busy || !depTargetId} className="action px-2 py-1 text-[11px]">
                  Link
                </button>
              </form>
            )}
          </section>
        )}

        {/* Linked IME Records & Supporting Evidence */}
        {(entry.relatedIncidentId || entry.relatedDecisionId || entry.evidenceRefs.length > 0) && (
          <section className="space-y-1.5 rounded-lg border border-border-subtle bg-canvas/50 p-3">
            <div className="inline-flex items-center gap-1.5 font-semibold text-text-main">
              <AlertTriangle className="size-3.5 text-amber-300" aria-hidden="true" />
              Evidence &amp; Institutional Context
            </div>
            {entry.relatedIncidentId && entry.sourceRecordKind !== 'incident' && (
              <RouteLink
                href={workspaceHref({ page: 'decisions', workspace, records: 'incidents', record: entry.relatedIncidentId })}
                className="block text-[11px] text-link hover:underline"
              >
                Linked incident →
              </RouteLink>
            )}
            {entry.relatedDecisionId && entry.sourceRecordKind !== 'decision' && (
              <RouteLink
                href={workspaceHref({ page: 'decisions', workspace, records: 'decisions', record: entry.relatedDecisionId })}
                className="block text-[11px] text-link hover:underline"
              >
                Linked decision →
              </RouteLink>
            )}
            {entry.evidenceRefs.map((ref, idx) => (
              <div key={`${ref.sourceId ?? 'ev'}-${idx}`} className="rounded border border-border-subtle/70 bg-surface p-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-text-main">{ref.documentTitle || 'Source document'}</span>
                  {ref.sourceId && (
                    <RouteLink
                      href={workspaceHref({
                        page: 'documents',
                        workspace,
                        document: ref.sourceId,
                        passage: ref.sourceChunkId != null ? String(ref.sourceChunkId) : undefined,
                      })}
                      className="shrink-0 text-link hover:underline"
                    >
                      Passage
                    </RouteLink>
                  )}
                </div>
                {ref.quote && <p className="mt-1 italic text-text-muted">“{ref.quote}”</p>}
              </div>
            ))}
          </section>
        )}

        {/* Change Audit History */}
        {entry.history.length > 0 && (
          <section className="space-y-1.5 rounded-lg border border-border-subtle bg-canvas/50 p-3">
            <div className="inline-flex items-center gap-1.5 font-semibold text-text-main">
              <History className="size-3.5 text-text-muted" aria-hidden="true" />
              Audit History ({entry.history.length})
            </div>
            <ul className="space-y-1.5">
              {entry.history.map((h) => (
                <li key={h.id} className="border-l-2 border-border-subtle pl-2 text-[11px]">
                  <div className="font-medium text-text-main">
                    {h.eventType.replace(/_/g, ' ')} {h.fieldName ? `(${h.fieldName})` : ''}
                  </div>
                  {(h.previousValue || h.newValue) && (
                    <div className="text-text-muted">
                      {h.previousValue ? `${h.previousValue} → ` : ''}
                      {h.newValue ?? ''}
                    </div>
                  )}
                  {h.reason && <div className="text-text-muted">Note: {h.reason}</div>}
                  <div className="text-[10px] text-text-muted">
                    {h.actorName} · {h.occurredAt.slice(0, 10)}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
