import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  GitBranch,
  Network,
  RotateCcw,
} from 'lucide-react';
import {
  EvidenceReference,
  InsightStatus,
  MemoryInsight,
  Source,
} from '../types/memory';
import { EVIDENCE_CLASSIFICATION_LABELS } from '../utils/semantics';

interface InsightsPageProps {
  insights: MemoryInsight[];
  sources: Source[];
  onToggleReviewed: (insightId: string) => void;
  onInspectEntityInGraph: (entityId: string) => void;
  onOpenEvidence: (ref: EvidenceReference, source?: Source) => void;
}

function extractPageNumber(pageRef?: string): number | undefined {
  if (!pageRef) return undefined;
  const match = pageRef.match(/\bpage\s+(\d+)\b/i);
  return match ? Number(match[1]) : undefined;
}

export function InsightsPage({
  insights,
  sources,
  onToggleReviewed,
  onInspectEntityInGraph,
  onOpenEvidence,
}: InsightsPageProps) {
  const [filter, setFilter] = useState<'all' | InsightStatus>('all');

  const sourceMap = useMemo(
    () => new Map(sources.map((s) => [s.id, s])),
    [sources]
  );

  const visibleInsights = useMemo(() => {
    if (filter === 'all') return insights;
    return insights.filter((i) => i.status === filter);
  }, [insights, filter]);

  return (
    <div className="p-5 lg:p-8 max-w-[1180px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#273244]">
        <div>
          <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
            Memory Intelligence & Assumption Drift
          </h2>
          <p className="text-[13.5px] text-[#8995A8] mt-1 max-w-2xl">
            Surfaces places where newly indexed organizational evidence diverges from assumptions used in earlier decisions—supporting human review without assuming prior decisions were wrong.
          </p>
        </div>

        <div
          role="group"
          aria-label="Filter insights by review status"
          className="flex items-center gap-1 p-1 rounded-lg bg-[#121821] border border-[#273244] shrink-0"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'open', label: 'Needs Review' },
              { id: 'monitoring', label: 'Monitoring' },
              { id: 'reviewed', label: 'Reviewed' },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                    : 'text-[#8995A8] hover:text-[#E7ECF4] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {insights.length === 0 ? (
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center space-y-2">
          <p className="text-[15px] font-medium text-[#E7ECF4]">
            No analytical insights recorded yet
          </p>
          <p className="text-[13px] text-[#8995A8] max-w-md mx-auto">
            Insights highlight documented divergences or assumption drift once source evidence and entity relationships are indexed.
          </p>
        </div>
      ) : visibleInsights.length === 0 ? (
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center">
          <p className="text-[14px] font-medium text-[#E7ECF4]">
            No insights in this status bucket
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="mt-4 px-3.5 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12.5px] text-[#E7ECF4]"
          >
            Show All Insights
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {visibleInsights.map((insight) => {
            const isReviewed = insight.status === 'reviewed';
            const primaryEvidence = insight.evidence?.[0];
            const primaryEvidenceSource =
              sources.find((s) => s.id === primaryEvidence?.sourceId) ??
              sources.find((s) => s.code === insight.newEvidence.sourceCode) ??
              sourceMap.get(insight.supportingSourceIds[0]);
            const classificationLabel =
              EVIDENCE_CLASSIFICATION_LABELS[
                insight.evidenceClassification ?? 'analyst_synthesis'
              ];

            return (
              <article
                key={insight.id}
                className="rounded-xl bg-[#121821] border border-[#273244] overflow-hidden"
              >
                <div className="p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <div className="flex items-center gap-2">
                      {isReviewed ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#4CD6BA]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Reviewed
                        </span>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            insight.severity === 'high'
                              ? 'text-[#F28289]'
                              : 'text-[#F0BD5E]'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {insight.category}
                        </span>
                      )}
                      <span className="text-[#4B586E]" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[#8995A8]">
                        {insight.code}
                      </span>
                      <span className="text-[#4B586E]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-[#8995A8]">
                        {insight.department}
                      </span>
                      <span className="text-[#4B586E]" aria-hidden="true">
                        ·
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#171E29] border border-[#273244] text-[11px] font-medium text-[#89ABFF]">
                        {classificationLabel}
                      </span>
                    </div>

                    <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                      Detected {insight.detectedAt}
                    </span>
                  </div>

                  <h3 className="text-[18px] font-semibold text-[#E7ECF4] leading-snug">
                    {insight.title}
                  </h3>

                  <p className="text-[14px] text-[#C5D0E0] leading-relaxed">
                    {insight.summary}
                  </p>
                </div>

                <div className="px-6 pb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-lg bg-[#171E29] border border-[#273244] p-4">
                    <div className="text-[12px] text-[#8995A8]">
                      {insight.originalAssumption.label}
                    </div>
                    <div className="font-mono text-[22px] font-semibold text-[#F0BD5E] mt-1.5 tabular-nums">
                      {insight.originalAssumption.value}
                    </div>
                    <div className="text-[12px] text-[#8995A8] mt-2">
                      Source:{' '}
                      <span className="font-mono text-[#E7ECF4]">
                        {insight.originalAssumption.sourceCode}
                      </span>{' '}
                      · {insight.originalAssumption.date}
                      {insight.originalAssumption.pageRef
                        ? ` · ${insight.originalAssumption.pageRef}`
                        : ''}
                    </div>
                  </div>

                  <div className="rounded-lg bg-[#171E29] border border-[#273244] p-4">
                    <div className="text-[12px] text-[#8995A8]">
                      {insight.newEvidence.label}
                    </div>
                    <div className="font-mono text-[22px] font-semibold text-[#F28289] mt-1.5 tabular-nums">
                      {insight.newEvidence.value}
                    </div>
                    <div className="text-[12px] text-[#8995A8] mt-2">
                      Source:{' '}
                      <span className="font-mono text-[#E7ECF4]">
                        {insight.newEvidence.sourceCode}
                      </span>{' '}
                      · {insight.newEvidence.date}
                      {insight.newEvidence.pageRef
                        ? ` · ${insight.newEvidence.pageRef}`
                        : ''}
                    </div>
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#0D1117]/60 border-t border-[#273244] space-y-3">
                  <div>
                    <div className="text-[12px] font-medium text-[#8995A8] mb-1">
                      Why Review May Be Warranted
                    </div>
                    <p className="text-[13.5px] text-[#B9C4D6] leading-relaxed">
                      {insight.reasoning}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-[#8995A8] pt-1">
                    <span className="inline-flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5 text-[#9A83F5]" />
                      Related decision:{' '}
                      <button
                        type="button"
                        onClick={() =>
                          onInspectEntityInGraph(insight.relatedDecisionId)
                        }
                        className="font-mono text-[#B3A1F8] hover:underline"
                      >
                        {insight.relatedDecisionId}
                      </button>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-[#4CD6BA]" />
                      Supporting sources:{' '}
                      <span className="font-mono text-[#E7ECF4]">
                        {insight.originalAssumption.sourceCode}
                      </span>{' '}
                      &amp;{' '}
                      <span className="font-mono text-[#E7ECF4]">
                        {insight.newEvidence.sourceCode}
                      </span>
                    </span>
                    {isReviewed && insight.reviewedBy && (
                      <span className="text-[#4CD6BA]">
                        Reviewed by {insight.reviewedBy} ({insight.reviewedAt})
                      </span>
                    )}
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#121821] border-t border-[#273244] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onInspectEntityInGraph(insight.relatedDecisionId)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#9A83F5] text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
                    >
                      View decision
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#9A83F5]" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onOpenEvidence(
                          {
                            id: `ev-${insight.id}`,
                            sourceId:
                              primaryEvidence?.sourceId ??
                              primaryEvidenceSource?.id ??
                              insight.supportingSourceIds[0] ??
                              '',
                            sourceChunkId: primaryEvidence?.sourceChunkId,
                            documentCode:
                              primaryEvidenceSource?.code ??
                              insight.newEvidence.sourceCode,
                            documentTitle:
                              primaryEvidenceSource?.title ??
                              insight.newEvidence.sourceTitle,
                            pageNumber:
                              primaryEvidence?.pageNumber ??
                              extractPageNumber(insight.newEvidence.pageRef),
                            section:
                              primaryEvidence?.chapterSection ??
                              insight.newEvidence.pageRef,
                            heading: primaryEvidence?.heading,
                            evidenceClassification:
                              primaryEvidence?.evidenceClassification,
                            excerpt:
                              primaryEvidence?.excerpt ??
                              primaryEvidenceSource?.rawExcerpt ??
                              insight.summary,
                            capturedAt: insight.newEvidence.date,
                          },
                          primaryEvidenceSource
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#2EC4A6] text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#4CD6BA]" />
                      View evidence
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onInspectEntityInGraph(
                          insight.affectedEntityIds[0] ??
                            insight.relatedDecisionId
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
                    >
                      <Network className="w-3.5 h-3.5 text-[#648DFF]" />
                      Open graph
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleReviewed(insight.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                      isReviewed
                        ? 'bg-[#171E29] border border-[#273244] text-[#8995A8] hover:text-[#E7ECF4]'
                        : 'bg-[#648DFF] hover:bg-[#547DF0] text-white'
                    }`}
                  >
                    {isReviewed ? (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen for review
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark as reviewed
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
