import { ArrowRight, ChevronRight, Link2 } from 'lucide-react';
import type {
  EvidenceReference,
  InsightEvidenceItem,
  MemoryInsight,
  Organization,
  Source,
} from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

interface CasePageProps {
  organization: Organization;
  findings: MemoryInsight[];
  sources: Source[];
  selectedId?: string;
  canReview: boolean;
  reviewing?: boolean;
  onReview: (id: string) => void;
  onOpenEvidence: (reference: EvidenceReference) => void;
}

function evidenceLabel(item: InsightEvidenceItem) {
  switch (item.evidenceClassification) {
    case 'formal_recommendation': return 'What was recommended';
    case 'documented_implementation': return 'What changed';
    case 'investigation_finding': return 'What investigators found';
    default: return 'Supporting record';
  }
}

export function CasePage({
  organization, findings, sources, selectedId, canReview, reviewing, onReview, onOpenEvidence,
}: CasePageProps) {
  const finding = selectedId ? findings.find(({ id }) => id === selectedId) : findings[0];
  const others = findings.filter(({ id }) => id !== finding?.id);
  const link = (id?: string) => workspaceHref({ page: 'case', workspace: organization.id, finding: id });

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pb-16 pt-8 sm:px-8 sm:pt-12">
      {finding ? (
        <>
          <article>
            <h1 className="max-w-3xl text-[clamp(1.9rem,5vw,3.25rem)] font-semibold leading-[1.12] tracking-[-0.035em]">
              {finding.title}
            </h1>
            <p className="mt-5 max-w-[64ch] text-base leading-relaxed text-[#BCC8D8] sm:text-lg">
              {finding.summary}
            </p>
            {finding.evidence?.some(({ sourceChunkId }) => sourceChunkId != null) && (
              <ol aria-label="Evidence for this finding" className="mt-8 border-y border-border-subtle">
                {finding.evidence.map((item) => {
                  const source = sources.find(({ id }) => id === item.sourceId);
                  if (!source || item.sourceChunkId == null) return null;
                  return (
                    <li key={`${item.sourceChunkId}-${item.evidenceRole}`} className="border-b border-border-subtle last:border-b-0">
                      <button
                        type="button"
                        onClick={() => onOpenEvidence({
                          id: String(item.sourceChunkId),
                          sourceId: source.id,
                          sourceChunkId: item.sourceChunkId,
                          documentTitle: source.title,
                          documentCode: source.code,
                          pageNumber: item.pageNumber,
                          pdfPage: item.pdfPage,
                          section: item.chapterSection,
                          heading: item.heading,
                          verbatim: item.verbatim,
                          excerpt: item.excerpt ?? '',
                          capturedAt: source.uploadedAt,
                        })}
                        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded px-1 py-4 text-left hover:bg-surface focus-visible:outline-offset-[-2px] sm:grid-cols-[13rem_minmax(0,1fr)_auto] sm:px-3"
                      >
                        <span className="text-sm font-semibold">{evidenceLabel(item)}</span>
                        <span className="col-start-1 row-start-2 text-sm leading-snug text-[#AAB7CA] sm:col-start-2 sm:row-start-1">
                          {source.title}{source.publicationDate && ` · ${source.publicationDate.slice(0, 4)}`}
                        </span>
                        <ChevronRight aria-hidden="true" className="col-start-2 row-span-2 row-start-1 size-4 text-[#89ABFF] sm:col-start-3 sm:row-span-1" />
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
              <a href={link(finding.id)} className="inline-flex items-center gap-2 text-[#A9C1FF] hover:underline">
                <Link2 aria-hidden="true" className="size-4" /> Finding link
              </a>
              {canReview && (
                <button
                  type="button"
                  onClick={() => onReview(finding.id)}
                  disabled={reviewing}
                  className="rounded-md border border-border-subtle px-3 py-1.5 text-sm hover:bg-elevated disabled:opacity-60"
                >
                  {finding.status === 'reviewed' ? 'Reopen review' : 'Mark as reviewed'}
                </button>
              )}
              {finding.status === 'reviewed' && (
                <span role="status" className="text-[#9DDACE]">
                  Reviewed{finding.reviewedBy && ` by ${finding.reviewedBy}`}
                </span>
              )}
            </div>
          </article>
          {others.length > 0 && (
            <section className="mt-10" aria-labelledby="other-findings">
              <h2 id="other-findings" className="text-lg font-semibold">Other findings</h2>
              <ul className="mt-3 divide-y divide-border-subtle">
                {others.map((item) => (
                  <li key={item.id}>
                    <a href={link(item.id)} className="flex items-center justify-between gap-4 rounded py-3 text-sm leading-snug text-[#BCC8D8] hover:text-white">
                      {item.title}<ArrowRight aria-hidden="true" className="size-4 shrink-0 text-[#89ABFF]" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <>
          <h1 className="text-3xl font-semibold">{selectedId ? 'Finding unavailable' : organization.name}</h1>
          <p className="mt-4 text-[#BCC8D8]">{selectedId ? 'This finding could not be found in the current workspace.' : 'There are no findings to review yet.'}</p>
          <a
            href={selectedId ? link() : workspaceHref({ page: 'documents', workspace: organization.id })}
            className="mt-5 inline-flex items-center gap-2 text-[#A9C1FF] hover:underline"
          >
            {selectedId ? 'Return to the case' : 'Open documents'} <ArrowRight aria-hidden="true" className="size-4" />
          </a>
        </>
      )}
      {organization.disclaimer && <p className="mt-10 max-w-[70ch] text-sm leading-relaxed text-[#AAB7CA]">{organization.disclaimer}</p>}
    </div>
  );
}
