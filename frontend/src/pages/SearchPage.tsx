import { locatorLabel } from '../utils/evidenceDisplay';
import { RouteLink, type FollowRoute } from '../components/common/RouteLink';
import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Database, RotateCcw } from 'lucide-react';
import { DOCUMENT_LIMIT, QueryComposer, QueryTurn, ScopePicker } from '../components/common/QueryComposer';
import { FindingEditor } from '../components/common/FindingEditor';
import { EvidenceList } from '../components/common/EvidenceList';
import { PageHeading } from '../components/common/PageHeading';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { EvidenceSearchResult, FindingWrite, MemoryInsight, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

interface SearchPageProps {
  workspace: string;
  finding?: MemoryInsight;
  documentId?: string;
  sources: Source[];
  api: Pick<MemoryApi, 'searchEvidence'>;
  onOpenEvidence: FollowRoute;
  onSaveFinding?: (input: FindingWrite) => Promise<void>;
}

export function SearchPage({ workspace, finding, documentId, sources, api, onOpenEvidence, onSaveFinding }: SearchPageProps) {
  const available = sources.filter(({ status, archivedAt }) => status === 'completed' && !archivedAt);
  const [question, setQuestion] = useState(finding?.title ?? '');
  const [sourceIds, setSourceIds] = useState(() => {
    if (documentId && available.some(({ id }) => id === documentId)) return [documentId];
    const cited = new Set(finding?.evidence?.map(({ sourceId }) => sourceId));
    return available.filter(({ id }) => cited.has(id) || (!finding && available.length === 1))
      .map(({ id }) => id).slice(0, DOCUMENT_LIMIT);
  });
  const eligibleIds = sourceIds.filter((id) => available.some((source) => source.id === id));
  const [submitted, setSubmitted] = useState('');
  const [result, setResult] = useState<EvidenceSearchResult>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const request = useRef<AbortController>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    resultHeading.current?.focus({ preventScroll: true });
    resultHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  async function run() {
    if (request.current || !eligibleIds.length || question.trim().length < 3) return;
    const controller = new AbortController();
    request.current = controller;
    const text = question.trim();
    setSubmitted(text);
    setResult(undefined);
    setPending(true);
    setError('');
    try {
      const response = await api.searchEvidence({
        organizationId: workspace, question: text, sourceIds: eligibleIds,
      }, controller.signal);
      if (!controller.signal.aborted) setResult(response);
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t find passages. Try again.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
      request.current = null;
    }
  }

  return (
    <div className="page">
      <PageHeading title="Search documents">Find passages across the documents you choose.</PageHeading>
      <div className="reading-column section-space">
        <QueryComposer mode="search" value={question} onChange={setQuestion} onRun={() => void run()}
          ready={eligibleIds.length > 0 && question.trim().length >= 3} busy={pending}
          guidance={!available.length ? undefined : !eligibleIds.length ? 'Choose up to eight documents to search.' :
            question.trim().length > 0 && question.trim().length < 3 ? 'Enter at least three characters.' : undefined}
          scope={<ScopePicker sources={available} selected={eligibleIds} onSelect={setSourceIds} disabled={pending || !available.length}
            summary={eligibleIds.length ? `Documents · ${eligibleIds.length} selected` : 'Choose documents'} />} />
        {available.length === 0 && (
          <div className="workspace-panel mt-5">
            <Database className="mb-3 size-5 text-link" aria-hidden="true" />
            <h2 className="section-title">No searchable documents yet</h2>
            <p className="my-3 text-sm text-copy">Documents appear here when processing is complete.</p>
            <RouteLink href={workspaceHref({ page: 'documents', workspace })} className="action">Open documents</RouteLink>
          </div>
        )}
        {submitted && <QueryTurn question={submitted}>
          {pending && <p className="text-sm text-copy" role="status">Searching the selected documents…</p>}
          {error && <div className="space-y-2">
            <p className="text-sm text-feedback" role="alert">{error}</p>
            <button type="button" className="action" disabled={!eligibleIds.length || question.trim().length < 3}
              onClick={() => void run()}><RotateCcw className="size-4" aria-hidden="true" /> Run current search</button>
          </div>}
          {result && <section aria-labelledby="search-result">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="search-result" ref={resultHeading} tabIndex={-1} className="section-title focus-target">
                {result.passages.length ? `Matching passages (${result.passages.length})` : 'No matching passages'}
              </h2>
              {onSaveFinding && result.passages.some(({ sourceChunkId }) => sourceChunkId != null) &&
                <button type="button" className="action" onClick={() => setWriting(true)}>
                  <BookmarkPlus className="size-4" aria-hidden="true" /> Save as finding
                </button>}
            </div>
            {result.passages.length ? <div className="mt-4">
              <EvidenceList items={result.passages.map((reference) => ({ reference }))} label="Matching passages" workspace={workspace} follow={onOpenEvidence} preview />
            </div> : <p className="mt-3 text-sm text-copy">Try a specific term from the documents or choose different documents.</p>}
          </section>}
        </QueryTurn>}
      </div>
      {writing && result && onSaveFinding && (
        <FindingEditor title={submitted.slice(0, 255)}
          passages={result.passages.flatMap((reference) => reference.sourceChunkId != null ? [{
            id: reference.sourceChunkId,
            label: reference.documentTitle + (locatorLabel(reference) ? ` · ${locatorLabel(reference)}` : ''),
            excerpt: reference.excerpt,
          }] : [])}
          onSave={onSaveFinding} onClose={() => setWriting(false)} />
      )}
    </div>
  );
}
