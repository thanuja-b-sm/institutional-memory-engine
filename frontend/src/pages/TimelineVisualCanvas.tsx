import { AlertTriangle, CheckCircle2, Clock, Diamond, Flag, GitCommitHorizontal, Scale, Sparkles } from 'lucide-react';
import type { TimelineDependency, TimelineEntry } from '../types/timeline';
import {
  computeBarGeometry,
  formatDateWithPrecision,
  groupEntriesByWorkstream,
  STATUS_LABELS,
  type PeriodBounds,
} from './timelineModel';

interface TimelineVisualCanvasProps {
  entries: TimelineEntry[];
  dependencies: TimelineDependency[];
  bounds: PeriodBounds;
  selectedId: string | null;
  onSelect: (entry: TimelineEntry) => void;
}

function barClasses(entry: TimelineEntry, selected: boolean): string {
  const ring = selected ? 'ring-2 ring-link ring-offset-1 ring-offset-canvas' : '';
  if (entry.reviewState === 'pending_review') {
    return `border border-dashed border-purple-400/80 bg-purple-500/20 text-purple-100 ${ring}`;
  }
  if (entry.side === 'history') {
    if (entry.entryKind === 'incident') {
      return `border border-amber-400/75 bg-amber-500/20 text-amber-100 ${ring}`;
    }
    if (entry.entryKind === 'decision') {
      return `border border-indigo-400/75 bg-indigo-500/20 text-indigo-100 ${ring}`;
    }
    return `border border-sky-400/70 bg-sky-500/20 text-sky-100 ${ring}`;
  }
  if (entry.isOverdue || entry.status === 'blocked') {
    return `border border-rose-400/80 bg-rose-500/25 text-rose-100 ${ring}`;
  }
  if (entry.status === 'at_risk') {
    return `border border-amber-400/80 bg-amber-500/25 text-amber-100 ${ring}`;
  }
  if (entry.status === 'completed') {
    return `border border-emerald-400/75 bg-emerald-500/25 text-emerald-100 ${ring}`;
  }
  if (entry.status === 'cancelled') {
    return `border border-slate-600 bg-slate-800/50 text-text-muted line-through ${ring}`;
  }
  return `border border-accent/70 bg-accent/25 text-text-main ${ring}`;
}

function EntryMarkerIcon({ entry }: { entry: TimelineEntry }) {
  if (entry.reviewState === 'pending_review') return <Sparkles className="size-3.5 shrink-0 text-purple-300" aria-hidden="true" />;
  if (entry.entryKind === 'milestone') return <Diamond className="size-3.5 shrink-0 fill-current" aria-hidden="true" />;
  if (entry.entryKind === 'incident') return <AlertTriangle className="size-3.5 shrink-0 text-amber-300" aria-hidden="true" />;
  if (entry.entryKind === 'decision') return <Scale className="size-3.5 shrink-0 text-indigo-300" aria-hidden="true" />;
  if (entry.entryKind === 'deadline') return <Flag className="size-3.5 shrink-0 text-rose-300" aria-hidden="true" />;
  if (entry.status === 'completed') return <CheckCircle2 className="size-3.5 shrink-0 text-emerald-300" aria-hidden="true" />;
  if (entry.isOverdue) return <Clock className="size-3.5 shrink-0 text-rose-300" aria-hidden="true" />;
  return <GitCommitHorizontal className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />;
}

