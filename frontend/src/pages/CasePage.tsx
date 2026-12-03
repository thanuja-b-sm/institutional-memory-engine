import { ArrowRight, Link2 } from 'lucide-react';
import { EvidenceList, stageLabels } from '../components/common/EvidenceList';
import { PageHeading } from '../components/common/PageHeading';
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
    case 'formal_recommendation': return stageLabels.recommended;
    case 'documented_implementation': return stageLabels.implemented;
    case 'investigation_finding': return stageLabels.later_finding;
    default: return 'Supporting record';
  }
}

export function CasePage({
  organization, findings, sources, selectedId, canReview, reviewing, onReview, onOpenEvidence,
}: CasePageProps) {
  const finding = selectedId ? findings.find(({ id }) => id === selectedId) : findings[0];
  const others = findings.filter(({ id }) => id !== finding?.id);
  const link = (id?: string) => workspaceHref({ page: 'case', workspace: organization.id, finding: id });

  const evidence = (finding?.evidence ?? []).flatMap((item) => {
    const source = sources.find(({ id }) => id === item.sourceId);
    if (!source || item.sourceChunkId == null) return [];
    return [{
      label: evidenceLabel(item),
      reference: {
        id: `${item.sourceChunkId}-${item.evidenceRole}`,
        sourceId: source.id,
        sourceChunkId: item.sourceChunkId,
        documentTitle: source.title,
        documentCode: source.code,
        publicationDate: source.publicationDate,
        pageNumber: item.pageNumber,
        pdfPage: item.pdfPage,
        section: item.chapterSection,
        heading: item.heading,
        verbatim: item.verbatim,
        excerpt: item.excerpt ?? '',
        capturedAt: source.uploadedAt,
      },
    }];
  });

  return (
    <div className="page">
      {finding ? (
        <>
          <article>
            <PageHeading title={finding.title}>{finding.summary}</PageHeading>
            {evidence.length > 0 && <div className="section-space">
              <EvidenceList items={evidence} label="Evidence for this finding" onOpen={onOpenEvidence} />
            </div>}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
              <a className="action action-primary" href={workspaceHref({ page: 'compare', workspace: organization.id, finding: finding.id })}>
                Compare records
              </a>
              <a href={link(finding.id)} className="quiet-link">
                <Link2 aria-hidden="true" className="size-4" /> Finding link
              </a>
              {canReview && (
                <button
                  type="button"
                  onClick={() => onReview(finding.id)}
                  disabled={reviewing}
                  className="action"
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
            <section className="section-space" aria-labelledby="other-findings">
              <h2 id="other-findings" className="section-title">Other findings</h2>
              <ul className="record-list mt-3">
                {others.map((item) => (
                  <li key={item.id}>
                    <a href={link(item.id)} className="record-button justify-between text-copy">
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
          <PageHeading title={selectedId ? 'Finding unavailable' : organization.name} />
          <p className="mt-4 text-copy">{selectedId ? 'This finding could not be found in the current workspace.' : 'There are no findings to review yet.'}</p>
          <a
            href={selectedId ? link() : workspaceHref({ page: 'documents', workspace: organization.id })}
            className="mt-5 inline-flex items-center gap-2 text-link hover:underline"
          >
            {selectedId ? 'Return to the case' : 'Open documents'} <ArrowRight aria-hidden="true" className="size-4" />
          </a>
        </>
      )}
      {organization.disclaimer && <p className="mt-10 max-w-[70ch] text-sm leading-relaxed text-text-muted">{organization.disclaimer}</p>}
    </div>
  );
}
