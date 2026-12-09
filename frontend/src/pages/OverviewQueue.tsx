import { useCallback, type ReactNode } from 'react';
import { Bookmark, CheckCircle2, ChevronRight, FileText, RotateCcw, Scale, type LucideIcon } from 'lucide-react';
import { RouteLink } from '../components/common/RouteLink';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import type { MemoryInsight, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';
import { displayDate } from './DecisionReview';

const ROW_LIMIT = 3;

interface WorkItem {
  id: string;
  title: string;
  detail: string;
  href: string;
}

function dateSortKey(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

function WorkList({ items, icon: Icon, label }: { items: WorkItem[]; icon: LucideIcon; label: string }) {
  return <ul className="record-list" aria-label={label}>
    {items.map(({ id, title, detail, href }) => <li key={id}>
      <RouteLink href={href} className="record-button">
        <span className="record-icon"><Icon className="size-4" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1 break-words">
          <span className="block font-semibold">{title}</span>
          <span className="mt-1 block text-xs text-text-muted">{detail}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-link" aria-hidden="true" />
      </RouteLink>
    </li>)}
  </ul>;
}

function WorkGroup({ title, href, link, onOpen, children }: { title: string; href?: string; link?: string; onOpen?: () => void; children: ReactNode }) {
  return <section aria-label={title} className="min-w-0">
    <div className="mb-1 flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {onOpen ? <button type="button" onClick={onOpen} className="quiet-link min-h-11">{link}</button>
        : href && <RouteLink href={href} className="quiet-link min-h-11">{link}</RouteLink>}
    </div>
    {children}
  </section>;
}

export function OverviewQueue({ workspace, api, findings, sources, onSeeFindings }: {
  workspace: string;
  api: Pick<MemoryApi, 'listDecisions'>;
  findings: MemoryInsight[];
  sources: Source[];
  onSeeFindings: () => void;
}) {
  const load = useCallback(async (signal: AbortSignal) => {
    const [due, open] = await Promise.all([
      api.listDecisions(workspace, 0, signal, { review: 'due' }),
      api.listDecisions(workspace, 0, signal, { review: 'open' }),
    ]);
    const openIds = new Set(open.map(({ id }) => id));
    const dueIds = new Set(due.map(({ id }) => id));
    return [...new Map([...due, ...open].map((item) => [item.id, item])).values()]
      .slice(0, ROW_LIMIT)
      .map(({ id, title, hasOpenReview, reviewDue }) => ({
        id,
        title,
        detail: [
          (reviewDue || dueIds.has(id)) && 'Review due',
          (hasOpenReview || openIds.has(id)) && 'Open review',
        ].filter(Boolean).join(' · '),
        href: workspaceHref({ page: 'decisions', workspace, record: id }),
      }));
  }, [api, workspace]);

  const reviews = useRequest(load);
  const decisionHref = workspaceHref({ page: 'decisions', workspace });
  const documentHref = workspaceHref({ page: 'documents', workspace });
  const activeFindings = findings.filter(({ archivedAt }) => !archivedAt)
    .sort((a, b) => dateSortKey(b.detectedAt) - dateSortKey(a.detectedAt));
  const activeSources = sources.filter(({ archivedAt }) => !archivedAt)
    .sort((a, b) => dateSortKey(b.uploadedAt) - dateSortKey(a.uploadedAt));

  function findingItem(finding: MemoryInsight, detail: string): WorkItem {
    return { id: finding.id, title: finding.title, detail,
      href: workspaceHref({ page: 'overview', workspace, finding: finding.id }) };
  }

  function documentItem(source: Source, detail: string): WorkItem {
    return { id: source.id, title: source.title, detail,
      href: workspaceHref({ page: 'documents', workspace, document: source.id }) };
  }

  const attentionFindings = activeFindings.filter(({ status }) => status === 'open')
    .slice(0, ROW_LIMIT).map((finding) => findingItem(finding, 'Needs review'));
  const failedDocuments = activeSources.filter(({ status }) => status === 'failed')
    .slice(0, ROW_LIMIT).map((source) => documentItem(source, 'Processing failed'));
  const recentFindings = activeFindings.slice(0, ROW_LIMIT).map((finding) => findingItem(finding,
    `${finding.status === 'open' ? 'Needs review' : finding.status === 'reviewed' ? 'Reviewed' : 'Monitoring'} · ${displayDate(finding.detectedAt)}`));
  const recentDocuments = activeSources.slice(0, ROW_LIMIT).map((source) => documentItem(source,
    `${source.status === 'completed' ? 'Ready to search' : source.status === 'failed' ? 'Processing failed' : 'Processing'} · ${displayDate(source.uploadedAt)}`));
  const caughtUp = reviews.data && !reviews.data.length && !attentionFindings.length && !failedDocuments.length;

  return <>
    <section className="section-space" aria-labelledby="attention-title">
      <h2 id="attention-title" className="section-title">Needs attention</h2>
      {caughtUp ? <p className="mt-3 flex items-center gap-2 text-sm text-copy">
        <CheckCircle2 className="size-4 text-link" aria-hidden="true" /> You’re all caught up.
      </p> : <div className="mt-3 grid items-start gap-x-8 gap-y-4 lg:grid-cols-3">
        {!!attentionFindings.length && <WorkGroup title="Findings to review" onOpen={onSeeFindings} link="All findings">
          <WorkList items={attentionFindings} icon={Bookmark} label="Findings to review" />
        </WorkGroup>}
        {(!reviews.data || reviews.data.length > 0) && <WorkGroup title="Decision reviews" href={decisionHref} link="Decisions">
          {reviews.failed ? <div className="space-y-2">
            <p className="text-sm text-feedback" role="alert">Couldn’t load decision reviews.</p>
            <button className="action" type="button" onClick={reviews.retry}>
              <RotateCcw className="size-4" aria-hidden="true" /> Try again
            </button>
          </div> : reviews.data ? <WorkList items={reviews.data} icon={Scale} label="Decision reviews" />
            : <p className="text-sm text-copy" role="status">Loading decision reviews…</p>}
        </WorkGroup>}
        {!!failedDocuments.length && <WorkGroup title="Documents with errors" href={documentHref} link="Documents">
          <WorkList items={failedDocuments} icon={FileText} label="Documents with errors" />
        </WorkGroup>}
      </div>}
    </section>
    <section className="section-space border-t border-border-subtle pt-6" aria-labelledby="recent-title">
      <h2 id="recent-title" className="section-title">Recent workspace records</h2>
      <div className="mt-3 grid items-start gap-x-8 gap-y-4 md:grid-cols-2">
        <WorkGroup title="Recent documents" href={documentHref} link="All documents">
          {recentDocuments.length ? <WorkList items={recentDocuments} icon={FileText} label="Recent documents" />
            : <p className="text-sm text-copy">No active documents yet.</p>}
        </WorkGroup>
        <WorkGroup title="Recent findings" onOpen={onSeeFindings} link="All findings">
          {recentFindings.length ? <WorkList items={recentFindings} icon={Bookmark} label="Recent findings" />
            : <p className="text-sm text-copy">No saved findings yet.</p>}
        </WorkGroup>
      </div>
    </section>
  </>;
}
