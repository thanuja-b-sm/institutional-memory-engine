import { useState, type FormEvent } from 'react';
import { CheckCircle2, FolderKanban, Plus } from 'lucide-react';
import type { Initiative, TimelineApi, TimelineEntry, TimelineStatus } from '../types/timeline';
import { formatDateWithPrecision, STATUS_LABELS } from './timelineModel';
import { showError } from './DecisionReview';

interface TimelineInitiativesViewProps {
  workspace: string;
  api: TimelineApi;
  initiatives: Initiative[];
  entries: TimelineEntry[];
  canEdit: boolean;
  canApprove: boolean;
  onSelectEntry: (entry: TimelineEntry) => void;
  onCreateActivityForInitiative: (initiativeId: string) => void;
  onUpdated: () => void;
}

export function TimelineInitiativesView({
  workspace,
  api,
  initiatives,
  entries,
  canEdit,
  canApprove,
  onSelectEntry,
  onCreateActivityForInitiative,
  onUpdated,
}: TimelineInitiativesViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(initiatives[0]?.id ?? null);
  const [revisedEnd, setRevisedEnd] = useState('');
  const [actualOutcome, setActualOutcome] = useState('');
  const [delayReason, setDelayReason] = useState('');
  const [status, setStatus] = useState<TimelineStatus>('in_progress');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const active = initiatives.find((i) => i.id === selectedId) ?? initiatives[0] ?? null;

  function chooseInitiative(init: Initiative) {
    setSelectedId(init.id);
    setStatus(init.status);
    setRevisedEnd(init.revisedEnd ? init.revisedEnd.slice(0, 10) : '');
    setActualOutcome(init.actualOutcome ?? '');
    setDelayReason(init.delayReason ?? '');
    setError('');
  }

  async function saveUpdate(event: FormEvent) {
    event.preventDefault();
    if (!active || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.updateInitiative(workspace, active.id, {
        status,
        revisedEnd: revisedEnd || undefined,
        actualOutcome: actualOutcome.trim() || undefined,
        delayReason: delayReason.trim() || undefined,
        changeReason: delayReason.trim() || 'Updated via Initiative view',
      });
      onUpdated();
    } catch (failure) {
      setError(showError(failure, 'Couldn’t update initiative.'));
    } finally {
      setBusy(false);
    }
  }

  if (initiatives.length === 0) {
    return (
      <div className="rounded-xl border border-border-subtle bg-surface p-8 text-center text-sm text-text-muted">
        No initiatives yet. Create an organizational initiative (e.g. “Warehouse Quality Improvement Programme”) to group activities, milestones, decisions, and outcomes.
      </div>
    );
  }

  const childItems = active ? entries.filter((e) => e.initiativeId === active.id) : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="space-y-2">
        {initiatives.map((init) => (
          <button
            key={init.id}
            type="button"
            onClick={() => chooseInitiative(init)}
            className={`w-full rounded-xl border p-3 text-left transition-colors ${
              active?.id === init.id
                ? 'border-link bg-elevated'
                : 'border-border-subtle bg-surface hover:border-link/50'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-text-main">
                <FolderKanban className="size-4 shrink-0 text-link" aria-hidden="true" />
                {init.title}
              </span>
              <span className="shrink-0 rounded bg-canvas px-1.5 py-0.5 text-[10px] text-text-muted">
                {STATUS_LABELS[init.status] ?? init.status}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas">
              <div className="h-full bg-link transition-all" style={{ width: `${init.progressPercent}%` }} />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-text-muted">
              <span>
                {init.completedItems}/{init.totalItems} complete
                {init.overdueItems > 0 ? ` · ${init.overdueItems} overdue` : ''}
              </span>
              <span>{init.progressPercent}%</span>
            </div>
          </button>
        ))}
      </div>

      {active && (
        <section className="space-y-4 rounded-xl border border-border-subtle bg-surface p-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
            <div>
              <h2 className="text-base font-semibold text-text-main">{active.title}</h2>
              {active.description && <p className="mt-1 text-sm text-text-muted">{active.description}</p>}
              {active.objectives && (
                <p className="mt-1.5 text-xs text-text-main">
                  <span className="font-semibold text-text-muted">Objectives:</span> {active.objectives}
                </p>
              )}
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => onCreateActivityForInitiative(active.id)}
                className="action inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="size-3.5" aria-hidden="true" /> Add activity
              </button>
            )}
          </div>

          <div className="grid gap-3 text-xs sm:grid-cols-3">
            <div className="rounded-lg border border-border-subtle bg-canvas/50 p-2.5">
              <div className="text-[11px] font-semibold uppercase text-text-muted">Accountability</div>
              <div className="mt-1 text-text-main">Owner: {active.ownerName || 'Unassigned'}</div>
              <div className="text-text-muted">Planned by: {active.plannedByName || '—'}</div>
              <div className="text-text-muted">Approved by: {active.approvedByName || 'Pending'}</div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas/50 p-2.5">
              <div className="text-[11px] font-semibold uppercase text-text-muted">Plan vs Actual</div>
              <div className="mt-1 text-text-main">
                Planned: {formatDateWithPrecision(active.plannedStart, active.datePrecision, active.periodLabel)} →{' '}
                {formatDateWithPrecision(active.plannedEnd, active.datePrecision, active.periodLabel)}
              </div>
              {active.revisedEnd && (
                <div className="text-amber-200">Revised target: {formatDateWithPrecision(active.revisedEnd, 'exact')}</div>
              )}
              {active.actualEnd && (
                <div className="text-emerald-300">Actual completion: {formatDateWithPrecision(active.actualEnd, 'exact')}</div>
              )}
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas/50 p-2.5">
              <div className="text-[11px] font-semibold uppercase text-text-muted">Outcomes &amp; Teams</div>
              <div className="mt-1 text-text-main">
                Teams: {active.teams.length > 0 ? active.teams.join(', ') : 'None assigned'}
              </div>
              <div className="text-text-muted">Expected: {active.expectedOutcome || 'Not recorded'}</div>
              <div className="text-text-muted">Actual: {active.actualOutcome || 'Not recorded'}</div>
            </div>
          </div>

          {/* Linked activities & milestones */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
              Activities &amp; Milestones ({childItems.length})
            </h3>
            {childItems.length === 0 ? (
              <p className="mt-1.5 text-xs text-text-muted">No activities attached to this initiative yet.</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {childItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectEntry(item)}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-border-subtle bg-canvas/50 px-3 py-2 text-left text-xs hover:border-link/60"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <CheckCircle2
                        className={`size-3.5 shrink-0 ${item.status === 'completed' ? 'text-emerald-300' : 'text-text-muted'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-text-main">{item.title}</span>
                    </div>
                    <span className="shrink-0 text-[11px] text-text-muted">
                      {STATUS_LABELS[item.status] ?? item.status} · {item.ownerName || 'Unassigned'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {canEdit && (
            <form onSubmit={(e) => void saveUpdate(e)} className="space-y-2.5 border-t border-border-subtle pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Update Initiative Progress &amp; Outcome
              </h3>
              {error && <p className="text-xs text-feedback" role="alert">{error}</p>}
              <div className="grid gap-2.5 sm:grid-cols-3">
                <label className="grid gap-1 text-xs">
                  Status
                  <select className="field py-1.5 text-xs" value={status} onChange={(e) => setStatus(e.target.value as TimelineStatus)}>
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
                <label className="grid gap-1 text-xs">
                  Revised target date
                  <input type="date" className="field py-1.5 text-xs" value={revisedEnd} onChange={(e) => setRevisedEnd(e.target.value)} />
                </label>
                <label className="grid gap-1 text-xs">
                  Delay / change reason
                  <input className="field py-1.5 text-xs" placeholder="Why target changed..." value={delayReason} onChange={(e) => setDelayReason(e.target.value)} />
                </label>
              </div>
              <label className="grid gap-1 text-xs">
                Actual outcome
                <textarea className="field min-h-16 text-xs" placeholder="Document verified result..." value={actualOutcome} onChange={(e) => setActualOutcome(e.target.value)} />
              </label>
              <button type="submit" disabled={busy} className="action action-primary text-xs">
                {busy ? 'Saving…' : 'Save initiative update'}
              </button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
