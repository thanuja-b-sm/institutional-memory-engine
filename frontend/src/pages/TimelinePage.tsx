import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  FileText,
  GitCommitHorizontal,
  Search,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import {
  Department,
  Entity,
  EventCategory,
  EvidenceReference,
  OrganizationalEvent,
  Source,
} from '../types/memory';
import { filterTimelineEvents } from '../services/memoryService';
import { getEntityPalette } from '../utils/semantics';

interface TimelinePageProps {
  events: OrganizationalEvent[];
  entities: Entity[];
  sources: Source[];
  onInspectEntityInGraph: (entityId: string) => void;
  onOpenEvidence: (ref: EvidenceReference, explicitSource?: Source) => void;
}

const CATEGORY_OPTIONS: Array<{ id: EventCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'decision', label: 'Decisions' },
  { id: 'assumption', label: 'Assumption Changes' },
  { id: 'document', label: 'Document Additions' },
  { id: 'event', label: 'Business Events' },
];

function getCategoryStyle(category: EventCategory): {
  label: string;
  color: string;
  textClass: string;
} {
  switch (category) {
    case 'decision':
      return { label: 'Decision', color: '#9A83F5', textClass: 'text-[#B3A1F8]' };
    case 'document':
      return { label: 'Document Added', color: '#2EC4A6', textClass: 'text-[#4CD6BA]' };
    case 'assumption':
      return { label: 'Assumption Shift', color: '#E55B64', textClass: 'text-[#F28289]' };
    case 'event':
    default:
      return { label: 'Business Event', color: '#E5A93C', textClass: 'text-[#F0BD5E]' };
  }
}