export function TimelineVisualCanvas({
  entries,
  dependencies,
  bounds,
  selectedId,
  onSelect,
}: TimelineVisualCanvasProps) {
  const positioned = entries.map((entry) => ({
    entry,
    geom: computeBarGeometry(entry, bounds.start, bounds.end),
  }));

  const visibleInWindow = positioned.filter((item) => item.geom.inWindow);
  const outOfWindowOrUnscheduled = positioned.filter((item) => !item.geom.inWindow);
  const groups = groupEntriesByWorkstream(visibleInWindow.map((item) => item.entry));
  const geomById = new Map(positioned.map((item) => [item.entry.id, item.geom]));

  const rowIndexMap = new Map<string, number>();
  let globalRow = 0;
  for (const g of groups) {
    for (const e of g.entries) {
      rowIndexMap.set(e.id, globalRow);
      globalRow += 1;
    }
  }

  const nowMs = Date.now();
  const wStart = bounds.start.getTime();
  const wEnd = bounds.end.getTime();
  const showToday = nowMs >= wStart && nowMs <= wEnd;
  const todayPct = showToday ? ((nowMs - wStart) / Math.max(1, wEnd - wStart)) * 100 : 0;

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-border-subtle bg-surface">
        <div className="min-w-[780px]">
          {/* Horizontal period axis header */}
          <div className="grid grid-cols-[220px_1fr] border-b border-border-subtle bg-elevated/70">
            <div className="border-r border-border-subtle px-3 py-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Workstream &amp; Item
            </div>
            <div className="relative grid" style={{ gridTemplateColumns: `repeat(${bounds.buckets.length}, minmax(0, 1fr))` }}>
              {bounds.buckets.map((bucket) => (
                <div
                  key={bucket.key}
                  className="border-r border-border-subtle/60 px-2 py-2 text-center text-xs font-medium text-text-muted last:border-r-0"
                >
                  {bucket.label}
                </div>
              ))}
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-text-muted">
              No dated entries fall within <span className="font-medium text-text-main">{bounds.title}</span>.
              Use Prev / Next / Year navigation or review unscheduled items below.
            </div>
          ) : (
            <div className="relative divide-y divide-border-subtle/70">
              {groups.map((group) => (
                <div key={group.key}>
                  <div className="grid grid-cols-[220px_1fr] bg-elevated/40 px-3 py-1.5">
                    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                      <span>{group.label}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          group.side === 'history'
                            ? 'bg-amber-500/15 text-amber-200'
                            : 'bg-accent/15 text-link'
                        }`}
                      >
                        {group.side === 'history' ? 'History' : 'Plan'}
                      </span>
                    </div>
                    <div />
                  </div>

                  {group.entries.map((entry) => {
                    const g = geomById.get(entry.id)!;
                    const selected = entry.id === selectedId;
                    const rowDeps = dependencies.filter(
                      (d) => d.sourceItemId === entry.id || d.targetItemId === entry.id,
                    );
                    const dateLabel = formatDateWithPrecision(
                      entry.revisedEnd || entry.plannedEnd || entry.displayStart,
                      entry.datePrecision,
                      entry.periodLabel,
                    );
                    return (
                      <div
                        key={entry.id}
                        className={`grid grid-cols-[220px_1fr] items-center border-t border-border-subtle/40 transition-colors ${
                          selected ? 'bg-elevated/80' : 'hover:bg-elevated/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelect(entry)}
                          className="flex min-w-0 flex-col items-start gap-0.5 border-r border-border-subtle/70 px-3 py-2 text-left"
                        >
                          <div className="flex w-full items-center gap-1.5">
                            <EntryMarkerIcon entry={entry} />
                            <span className="truncate text-xs font-medium text-text-main">{entry.title}</span>
                          </div>
                          <div className="flex w-full items-center justify-between gap-2 text-[11px] text-text-muted">
                            <span className="truncate">{entry.ownerName || entry.entryKind}</span>
                            {rowDeps.length > 0 && (
                              <span className="shrink-0 rounded bg-elevated px-1 text-[10px] text-link">
                                {rowDeps.length} link{rowDeps.length === 1 ? '' : 's'}
                              </span>
                            )}
                          </div>
                        </button>

                        <div className="relative h-11 overflow-hidden px-1">
                          {/* Grid lines */}
                          <div
                            className="pointer-events-none absolute inset-0 grid"
                            style={{ gridTemplateColumns: `repeat(${bounds.buckets.length}, minmax(0, 1fr))` }}
                          >
                            {bounds.buckets.map((b) => (
                              <div key={b.key} className="border-r border-border-subtle/30 last:border-r-0" />
                            ))}
                          </div>
                          {showToday && (
                            <div
                              className="pointer-events-none absolute inset-y-0 z-0 w-px bg-link/50"
                              style={{ left: `${todayPct}%` }}
                              title="Today"
                            />
                          )}

                          {g.isPoint ? (
                            <button
                              type="button"
                              onClick={() => onSelect(entry)}
                              style={{ left: `calc(${g.leftPct}% - 10px)` }}
                              title={`${entry.title} (${dateLabel}) · ${STATUS_LABELS[entry.status] ?? entry.status}`}
                              className="group absolute top-1/2 z-10 flex -translate-y-1/2 items-center gap-1.5"
                            >
                              <span
                                className={`flex size-5 items-center justify-center rounded-sm transition-transform group-hover:scale-110 ${
                                  entry.entryKind === 'milestone' || entry.entryKind === 'deadline' ? 'rotate-45' : 'rounded-full'
                                } ${barClasses(entry, selected)}`}
                              >
                                <span className={entry.entryKind === 'milestone' || entry.entryKind === 'deadline' ? '-rotate-45' : ''}>
                                  <EntryMarkerIcon entry={entry} />
                                </span>
                              </span>
                              <span className="max-w-[180px] truncate rounded bg-canvas/85 px-1.5 py-0.5 text-[11px] text-text-main shadow-sm">
                                {dateLabel}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelect(entry)}
                              style={{ left: `${g.leftPct}%`, width: `${g.widthPct}%` }}
                              title={`${entry.title} · ${STATUS_LABELS[entry.status] ?? entry.status}`}
                              className={`absolute top-1/2 z-10 flex h-6 -translate-y-1/2 items-center gap-1.5 overflow-hidden rounded-full px-2 text-[11px] font-medium transition-opacity ${barClasses(
                                entry,
                                selected,
                              )}`}
                            >
                              <EntryMarkerIcon entry={entry} />
                              <span className="truncate">{entry.title}</span>
                              {entry.isOverdue && (
                                <span className="ml-auto shrink-0 rounded bg-rose-950/80 px-1 text-[10px] text-rose-200">
                                  +{entry.delayDays}d
                                </span>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-full border border-accent/70 bg-accent/25" /> Planned / In progress
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rotate-45 border border-accent/70 bg-accent/25" /> Milestone
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-full border border-emerald-400/75 bg-emerald-500/25" /> Completed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-full border border-rose-400/80 bg-rose-500/25" /> Overdue / Blocked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-6 rounded-full border border-dashed border-purple-400/80 bg-purple-500/20" /> AI suggestion (Pending review)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-full border border-amber-400/75 bg-amber-500/20" /> Historical incident / decision / finding
        </span>
      </div>

      {/* Entries outside current time window or with unknown date */}
      {outOfWindowOrUnscheduled.length > 0 && (
        <section className="rounded-xl border border-border-subtle bg-surface/70 p-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
            Outside {bounds.title} or Unscheduled ({outOfWindowOrUnscheduled.length})
          </h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {outOfWindowOrUnscheduled.slice(0, 12).map(({ entry }) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => onSelect(entry)}
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                  entry.id === selectedId
                    ? 'border-link bg-elevated'
                    : 'border-border-subtle bg-canvas/50 hover:border-link/50'
                }`}
              >
                <EntryMarkerIcon entry={entry} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-text-main">{entry.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-text-muted">
                    {formatDateWithPrecision(entry.displayStart, entry.datePrecision, entry.periodLabel)} ·{' '}
                    {STATUS_LABELS[entry.status] ?? entry.status}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
