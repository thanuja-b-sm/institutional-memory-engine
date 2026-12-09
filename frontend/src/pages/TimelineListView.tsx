import { useMemo, useState } from 'react';
import { ArrowUpDown } from 'lucide-react';
import type { TimelineEntry } from '../types/timeline';
import { formatDateWithPrecision, STATUS_LABELS } from './timelineModel';

interface TimelineListViewProps {
  entries: TimelineEntry[];
  selectedId: string | null;
  onSelect: (entry: TimelineEntry) => void;
}

type SortKey = 'date' | 'title' | 'status' | 'priority' | 'owner';

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function TimelineListView({ entries, selectedId, onSelect }: TimelineListViewProps) {
  const [sortBy, setSortBy] = useState<SortKey>('date');
  const [asc, setAsc] = useState(true);

  const sorted = useMemo(() => {
    const copy = [...entries];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'date') {
        cmp = (a.displayStart || '9999').localeCompare(b.displayStart || '9999');
      } else if (sortBy === 'title') {
        cmp = a.title.localeCompare(b.title);
      } else if (sortBy === 'status') {
        cmp = a.status.localeCompare(b.status);
      } else if (sortBy === 'priority') {
        cmp = (PRIORITY_RANK[a.priority ?? 'low'] ?? 9) - (PRIORITY_RANK[b.priority ?? 'low'] ?? 9);
      } else {
        cmp = (a.ownerName || 'zzz').localeCompare(b.ownerName || 'zzz');
      }
      return asc ? cmp : -cmp;
    });
    return copy;
  }, [entries, sortBy, asc]);

  function toggleSort(key: SortKey) {
    if (sortBy === key) setAsc((prev) => !prev);
    else {
      setSortBy(key);
      setAsc(true);
    }
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border-subtle bg-surface">
      <table className="w-full min-w-[720px] border-collapse text-left text-xs">
        <thead className="border-b border-border-subtle bg-elevated/70 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
          <tr>
            <th className="px-3 py-2.5">
              <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-text-main">
                Activity / Event <ArrowUpDown className="size-3" />
              </button>
            </th>
            <th className="px-3 py-2.5">Kind</th>
            <th className="px-3 py-2.5">
              <button type="button" onClick={() => toggleSort('date')} className="inline-flex items-center gap-1 hover:text-text-main">
                Plan vs Actual <ArrowUpDown className="size-3" />
              </button>
            </th>
            <th className="px-3 py-2.5">
              <button type="button" onClick={() => toggleSort('owner')} className="inline-flex items-center gap-1 hover:text-text-main">
                Owner &amp; Team <ArrowUpDown className="size-3" />
              </button>
            </th>
            <th className="px-3 py-2.5">
              <button type="button" onClick={() => toggleSort('status')} className="inline-flex items-center gap-1 hover:text-text-main">
                Status <ArrowUpDown className="size-3" />
              </button>
            </th>
            <th className="px-3 py-2.5">
              <button type="button" onClick={() => toggleSort('priority')} className="inline-flex items-center gap-1 hover:text-text-main">
                Priority <ArrowUpDown className="size-3" />
              </button>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle/60">
          {sorted.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-4 py-8 text-center text-sm text-text-muted">
                No timeline entries match the active filters.
              </td>
            </tr>
          ) : (
            sorted.map((entry) => {
              const selected = entry.id === selectedId;
              const plannedText = formatDateWithPrecision(
                entry.plannedEnd || entry.displayStart,
                entry.datePrecision,
                entry.periodLabel,
              );
              const revisedText = entry.revisedEnd ? formatDateWithPrecision(entry.revisedEnd, entry.datePrecision) : null;
              const actualText = entry.actualEnd ? formatDateWithPrecision(entry.actualEnd, 'exact') : null;
              return (
                <tr
                  key={entry.id}
                  onClick={() => onSelect(entry)}
                  className={`cursor-pointer transition-colors ${
                    selected ? 'bg-elevated' : 'hover:bg-elevated/45'
                  }`}
                >
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-text-main">{entry.title}</div>
                    {entry.initiativeTitle && (
                      <div className="mt-0.5 text-[11px] text-text-muted">{entry.initiativeTitle}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex rounded px-1.5 py-0.5 text-[11px] ${
                        entry.side === 'history'
                          ? 'bg-amber-500/15 text-amber-200'
                          : 'bg-accent/15 text-link'
                      }`}
                    >
                      {entry.side === 'history' ? `History · ${entry.entryKind}` : entry.entryKind}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-text-main">
                    <div>{plannedText}</div>
                    {revisedText && <div className="text-[11px] text-amber-200">Revised: {revisedText}</div>}
                    {actualText && <div className="text-[11px] text-emerald-300">Actual: {actualText}</div>}
                    {entry.delayDays !== null && entry.delayDays !== undefined && entry.delayDays > 0 && (
                      <div className="text-[11px] text-rose-300">
                        {entry.isOverdue ? `Overdue +${entry.delayDays}d` : `Delayed +${entry.delayDays}d`}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="text-text-main">{entry.ownerName || 'Unassigned'}</div>
                    <div className="text-[11px] text-text-muted">{entry.teamName || entry.workstream}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="rounded bg-elevated px-1.5 py-0.5 text-[11px] text-text-main">
                        {STATUS_LABELS[entry.status] ?? entry.status}
                      </span>
                      {entry.reviewState === 'pending_review' && (
                        <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] text-purple-200">
                          AI pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 capitalize text-text-muted">{entry.priority || '—'}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
