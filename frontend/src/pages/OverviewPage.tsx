import { RouteLink, type FollowRoute } from '../components/common/RouteLink';
import { useId, useRef, useState } from 'react';
import { FindingEditor } from '../components/common/FindingEditor';
import { ArrowLeft, BookmarkPlus, ChevronRight, FilePlus2, MessageCircle, TriangleAlert } from 'lucide-react';
import type { MemoryApi } from '../services/api/MemoryApi';
import { OverviewQueue } from './OverviewQueue';
import { EvidenceList } from '../components/common/EvidenceList';
import { PageHeading } from '../components/common/PageHeading';
import type { FindingWrite, InsightEvidenceItem, MemoryInsight, Organization, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

interface OverviewPageProps {
  api: Pick<MemoryApi, 'listDecisions'>;
  organization: Organization;
  findings: MemoryInsight[];
  sources: Source[];
  selectedId?: string;
  canReview: boolean;
  reviewing?: boolean;
  onReview: (id: string) => void;
  onSaveFinding?: (input: FindingWrite, id?: string) => Promise<void>;
  onArchiveFinding?: (id: string, archived: boolean) => Promise<void>;
  onOpenEvidence: FollowRoute;
}

function evidenceLabel(item: InsightEvidenceItem) {
  switch (item.evidenceClassification) {
    case 'formal_recommendation': return 'Recommendation';
    case 'documented_implementation': return 'Implementation';
    case 'investigation_finding': return 'Investigation finding';
    default: return 'Supporting document';
  }
}

function FindingsList({ findings, workspace, selectedId }: {
  findings: MemoryInsight[];
  workspace: string;
  selectedId?: string;
}) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="section-title">Findings</h2>
      {findings.length === 0 ? (
        <p className="mt-3 text-sm text-copy">There are no saved findings to review.</p>
      ) : (
        <ul className="record-list mt-4">
          {findings.map((item) => (
            <li key={item.id}>
              <RouteLink
                href={workspaceHref({ page: 'overview', workspace, finding: item.id })}
                aria-current={item.id === selectedId ? 'true' : undefined}
                className="record-button justify-between"
              >
                <span className="min-w-0">
                  <span className="block font-semibold">{item.title}</span>
                  <span className="mt-1 block text-text-muted">
                    {item.archivedAt ? 'Archived' : item.status === 'reviewed' ? 'Reviewed' : item.status === 'monitoring' ? 'Monitoring' : 'Needs review'}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-link" />
              </RouteLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function OverviewPage({
  api, organization, findings, sources, selectedId, canReview, reviewing, onReview, onOpenEvidence, onSaveFinding, onArchiveFinding,
}: OverviewPageProps) {
  const workspace = organization.id;
  const finding = selectedId ? findings.find(({ id }) => id === selectedId) : undefined;
  const activeSources = sources.filter(({ archivedAt }) => !archivedAt);
  const visibleFindings = findings.filter(({ archivedAt }) => !archivedAt);
  const archivedFindings = findings.filter(({ archivedAt }) => archivedAt);
  const savedFindingsHeading = useRef<HTMLHeadingElement>(null);
  const [findingListsOpen, setFindingListsOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [working, setWorking] = useState(false);
  async function changeArchive(item: MemoryInsight) {
    if (!onArchiveFinding || working) return;
    setArchiveError('');
    setWorking(true);
    try {
      await onArchiveFinding(item.id, !item.archivedAt);
    } catch {
      setArchiveError('Couldn’t update this finding. Try again.');
    } finally {
      setWorking(false);
    }
  }

  if (selectedId && !finding) {
    return (
      <div className="page">
        <PageHeading title="Finding unavailable">This finding could not be found in the current workspace.</PageHeading>
        <RouteLink href={workspaceHref({ page: 'overview', workspace })} className="quiet-link mt-5">Back to overview</RouteLink>
      </div>
    );
  }

  if (!finding) {
    return (
      <div className="page">
        <PageHeading title={organization.name} actions={
          <RouteLink href={workspaceHref({ page: 'ask', workspace })} className="action action-primary">
            <MessageCircle className="size-4" aria-hidden="true" /> Ask Memory
          </RouteLink>
        } />
        {onSaveFinding && <div className="mt-4 flex flex-wrap gap-2">
          <RouteLink href={workspaceHref({ page: 'documents', workspace, intake: 'files' })} className="action">
            <FilePlus2 className="size-4" aria-hidden="true" /> Add evidence
          </RouteLink>
          <button type="button" className="action" onClick={() => setWriting(true)}>
            <BookmarkPlus className="size-4" aria-hidden="true" /> New finding
          </button>
          <RouteLink href={workspaceHref({ page: 'decisions', workspace, records: 'incidents', create: true })} className="action">
            <TriangleAlert className="size-4" aria-hidden="true" /> Log incident
          </RouteLink>
        </div>}
        {!activeSources.length && !visibleFindings.length && <p className="mt-5 max-w-prose text-sm text-copy">
          {onSaveFinding ? 'Add evidence to make it searchable and available to cite.'
            : 'Open Documents to check what your team has shared.'}
          {!onSaveFinding && <> <RouteLink href={workspaceHref({ page: 'documents', workspace })} className="quiet-link">Open documents</RouteLink></>}
        </p>}
        <OverviewQueue workspace={workspace} api={api} findings={findings} sources={sources} onSeeFindings={() => {
          setFindingListsOpen(true);
          savedFindingsHeading.current?.focus();
        }} />
        <section className="section-space border-t border-border-subtle pt-6" aria-label="Saved findings">
          <h2 className="section-title" id="saved-findings" ref={savedFindingsHeading} tabIndex={-1}>Saved findings</h2>
          <details className="mt-3" open={findingListsOpen} onToggle={(event) => setFindingListsOpen(event.currentTarget.open)}>
            <summary className="quiet-link min-h-11 cursor-pointer">Active findings ({visibleFindings.length})</summary>
            <FindingsList findings={visibleFindings} workspace={workspace} />
          </details>
          {archivedFindings.length > 0 && <details className="mt-2">
            <summary className="quiet-link min-h-11 cursor-pointer">Archived findings ({archivedFindings.length})</summary>
            <FindingsList findings={archivedFindings} workspace={workspace} />
          </details>}
        </section>
        {writing && onSaveFinding && (
          <FindingEditor onSave={onSaveFinding} onClose={() => setWriting(false)} />
        )}
        {organization.disclaimer && <p className="mt-8 max-w-[70ch] text-sm leading-relaxed text-text-muted">{organization.disclaimer}</p>}
      </div>
    );
  }

  const evidence = (finding.evidence ?? []).flatMap((item, index) => {
    const source = sources.find(({ id }) => id === item.sourceId);
    if (!source) return [];
    return [{
      label: evidenceLabel(item),
      reference: {
        id: String(item.id ?? index),
        sourceId: source.id,
        sourceChunkId: item.sourceChunkId,
        documentTitle: source.title,
        documentCode: source.code,
        publicationDate: source.publicationDate,
        pageNumber: item.pageNumber,
        locator: item.locator,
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
      <RouteLink href={workspaceHref({ page: 'overview', workspace })} className="quiet-link mb-4 min-h-11"><ArrowLeft className="size-4" aria-hidden="true" /> Back to overview</RouteLink>
      <PageHeading title={finding.title}>{finding.summary}</PageHeading>
      <div className="workspace-columns workspace-detail section-space">
        <article className="min-w-0" aria-labelledby="finding-evidence">
          <h2 id="finding-evidence" className="section-title">Supporting documents</h2>
          {evidence.length > 0 ? (
            <div className="mt-4">
              <EvidenceList items={evidence} label="Evidence for this finding" workspace={workspace} follow={onOpenEvidence} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-copy">No passages are linked to this finding.</p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {evidence.length > 0 && (
              <RouteLink className="action action-primary" href={workspaceHref({ page: 'search', workspace, finding: finding.id })}>
                Search these documents
              </RouteLink>
            )}
            {canReview && !finding.archivedAt && (
              <button type="button" onClick={() => onReview(finding.id)} disabled={reviewing} className="action">
                {finding.status === 'reviewed' ? 'Reopen review' : 'Mark as reviewed'}
              </button>
            )}
            {onSaveFinding && !finding.archivedAt && (
              <button type="button" className="action" onClick={() => setWriting(true)}>Edit finding</button>
            )}
            {onArchiveFinding && (
              <button type="button" className={`action ${finding.archivedAt ? '' : 'action-danger'}`} disabled={working}
                onClick={() => void changeArchive(finding)}>
                {finding.archivedAt ? 'Restore finding' : 'Archive finding'}
              </button>
            )}
            {finding.archivedAt && <span role="status" className="text-sm text-copy">Archived</span>}
            {finding.status === 'reviewed' && (
              <span role="status" className="text-sm text-[#9DDACE]">
                Reviewed{finding.reviewedBy && ` by ${finding.reviewedBy}`}
              </span>
            )}
          </div>
          {archiveError && <p role="alert" className="mt-3 text-sm text-feedback">{archiveError}</p>}
        </article>
        {visibleFindings.length > 1 && <FindingsList findings={visibleFindings} workspace={workspace} selectedId={finding.id} />}
      </div>
      {writing && onSaveFinding && (
        <FindingEditor editing title={finding.title} summary={finding.summary}
          passages={Array.from(new Map(evidence.flatMap(({ reference }) => reference.sourceChunkId != null ? [[
            reference.sourceChunkId,
            { id: reference.sourceChunkId, label: reference.documentTitle, excerpt: reference.excerpt },
          ] as const] : [])).values())}
          onSave={(input) => onSaveFinding(input, finding.id)} onClose={() => setWriting(false)} />
      )}
      {organization.disclaimer && <p className="mt-8 max-w-[70ch] text-sm leading-relaxed text-text-muted">{organization.disclaimer}</p>}
    </div>
  );
}
