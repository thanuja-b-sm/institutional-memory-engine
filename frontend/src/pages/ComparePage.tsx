import { RouteLink } from '../components/common/RouteLink';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FindingEditor } from '../components/common/FindingEditor';
import { EvidenceList, stageLabels } from '../components/common/EvidenceList';
import { PageHeading } from '../components/common/PageHeading';
import type { MemoryApi } from '../services/api/MemoryApi';
import type { ComparisonRequest, ComparisonResult, EvidenceReference, FindingWrite, MemoryInsight, Source } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

const SOURCE_LIMIT = 8;

interface ComparePageProps {
  workspace: string;
  finding?: MemoryInsight;
  documentId?: string;
  sources: Source[];
  api: Pick<MemoryApi, 'compareRecords'>;
  onOpenEvidence: (reference: EvidenceReference) => void;
  onSaveFinding?: (input: FindingWrite) => Promise<void>;
}

export function ComparePage({ workspace, finding, documentId, sources, api, onOpenEvidence, onSaveFinding }: ComparePageProps) {
  const available = sources.filter(({ status, archivedAt }) => status === 'completed' && !archivedAt);
  const [question, setQuestion] = useState(finding?.title ?? '');
  const [sourceIds, setSourceIds] = useState(() => {
    if (documentId && available.some(({ id }) => id === documentId)) return [documentId];
    const cited = new Set(finding?.evidence?.map(({ sourceId }) => sourceId));
    return available.filter(({ id }) => cited.has(id) || (!finding && available.length === 1))
      .map(({ id }) => id).slice(0, SOURCE_LIMIT);
  });
  const [result, setResult] = useState<ComparisonResult>();
  const [pending, setPending] = useState<ComparisonRequest['mode']>();
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const request = useRef<AbortController>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    resultHeading.current?.focus({ preventScroll: true });
    resultHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  function resetResults() {
    setResult(undefined);
    setError('');
  }

  async function run(mode: ComparisonRequest['mode']) {
    if (request.current || !sourceIds.length || question.trim().length < 3) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(mode);
    setError('');
    try {
      const response = await api.compareRecords({
        organizationId: workspace, question: question.trim(), sourceIds, mode,
      }, controller.signal);
      if (!controller.signal.aborted) setResult(response);
    } catch (failure) {
      if (!controller.signal.aborted) {
        const detail = failure instanceof Error ? failure.message : '';
        const plainMessage = detail.match(/^HTTP (502|503|504): (.+)$/)?.[2];
        setError(plainMessage ?? (mode === 'find' ? 'Couldn’t find passages. Try again.' : 'Couldn’t compare the records. Try again.'));
      }
    } finally {
      if (!controller.signal.aborted) setPending(undefined);
      request.current = null;
    }
  }

  function find(event: FormEvent) {
    event.preventDefault();
    void run('find');
  }

  return (
    <div className="page">
      <PageHeading title="Search documents">
        Enter a question or a few keywords to find matching passages in your documents.
      </PageHeading>
      {available.length === 0 ? (
        <p className="section-space text-copy">
          Add a document before searching. <RouteLink href={workspaceHref({ page: 'documents', workspace })} className="quiet-link">Open documents</RouteLink>
        </p>
      ) : (
        <div className="section-space space-y-8">
          <div>
            <form className="min-w-0 space-y-5" onSubmit={find}>
              <label className="grid gap-2 text-sm font-semibold">
                Your question
                <textarea
                  className="field min-h-24 w-full resize-y font-normal"
                  value={question}
                  onChange={(event) => { setQuestion(event.target.value); resetResults(); }}
                  disabled={Boolean(pending)}
                  required
                  minLength={3}
                  maxLength={500}
                  placeholder="For example, evening handover procedure"
                />
              </label>
              <fieldset className="min-w-0" disabled={Boolean(pending)}>
                <legend className="mb-2 text-sm font-semibold">Documents to search</legend>
                <ul className="grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
                  {available.map((source) => {
                    const checked = sourceIds.includes(source.id);
                    return (
                      <li key={source.id}>
                        <label className="record-button h-full cursor-pointer items-start rounded-lg border border-border-subtle has-checked:border-link has-checked:bg-surface has-disabled:cursor-default has-disabled:opacity-60">
                          <input type="checkbox" checked={checked}
                            disabled={!checked && sourceIds.length >= SOURCE_LIMIT}
                            className="mt-0.5 size-4 shrink-0 accent-action"
                            onChange={(event) => {
                              setSourceIds((current) => event.target.checked
                                ? [...current, source.id]
                                : current.filter((id) => id !== source.id));
                              resetResults();
                            }}
                          />
                          <span className="min-w-0 break-words">{source.title}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {(available.length > SOURCE_LIMIT || sourceIds.length === 0) && (
                  <p className="mt-2 text-sm text-text-muted">Choose up to {SOURCE_LIMIT} documents.</p>
                )}
              </fieldset>
              <button type="submit" className="action action-primary" disabled={Boolean(pending) || !sourceIds.length || question.trim().length < 3}>
                Find passages
              </button>
            </form>

            {pending && <p className="mt-4 text-sm text-copy" role="status">
              {pending === 'find' ? 'Searching the selected documents…' : 'Comparing the passages…'}
            </p>}
            {error && <p className="mt-4 text-sm text-feedback" role="alert">{error}</p>}
          </div>

          {result && (
            <section className="min-w-0 border-t border-border-subtle pt-6" aria-labelledby="comparison-result">
              <h2 id="comparison-result" ref={resultHeading} tabIndex={-1} className="section-title">
                {result.outcome === 'passages' ? 'Matching passages' : 'Comparison'}
              </h2>
              {result.outcome === 'insufficient_evidence' && (
                <p className="mt-3 text-sm text-copy">The selected passages don’t support a complete comparison.</p>
              )}
              {result.stages.length > 0 && (
                <>
                  <p className="mt-2 text-sm text-text-muted">Gemini draft. Check each claim against its sources.</p>
                  <ol className="record-list mt-4">
                    {result.stages.map(({ stage, claim, citations }) => (
                      <li key={stage} className="py-4">
                        <h3 className="text-sm font-semibold">{stageLabels[stage]}</h3>
                        <p className="mt-2 max-w-[66ch] text-sm leading-relaxed text-copy">{claim ?? 'No supporting passage found.'}</p>
                        {citations.length > 0 && (
                          <div className="mt-3">
                            <EvidenceList
                              items={citations.map((reference) => ({ reference }))}
                              label={stageLabels[stage]}
                              onOpen={onOpenEvidence}
                            />
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {result.outcome === 'passages' && (result.passages.length ? (
                <>
                  <div className="mt-4">
                    <EvidenceList items={result.passages.map((reference) => ({ reference }))} label="Matching passages" onOpen={onOpenEvidence} preview />
                  </div>
                  {result.canCompare ? (
                    <div className="mt-4 space-y-2">
                      <p className="text-sm text-copy" id="comparison-disclosure">
                        Compare a recommendation, what changed, and a later review. This sends your question and the matching passages to Google.
                      </p>
                      <button className="action" type="button" disabled={Boolean(pending)} onClick={() => void run('compare')}
                        aria-describedby="comparison-disclosure">
                        Compare with Gemini
                      </button>
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-text-muted">Gemini comparison is unavailable here. Open a passage to read it.</p>
                  )}
                </>
              ) : (
                <p className="mt-3 text-sm text-copy">No matching passages. Try a specific term from the documents or choose different documents.</p>
              ))}
              {onSaveFinding && result.passages.length > 0 && (
                <button type="button" className="action mt-4" onClick={() => setWriting(true)} disabled={Boolean(pending)}>
                  Save as finding
                </button>
              )}
            </section>
          )}
        </div>
      )}
      {writing && result && onSaveFinding && (
        <FindingEditor title={question.slice(0, 255)}
          summary={result.stages.flatMap(({ claim }) => claim ? [claim] : []).join('\n\n')}
          passages={result.passages.flatMap((reference) => reference.sourceChunkId != null ? [{
            id: reference.sourceChunkId,
            label: reference.documentTitle + (reference.pageNumber ? ` · Page ${reference.pageNumber}` : ''),
            excerpt: reference.excerpt,
          }] : [])}
          onSave={onSaveFinding} onClose={() => setWriting(false)} />
      )}
    </div>
  );
}
