import type { DatePrecision, ResponsibilityRole, TimelineEntry } from '../types/timeline';

export type TimelineZoom = 'month' | 'quarter' | 'year';
export type TimelineViewMode = 'visual' | 'list' | 'initiatives';

export const ROLE_LABELS: Record<ResponsibilityRole, string> = {
  planned_by: 'Planned by',
  approved_by: 'Approved by',
  accountable_owner: 'Accountable owner',
  responsible_person: 'Responsible person',
  responsible_team: 'Responsible team',
  execution_lead: 'Execution lead',
  contributor: 'Contributor',
};

export const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  planned: 'Planned',
  in_progress: 'In progress',
  at_risk: 'At risk',
  blocked: 'Blocked',
  on_hold: 'On hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
  historical_record: 'Historical event',
  reassessed: 'Reassessed event',
  approved_decision: 'Approved decision',
  draft_decision: 'Draft decision',
};

export interface PeriodBucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

export interface PeriodBounds {
  start: Date;
  end: Date;
  title: string;
  buckets: PeriodBucket[];
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getPeriodBounds(zoom: TimelineZoom, anchor: Date): PeriodBounds {
  const yr = anchor.getUTCFullYear();
  const mo = anchor.getUTCMonth();

  if (zoom === 'month') {
    const start = new Date(Date.UTC(yr, mo, 1, 0, 0, 0));
    const end = new Date(Date.UTC(yr, mo + 1, 0, 23, 59, 59));
    const daysInMonth = end.getUTCDate();
    const buckets: PeriodBucket[] = [];
    for (let d = 1; d <= daysInMonth; d += 7) {
      const bStart = new Date(Date.UTC(yr, mo, d, 0, 0, 0));
      const bEndDay = Math.min(daysInMonth, d + 6);
      const bEnd = new Date(Date.UTC(yr, mo, bEndDay, 23, 59, 59));
      buckets.push({
        key: `${yr}-${mo}-${d}`,
        label: `${d}–${bEndDay} ${MONTH_NAMES[mo]}`,
        start: bStart,
        end: bEnd,
      });
    }
    return { start, end, title: `${MONTH_NAMES[mo]} ${yr}`, buckets };
  }

  if (zoom === 'quarter') {
    const q = Math.floor(mo / 3);
    const startMonth = q * 3;
    const start = new Date(Date.UTC(yr, startMonth, 1, 0, 0, 0));
    const end = new Date(Date.UTC(yr, startMonth + 3, 0, 23, 59, 59));
    const buckets: PeriodBucket[] = [0, 1, 2].map((offset) => {
      const m = startMonth + offset;
      return {
        key: `${yr}-m-${m}`,
        label: `${MONTH_NAMES[m]} ${yr}`,
        start: new Date(Date.UTC(yr, m, 1, 0, 0, 0)),
        end: new Date(Date.UTC(yr, m + 1, 0, 23, 59, 59)),
      };
    });
    return { start, end, title: `Q${q + 1} ${yr}`, buckets };
  }

  const start = new Date(Date.UTC(yr, 0, 1, 0, 0, 0));
  const end = new Date(Date.UTC(yr, 11, 31, 23, 59, 59));
  const buckets: PeriodBucket[] = MONTH_NAMES.map((mLabel, mIdx) => ({
    key: `${yr}-${mIdx}`,
    label: mLabel,
    start: new Date(Date.UTC(yr, mIdx, 1, 0, 0, 0)),
    end: new Date(Date.UTC(yr, mIdx + 1, 0, 23, 59, 59)),
  }));
  return { start, end, title: `${yr}`, buckets };
}

export function shiftPeriod(zoom: TimelineZoom, anchor: Date, delta: number): Date {
  const yr = anchor.getUTCFullYear();
  const mo = anchor.getUTCMonth();
  if (zoom === 'month') return new Date(Date.UTC(yr, mo + delta, 15));
  if (zoom === 'quarter') return new Date(Date.UTC(yr, mo + delta * 3, 15));
  return new Date(Date.UTC(yr + delta, mo, 15));
}

export function formatDateWithPrecision(
  iso: string | null | undefined,
  precision: DatePrecision = 'exact',
  periodLabel?: string | null,
): string {
  if (!iso) return periodLabel || 'Unscheduled';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return periodLabel || iso;
  if (precision === 'unknown') return periodLabel || 'Period unknown';
  if (precision === 'year') return periodLabel || String(dt.getUTCFullYear());
  if (precision === 'month') return periodLabel || `${MONTH_NAMES[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  if (precision === 'quarter' || precision === 'approximate') {
    const q = Math.floor(dt.getUTCMonth() / 3) + 1;
    return periodLabel || `Q${q} ${dt.getUTCFullYear()}`;
  }
  const day = dt.getUTCDate();
  const mon = MONTH_NAMES[dt.getUTCMonth()];
  const yr = dt.getUTCFullYear();
  return `${day} ${mon} ${yr}`;
}

export interface TimelineBarGeometry {
  inWindow: boolean;
  unscheduled: boolean;
  isPoint: boolean;
  leftPct: number;
  widthPct: number;
  clippedLeft: boolean;
  clippedRight: boolean;
}

export function computeBarGeometry(entry: TimelineEntry, rangeStart: Date, rangeEnd: Date): TimelineBarGeometry {
  const rawStart = entry.displayStart || entry.plannedStart || entry.revisedStart || entry.actualStart;
  const rawEnd = entry.displayEnd || entry.revisedEnd || entry.plannedEnd || entry.actualEnd || rawStart;
  if (!rawStart) {
    return {
      inWindow: false,
      unscheduled: true,
      isPoint: entry.entryKind === 'milestone' || entry.side === 'history',
      leftPct: 0,
      widthPct: 0,
      clippedLeft: false,
      clippedRight: false,
    };
  }
  const sMs = new Date(rawStart).getTime();
  const eMs = Math.max(sMs, new Date(rawEnd || rawStart).getTime());
  const wStart = rangeStart.getTime();
  const wEnd = rangeEnd.getTime();
  const span = Math.max(1, wEnd - wStart);

  if (eMs < wStart || sMs > wEnd) {
    return {
      inWindow: false,
      unscheduled: false,
      isPoint: entry.entryKind === 'milestone' || entry.side === 'history' || eMs - sMs < 86_400_000,
      leftPct: 0,
      widthPct: 0,
      clippedLeft: eMs < wStart,
      clippedRight: sMs > wEnd,
    };
  }

  const clampedStart = Math.max(wStart, sMs);
  const clampedEnd = Math.min(wEnd, eMs);
  const leftPct = Math.max(0, Math.min(98, ((clampedStart - wStart) / span) * 100));
  const rawWidthPct = ((clampedEnd - clampedStart) / span) * 100;
  const isPoint =
    entry.entryKind === 'milestone' ||
    entry.entryKind === 'deadline' ||
    entry.side === 'history' ||
    eMs - sMs < 86_400_000 * 1.5;

  return {
    inWindow: true,
    unscheduled: false,
    isPoint,
    leftPct,
    widthPct: isPoint ? 0 : Math.max(2.5, Math.min(100 - leftPct, rawWidthPct)),
    clippedLeft: sMs < wStart,
    clippedRight: eMs > wEnd,
  };
}

export interface WorkstreamGroup {
  key: string;
  label: string;
  side: 'execution' | 'history';
  entries: TimelineEntry[];
}

export function groupEntriesByWorkstream(entries: TimelineEntry[]): WorkstreamGroup[] {
  const execMap = new Map<string, TimelineEntry[]>();
  const histMap = new Map<string, TimelineEntry[]>();

  for (const entry of entries) {
    const map = entry.side === 'history' ? histMap : execMap;
    const list = map.get(entry.workstream) ?? [];
    list.push(entry);
    map.set(entry.workstream, list);
  }

  const sortLane = (a: [string, TimelineEntry[]], b: [string, TimelineEntry[]]) => a[0].localeCompare(b[0]);
  const groups: WorkstreamGroup[] = [];

  for (const [label, items] of [...execMap.entries()].sort(sortLane)) {
    groups.push({ key: `exec:${label}`, label, side: 'execution', entries: items });
  }
  for (const [label, items] of [...histMap.entries()].sort(sortLane)) {
    groups.push({ key: `hist:${label}`, label, side: 'history', entries: items });
  }
  return groups;
}