export function TimelinePage({
  events,
  entities,
  sources,
  onInspectEntityInGraph,
  onOpenEvidence,
}: TimelinePageProps) {
  const [category, setCategory] = useState<EventCategory | 'all'>('all');
  const [department, setDepartment] = useState<Department | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const entityMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e])),
    [entities]
  );

  const sourceByCode = useMemo(
    () => new Map(sources.map((s) => [s.code, s])),
    [sources]
  );

  const availableDepartments = useMemo(
    () =>
      Array.from(new Set(events.map((e) => e.department).filter(Boolean))).sort(),
    [events]
  );

  const visibleEvents = useMemo(
    () =>
      [...filterTimelineEvents(events, category, department, searchQuery)].sort(
        (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
      ),
    [events, category, department, searchQuery]
  );

  return (
    <div className="p-5 lg:p-8 max-w-[1160px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#273244]">
        <div>
          <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
            Organizational Memory Timeline
          </h2>
          <p className="text-[13.5px] text-[#8995A8] mt-1">
            Chronological sequence of business events, recorded decisions, indexed documents, and assumption changes.
          </p>
        </div>
        <div className="font-mono text-[12px] text-[#8995A8] tabular-nums">
          {visibleEvents.length} of {events.length} entries shown
        </div>
      </div>

      {/* Filter Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter timeline by category"
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#121821] border border-[#273244]"
        >
          {CATEGORY_OPTIONS.map((opt) => {
            const active = category === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCategory(opt.id)}
                className={`px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                    : 'text-[#8995A8] hover:text-[#E7ECF4] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <label htmlFor="timeline-dept-select" className="sr-only">
            Filter by department
          </label>
          <select
            id="timeline-dept-select"
            value={department}
            onChange={(e) => setDepartment(e.target.value as Department | 'all')}
            className="h-9 px-3 rounded-lg bg-[#121821] border border-[#273244] text-[12.5px] text-[#E7ECF4] focus:border-[#648DFF]"
          >
            <option value="all">All Units</option>
            {availableDepartments.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>

          <div className="relative flex-1 sm:w-56">
            <label htmlFor="timeline-search" className="sr-only">
              Search timeline
            </label>
            <Search
              className="w-3.5 h-3.5 text-[#8995A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="timeline-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search timeline..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#121821] border border-[#273244] text-[12.5px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF]"
            />
          </div>
        </div>
      </div>

      {/* Chronological Spine */}
      {visibleEvents.length === 0 ? (
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center">
          <p className="text-[14px] font-medium text-[#E7ECF4]">
            {events.length === 0
              ? 'No chronological events recorded in PostgreSQL yet'
              : 'No timeline events match the active filters'}
          </p>
          {events.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCategory('all');
                setDepartment('all');
                setSearchQuery('');
              }}
              className="mt-4 px-3.5 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12.5px] text-[#E7ECF4]"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="relative pl-6 sm:pl-8 space-y-4">
          {/* Vertical Spine Line */}
          <div
            aria-hidden="true"
            className="absolute left-[9px] sm:left-[13px] top-3 bottom-3 w-px bg-[#273244]"
          />

          {visibleEvents.map((evt) => {
            const cat = getCategoryStyle(evt.category);
            return (
              <article
                key={evt.id}
                className="relative rounded-xl bg-[#121821] border border-[#273244] p-5 hover:border-[#36455E] transition-colors"
              >
                {/* Node marker on timeline spine */}
                <span
                  aria-hidden="true"
                  className="absolute -left-[20px] sm:-left-[24px] top-6 w-2.5 h-2.5 rounded-full ring-4 ring-[#0D1117]"
                  style={{ backgroundColor: cat.color }}
                />

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#8995A8]">
                      <span className={`font-medium ${cat.textClass}`}>
                        {cat.label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {evt.displayDate} · {evt.displayTime}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{evt.department}</span>
                      {evt.actorName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{evt.actorName}</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-[15.5px] font-semibold text-[#E7ECF4] mt-1.5">
                      {evt.title}
                    </h3>

                    <p className="text-[13.5px] text-[#A8B3C5] mt-1.5 leading-relaxed">
                      {evt.summary}
                    </p>

                    {/* Assumption Shift Callout */}
                    {evt.assumptionShift && (
                      <div className="mt-3.5 p-3.5 rounded-lg bg-[#171E29] border border-[#273244] flex flex-col sm:flex-row sm:items-center gap-3 text-[12.5px]">
                        <div className="flex items-center gap-2 text-[#F0BD5E]">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>Previous: {evt.assumptionShift.previous}</span>
                        </div>
                        <GitCommitHorizontal
                          className="hidden sm:block w-4 h-4 text-[#6B778B] shrink-0"
                          aria-hidden="true"
                        />
                        <div className="flex items-center gap-2 text-[#F28289] font-medium">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>Observed: {evt.assumptionShift.observed}</span>
                        </div>
                      </div>
                    )}

                    {/* Related Entities */}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {[evt.primaryEntityId, ...evt.relatedEntityIds]
                        .filter((v, idx, arr) => arr.indexOf(v) === idx)
                        .map((eid) => {
                          const ent = entityMap.get(eid);
                          const palette = ent ? getEntityPalette(ent.type) : null;
                          return (
                            <button
                              key={eid}
                              type="button"
                              onClick={() => onInspectEntityInGraph(eid)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] text-[#E7ECF4] transition-colors"
                            >
                              {palette && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full"
                                  style={{ backgroundColor: palette.hex }}
                                  aria-hidden="true"
                                />
                              )}
                              <span className="font-mono text-[#89ABFF]">
                                {eid}
                              </span>
                              {ent && (
                                <span className="text-[#B9C4D6]">
                                  {ent.name}
                                </span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectEntityInGraph(evt.primaryEntityId)}
                    className="self-start shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
                  >
                    <span>Inspect in Graph</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#648DFF]" />
                  </button>
                </div>

                {evt.evidenceCode && (() => {
                  const matchedSource = sourceByCode.get(evt.evidenceCode);
                  if (!matchedSource) {
                    return (
                      <div className="mt-3 pt-3 border-t border-[#273244]/70 flex items-center gap-1.5 text-[11.5px] text-[#8995A8]">
                        <FileText className="w-3.5 h-3.5 text-[#4CD6BA]" />
                        <span>Primary source record:</span>
                        <span className="font-mono text-[#4CD6BA]">
                          {evt.evidenceCode}
                        </span>
                      </div>
                    );
                  }
                  return (
                    <div className="mt-3 pt-3 border-t border-[#273244]/70 flex items-center gap-1.5 text-[11.5px] text-[#8995A8]">
                      <FileText className="w-3.5 h-3.5 text-[#4CD6BA]" />
                      <span>Primary source record:</span>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenEvidence(
                            {
                              id: `ev-${evt.id}`,
                              sourceId: matchedSource.id,
                              documentCode: matchedSource.code,
                              documentTitle: matchedSource.title,
                              excerpt: matchedSource.rawExcerpt,
                              capturedAt: matchedSource.uploadedAt,
                            },
                            matchedSource
                          )
                        }
                        className="font-mono text-[#4CD6BA] hover:underline inline-flex items-center gap-1"
                      >
                        <span>{evt.evidenceCode}</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })()}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
