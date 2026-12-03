import { ArrowRight } from 'lucide-react';
import { EvidenceList, stageLabels } from '../components/common/EvidenceList';
import { PageHeading } from '../components/common/PageHeading';
import type { EvidenceReference, InsightEvidenceItem, MemoryInsight, Organization, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

interface OverviewPageProps {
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
    default: return 'Supporting document';
  }
}

function FindingsList({ findings, workspace, selectedId }: {
  findings: MemoryInsight[];
  workspace: string;
  selectedId?: string;
}) {
  return (
    <section className="workspace-panel" aria-labelledby="workspace-findings">
      <h2 id="workspace-findings" className="section-title">Findings</h2>
      {findings.length === 0 ? (
        <p className="mt-3 text-sm text-copy">There are no saved findings to review.</p>
      ) : (
        <ul className="record-list mt-4">
          {findings.map((item) => (
            <li key={item.id}>
              <a
                href={workspaceHref({ page: 'overview', workspace, finding: item.id })}
                aria-current={item.id === selectedId ? 'true' : undefined}
                className="record-button justify-between"
              >
                <span className="min-w-0">
                  <span className="block font-semibold">{item.title}</span>
                  <span className="mt-1 block text-text-muted">
                    {item.status === 'reviewed' ? 'Reviewed' : item.status === 'monitoring' ? 'Monitoring' : 'Needs review'}
                  </span>
                </span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-link" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function OverviewPage({
  organization, findings, sources, selectedId, canReview, reviewing, onReview, onOpenEvidence,
}: OverviewPageProps) {
  const workspace = organization.id;
  const finding = selectedId ? findings.find(({ id }) => id === selectedId) : undefined;
  const hasDocuments = sources.length > 0;
  const canSearch = sources.some(({ status }) => status === 'completed');

  if (selectedId && !finding) {
    return (
      <div className="page">
        <PageHeading title="Finding unavailable">This finding could not be found in the current workspace.</PageHeading>
        <a href={workspaceHref({ page: 'overview', workspace })} className="quiet-link mt-5">Back to overview</a>
      </div>
    );
  }

  if (!finding) {
    return (
      <div className="page">
        <PageHeading title={organization.name}>
          Add your team’s documents, find the relevant passages, and review saved findings.
        </PageHeading>
        <div className="workspace-columns workspace-landing section-space">
          <section className="workspace-panel" aria-labelledby="workspace-documents">
            <h2 id="workspace-documents" className="section-title">Documents</h2>
            <p className="mt-3 text-sm leading-relaxed text-copy">
              {hasDocuments
                ? `${sources.length} ${sources.length === 1 ? 'document' : 'documents'} in this workspace.`
                : canReview ? 'Start by uploading a policy, procedure, report, or other team document.' : 'There are no documents in this workspace yet.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {canSearch && <a className="action action-primary" href={workspaceHref({ page: 'compare', workspace })}>Search documents</a>}
              <a className={`action ${canSearch ? '' : 'action-primary'}`} href={workspaceHref({ page: 'documents', workspace })}>
                {hasDocuments || !canReview ? 'Open documents' : 'Add a document'}
              </a>
            </div>
          </section>
          <FindingsList findings={findings} workspace={workspace} />
        </div>
        {organization.disclaimer && <p className="mt-8 max-w-[70ch] text-sm leading-relaxed text-text-muted">{organization.disclaimer}</p>}
      </div>
    );
  }

  const evidence = (finding.evidence ?? []).flatMap((item) => {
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
      <a href={workspaceHref({ page: 'overview', workspace })} className="quiet-link mb-4">Back to overview</a>
      <PageHeading title={finding.title}>{finding.summary}</PageHeading>
      <div className="workspace-columns workspace-detail section-space">
        <article className="min-w-0" aria-labelledby="finding-evidence">
          <h2 id="finding-evidence" className="section-title">Supporting documents</h2>
          {evidence.length > 0 ? (
            <div className="mt-4">
              <EvidenceList items={evidence} label="Evidence for this finding" onOpen={onOpenEvidence} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-copy">No passages are linked to this finding.</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {evidence.length > 0 && (
              <a className="action action-primary" href={workspaceHref({ page: 'compare', workspace, finding: finding.id })}>
                Search these documents
              </a>
            )}
            {canReview && (
              <button type="button" onClick={() => onReview(finding.id)} disabled={reviewing} className="action">
                {finding.status === 'reviewed' ? 'Reopen review' : 'Mark as reviewed'}
              </button>
            )}
            {finding.status === 'reviewed' && (
              <span role="status" className="text-sm text-[#9DDACE]">
                Reviewed{finding.reviewedBy && ` by ${finding.reviewedBy}`}
              </span>
            )}
          </div>
        </article>
        {findings.length > 1 && <FindingsList findings={findings} workspace={workspace} selectedId={finding.id} />}
      </div>
      {organization.disclaimer && <p className="mt-8 max-w-[70ch] text-sm leading-relaxed text-text-muted">{organization.disclaimer}</p>}
    </div>
  );
}
