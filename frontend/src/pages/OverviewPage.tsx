import React from 'react';
import {
  ArrowUpRight,
  AlertTriangle,
  Network,
  MessageSquareText,
  FileText,
  Clock,
} from 'lucide-react';
import {
  Entity,
  MemoryInsight,
  NavPage,
  Organization,
  OrganizationalEvent,
  OverviewStats,
  Relationship,
  Source,
} from '../types/memory';
import { KnowledgeGraphCanvas } from '../components/graph/KnowledgeGraphCanvas';
import { getEntityPalette } from '../utils/semantics';

interface OverviewPageProps {
  activeOrg: Organization;
  stats?: OverviewStats | null;
  entities: Entity[];
  relationships: Relationship[];
  sources: Source[];
  events: OrganizationalEvent[];
  insights: MemoryInsight[];
  onNavigate: (page: NavPage) => void;
  onInspectEntityInGraph: (entityId: string) => void;
  onOpenAskWithQuestion: (question: string) => void;
}

export function OverviewPage({
  activeOrg,
  stats,
  entities,
  relationships,
  sources,
  events,
  insights,
  onNavigate,
  onInspectEntityInGraph,
  onOpenAskWithQuestion,
}: OverviewPageProps) {
  if (activeOrg.isEmpty || entities.length === 0) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto space-y-4">
        {activeOrg.disclaimer && (
          <div
            role="note"
            className="rounded-xl bg-[#121821] border border-[#273244] px-4 py-3 text-[12.5px] text-[#B9C4D6]"
          >
            {activeOrg.disclaimer}
          </div>
        )}
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#171E29] border border-[#273244] flex items-center justify-center mx-auto text-[#648DFF]">
            <Network className="w-6 h-6" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#E7ECF4] mt-4">
            {activeOrg.name} has no indexed memory records yet
          </h2>
          <p className="text-[14px] text-[#8995A8] mt-2 max-w-md mx-auto leading-relaxed">
            PostgreSQL currently contains zero knowledge entities for this workspace. Run the source ingestion pipeline or inspect Sources once documents are loaded.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('sources')}
              className="px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors whitespace-nowrap"
            >
              View Sources
            </button>
          </div>
        </div>
      </div>
    );
  }

  const evidenceSupportedCount =
    stats?.evidenceSupportedRelationships ??
    relationships.filter(
      (r) => r.evidenceStatus === 'supported' || Boolean(r.evidenceRef)
    ).length;
  const completedSources = sources.filter((s) => s.status === 'completed').length;
  const openInsights = insights.filter((i) => i.status === 'open');
  const primaryInsight = insights[0];
  const primaryDecision = primaryInsight
    ? entities.find((e) => e.id === primaryInsight.relatedDecisionId)
    : undefined;
  const departmentCount = new Set(entities.map((e) => e.department)).size;
  const recentDecisions = entities.filter(
    (e) => e.type === 'decision' || e.type === 'recommendation' || e.type === 'implementation'
  );
  const recentEvents = events.slice(0, 4);

  const previewEntities = entities.slice(0, 10);
  const previewIds = new Set(previewEntities.map((e) => e.id));
  const previewRelationships = relationships.filter(
    (r) => previewIds.has(r.sourceId) && previewIds.has(r.targetId)
  );

  return (
    <div className="p-5 lg:p-8 max-w-[1320px] mx-auto space-y-8">
      {activeOrg.disclaimer && (
        <div
          role="note"
          className="rounded-xl bg-[#121821] border border-[#273244] px-4 py-3 text-[12.5px] text-[#B9C4D6] leading-relaxed"
        >
          {activeOrg.disclaimer}
        </div>
      )}

      {/* Welcome & Organization Context */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#273244]">
        <div className="space-y-1.5">
          <div className="text-[12.5px] text-[#8995A8]">
            {activeOrg.name} · PostgreSQL Knowledge Graph
          </div>
          <h2 className="text-[24px] lg:text-[28px] font-semibold tracking-tight text-[#E7ECF4]">
            Institutional Memory Workspace
          </h2>
          <p className="text-[14px] text-[#8995A8] max-w-2xl leading-relaxed">
            {activeOrg.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              primaryInsight
                ? onOpenAskWithQuestion(primaryInsight.title)
                : onNavigate('ask')
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#36455E] text-[13px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
          >
            <MessageSquareText className="w-4 h-4 text-[#9A83F5]" />
            Ask Memory
          </button>
          <button
            type="button"
            onClick={() => onNavigate('graph')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#648DFF] hover:bg-[#547DF0] text-[13px] font-medium text-white transition-colors whitespace-nowrap"
          >
            <Network className="w-4 h-4" />
            Explore Knowledge Graph
          </button>
        </div>
      </section>

      {/* Quiet Structural Memory Metrics Row */}
      <section
        aria-label="Organizational memory summary"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-4">
          <div className="text-[12.5px] text-[#8995A8]">Knowledge Entities</div>
          <div className="font-mono text-[26px] font-semibold text-[#E7ECF4] mt-1.5 tabular-nums">
            {entities.length}
          </div>
          <div className="text-[12px] text-[#8995A8] mt-1">
            Across {departmentCount} {departmentCount === 1 ? 'department' : 'departments'}
          </div>
        </div>
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-4">
          <div className="text-[12.5px] text-[#8995A8]">Evidence-Supported Relationships</div>
          <div className="font-mono text-[26px] font-semibold text-[#E7ECF4] mt-1.5 tabular-nums">
            {evidenceSupportedCount}
          </div>
          <div className="text-[12px] text-[#4CD6BA] mt-1">
            Of {relationships.length} recorded relationships
          </div>
        </div>
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-4">
          <div className="text-[12.5px] text-[#8995A8]">Indexed Documents</div>
          <div className="font-mono text-[26px] font-semibold text-[#E7ECF4] mt-1.5 tabular-nums">
            {completedSources}
            <span className="text-[14px] text-[#8995A8] font-normal">
              /{sources.length}
            </span>
          </div>
          <div className="text-[12px] text-[#8995A8] mt-1">
            Official HTML &amp; PDF sources
          </div>
        </div>
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-4">
          <div className="text-[12.5px] text-[#8995A8]">Memory Insights</div>
          <div className="font-mono text-[26px] font-semibold text-[#E5A93C] mt-1.5 tabular-nums">
            {openInsights.length}
          </div>
          <div className="text-[12px] text-[#8995A8] mt-1">
            Analytical syntheses open
          </div>
        </div>
      </section>

      {/* Primary Focal Row: Interactive Graph Preview + Active Memory Insight */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Interactive Organizational Graph Preview (Dominant Anchor) */}
        <div className="xl:col-span-7 rounded-xl bg-[#121821] border border-[#273244] overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[#273244] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#E7ECF4]">
                Active Knowledge Subgraph Preview
              </h3>
              <p className="text-[12px] text-[#8995A8] mt-0.5">
                Click any node to open it in the full Knowledge Graph inspector
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('graph')}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#648DFF] hover:text-[#89ABFF] whitespace-nowrap shrink-0"
            >
              Open Full Graph
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-[340px] w-full flex-1">
            <KnowledgeGraphCanvas
              entities={previewEntities}
              relationships={previewRelationships}
              selectedEntityId={null}
              selectedEdgeId={null}
              compact
              onSelectNode={(id) => onInspectEntityInGraph(id)}
            />
          </div>
        </div>

        {/* Potential Memory Insight Spotlight */}
        {primaryInsight && (
          <div className="xl:col-span-5 rounded-xl bg-[#121821] border border-[#273244] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1.5 font-medium text-[#F28289]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {primaryInsight.category}
                </span>
                <span className="font-mono text-[#8995A8] tabular-nums">
                  {primaryInsight.code}
                </span>
              </div>

              <h3 className="text-[16px] font-semibold text-[#E7ECF4] mt-3 leading-snug">
                {primaryInsight.title}
              </h3>

              <p className="text-[13.5px] text-[#A8B3C5] mt-2.5 leading-relaxed">
                {primaryInsight.summary}
              </p>

              {/* Assumption vs New Evidence Comparison */}
              <div className="mt-5 grid grid-cols-2 gap-3 pt-4 border-t border-[#273244]">
                <div className="rounded-lg bg-[#171E29] border border-[#273244] p-3">
                  <div className="text-[11.5px] text-[#8995A8]">
                    Original Assumption
                  </div>
                  <div className="font-mono text-[16px] font-semibold text-[#F0BD5E] mt-1 tabular-nums">
                    {primaryInsight.originalAssumption.value}
                  </div>
                  <div className="text-[11.5px] text-[#8995A8] mt-1">
                    {primaryInsight.originalAssumption.sourceCode} ·{' '}
                    {primaryInsight.originalAssumption.date}
                  </div>
                </div>

                <div className="rounded-lg bg-[#171E29] border border-[#273244] p-3">
                  <div className="text-[11.5px] text-[#8995A8]">
                    Observed Evidence
                  </div>
                  <div className="font-mono text-[16px] font-semibold text-[#F28289] mt-1 tabular-nums">
                    {primaryInsight.newEvidence.value}
                  </div>
                  <div className="text-[11.5px] text-[#8995A8] mt-1">
                    {primaryInsight.newEvidence.sourceCode} ·{' '}
                    {primaryInsight.newEvidence.date}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#273244] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onInspectEntityInGraph(primaryInsight.relatedDecisionId)}
                className="text-[12.5px] font-medium text-[#B3A1F8] hover:text-[#C8BCFA] transition-colors whitespace-nowrap"
              >
                Inspect {primaryDecision ? primaryDecision.name : primaryInsight.relatedDecisionId}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('insights')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
              >
                Review Insight
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Secondary Row: Recent Decisions + Recent Organizational Events & Activity Feed */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Important Decisions */}
        <div className="lg:col-span-5 rounded-xl bg-[#121821] border border-[#273244] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#273244] flex items-center justify-between">
            <h3 className="text-[14.5px] font-semibold text-[#E7ECF4]">
              Recent Decisions
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('graph')}
              className="text-[12px] text-[#8995A8] hover:text-[#E7ECF4] transition-colors"
            >
              View in Graph
            </button>
          </div>
          <div className="divide-y divide-[#273244]/70">
            {recentDecisions.map((dec) => {
              const palette = getEntityPalette(dec.type);
              return (
                <button
                  key={dec.id}
                  type="button"
                  onClick={() => onInspectEntityInGraph(dec.id)}
                  className="w-full px-5 py-4 text-left hover:bg-[#171E29]/70 transition-colors block"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: palette.hex }}
                        aria-hidden="true"
                      />
                      <span className="text-[13.5px] font-medium text-[#E7ECF4] truncate">
                        {dec.name}
                      </span>
                    </div>
                    <span className="font-mono text-[11.5px] text-[#B3A1F8] shrink-0">
                      {dec.code}
                    </span>
                  </div>
                  <p className="text-[12.5px] text-[#8995A8] mt-1.5 line-clamp-2 leading-relaxed">
                    {dec.description}
                  </p>
                  <div className="text-[11.5px] text-[#8995A8] mt-2">
                    {dec.department} · {dec.status ?? 'Recorded'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recent Organizational Events & Activity Feed */}
        <div className="lg:col-span-7 rounded-xl bg-[#121821] border border-[#273244] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#273244] flex items-center justify-between">
            <h3 className="text-[14.5px] font-semibold text-[#E7ECF4]">
              Recent Organizational Events & Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('timeline')}
              className="inline-flex items-center gap-1 text-[12px] text-[#648DFF] hover:text-[#89ABFF] transition-colors"
            >
              Full Timeline
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-[#273244]/70">
            {recentEvents.map((evt) => (
              <div
                key={evt.id}
                className="px-5 py-3.5 hover:bg-[#171E29]/50 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11.5px] text-[#8995A8]">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span className="font-mono tabular-nums">
                      {evt.displayDate} · {evt.displayTime}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{evt.department}</span>
                    {evt.evidenceCode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#4CD6BA]">
                          {evt.evidenceCode}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectEntityInGraph(evt.primaryEntityId)}
                    className="text-[13.5px] font-medium text-[#E7ECF4] hover:text-[#648DFF] text-left mt-1 transition-colors"
                  >
                    {evt.title}
                  </button>
                  <p className="text-[12.5px] text-[#8995A8] mt-1 leading-relaxed line-clamp-2">
                    {evt.summary}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onInspectEntityInGraph(evt.primaryEntityId)}
                  aria-label={`Inspect ${evt.primaryEntityId} in Knowledge Graph`}
                  className="self-start shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[11.5px] font-mono text-[#D3DCE8] transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3 h-3 text-[#8995A8]" />
                  {evt.primaryEntityId}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
