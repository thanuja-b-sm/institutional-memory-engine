import { useCallback, useEffect, useRef, useState } from 'react';
import { BookmarkPlus, FileText, RotateCcw, Scale, Send, Sparkles, TriangleAlert } from 'lucide-react';
import { EvidenceRow } from '../components/common/EvidenceRow';
import { QueryComposer, QueryTurn, ScopePicker } from '../components/common/QueryComposer';
import { FindingEditor } from '../components/common/FindingEditor';
import { PageHeading } from '../components/common/PageHeading';
import { RouteLink, type FollowRoute } from '../components/common/RouteLink';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import type { AskAnswer, AskEvidence, AskMatches, AskPreview, AskSearch, EvidenceKey, EvidenceKind, EvidenceLocation } from '../types/askMemory';
import type { FindingWrite, Source } from '../types/memory';
import { locatorLabel } from '../utils/evidenceDisplay';
import { workspaceHref } from '../utils/workspaceRoute';
import { displayDate, decisionFieldLabel } from './DecisionReview';
import { geminiFeedback } from './GeminiReview';

const kindLabels: Record<EvidenceKind, string> = {
  documents: 'Documents and notes', decisions: 'Approved decisions', incidents: 'Incidents',
};
const evidenceKinds = Object.keys(kindLabels) as EvidenceKind[];

function selectionKey(location: EvidenceLocation): EvidenceKey {
  if (location.kind === 'passage') return { kind: 'passage', passageId: location.passageId };
  if (location.kind === 'decision') return { kind: 'decision', versionId: location.versionId, field: location.field };
  return { kind: 'incident', incidentId: location.incidentId, field: location.field };
}

function evidenceId(location: EvidenceLocation): string {
  return JSON.stringify(selectionKey(location));
}

function locationName(location: EvidenceLocation): string {
  return location.kind === 'passage' ? location.reference.documentTitle : location.title;
}

function locationDetail(location: EvidenceLocation): string {
  if (location.kind === 'passage') return locatorLabel(location.reference) || 'Passage';
  if (location.kind === 'decision') {
    return `Version ${location.number} · ${location.status} · ${decisionFieldLabel(location.field)}`;
  }
  return `${displayDate(location.occurredAt)} · ${location.field === 'title' ? 'Title' : 'What happened'}`;
}

function locationHref(location: EvidenceLocation, workspace: string) {
  return location.kind === 'passage'
    ? workspaceHref({ page: 'documents', workspace, document: location.reference.sourceId, passage: String(location.passageId) })
    : location.kind === 'decision'
      ? workspaceHref({ page: 'decisions', workspace, record: location.decisionId, version: location.versionId, field: location.field })
      : workspaceHref({ page: 'decisions', workspace, records: 'incidents', record: location.incidentId, field: location.field });
}

export function AskMemory({ workspace, api, sources, follow, canEdit, active, onSaveFinding }: {
  workspace: string; api: MemoryApi; sources: Source[]; follow: FollowRoute; canEdit: boolean; active: boolean;
  onSaveFinding: (input: FindingWrite) => Promise<void>;
}) {
  const [question, setQuestion] = useState('');
  const [kinds, setKinds] = useState(evidenceKinds);
  const [documents, setDocuments] = useState<string[]>([]);
  const [draftChanged, setDraftChanged] = useState(false);
  const [submitted, setSubmitted] = useState<AskSearch>();
  const [result, setResult] = useState<{ scope: AskSearch; matches: AskMatches }>();
  const [selected, setSelected] = useState<AskEvidence[]>([]);
  const [preview, setPreview] = useState<AskPreview>();
  const [answer, setAnswer] = useState<AskAnswer>();
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState<'search' | 'preview' | 'send'>();
  const [error, setError] = useState<{ operation: NonNullable<typeof busy>; message: string }>();
  const lock = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const answerHeading = useRef<HTMLHeadingElement>(null);
  const actionStatus = { search: 'Searching this workspace…', preview: 'Preparing the preview…', send: 'Waiting for Gemini…' };

  const loadProvider = useCallback((signal: AbortSignal) =>
    active && canEdit ? api.getAskProvider(workspace, signal) : Promise.resolve(undefined),
  [active, api, canEdit, workspace]);
  const { data: provider, failed: providerFailed, retry } = useRequest(loadProvider);
  const canSend = canEdit && provider?.configured && provider.enabled;
  const available = sources.filter((source) => source.status === 'completed' && !source.archivedAt);
  const eligibleIds = documents.filter((id) => available.some((source) => source.id === id));
  const hasUnsavedScope = result && (draftChanged || result.scope.question !== question.trim()
    || result.scope.kinds.join() !== kinds.join()
    || (result.scope.sourceIds ?? []).join() !== (kinds.includes('documents') ? eligibleIds : []).join());
  const hasMatches = result && evidenceKinds.some((kind) => result.matches[kind].length > 0);

  useEffect(() => { if (result) resultHeading.current?.focus(); }, [result]);
  useEffect(() => { if (preview) previewHeading.current?.focus(); }, [preview]);
  useEffect(() => { if (answer) answerHeading.current?.focus(); }, [answer]);

  async function run(operation: NonNullable<typeof busy>, work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setError(undefined);
    setBusy(operation);
    try {
      await work();
    } catch (failure) {
      const message = operation === 'search' ? 'Couldn’t search this workspace. Try again.'
        : 'Couldn’t complete the Gemini request. Use the local results or create a new preview.';
      setError({ operation, message: geminiFeedback(failure, message) });
    } finally {
      setBusy(undefined);
      lock.current = false;
    }
  }

  function search() {
    const text = question.trim();
    if (!text || !kinds.length || busy) return;
    const scope = {
      question: text, kinds,
      sourceIds: kinds.includes('documents') && eligibleIds.length ? eligibleIds : undefined,
    };
    void run('search', async () => {
      setDraftChanged(false);
      setSubmitted(scope);
      setResult(undefined);
      setSelected([]);
      setPreview(undefined);
      setAnswer(undefined);
      setResult({ scope, matches: await api.askSearch(workspace, scope) });
    });
  }

  function changeDraft() {
    setDraftChanged(true);
    setSelected([]);
    setPreview(undefined);
  }

  function toggle(item: AskEvidence) {
    const id = evidenceId(item.location);
    setSelected((previous) => previous.some(({ location }) => evidenceId(location) === id)
      ? previous.filter(({ location }) => evidenceId(location) !== id) : [...previous, item]);
    setPreview(undefined);
    setAnswer(undefined);
  }

  const foundPassages = result?.matches.documents.flatMap(({ location, excerpt }) => location.kind === 'passage'
    ? [{ id: location.passageId, label: `${locationName(location)} · ${locationDetail(location)}`, excerpt }] : []) ?? [];

  const summary = [
    kinds.includes('documents') && (eligibleIds.length ? `Documents (${eligibleIds.length} selected)` : `All documents (${available.length})`),
    kinds.includes('decisions') && 'Decisions',
    kinds.includes('incidents') && 'Incidents',
  ].filter(Boolean).join(' · ');

  return <div className="page">
    <PageHeading title="Ask Memory">Ask a question about your workspace.</PageHeading>
    <div className="reading-column section-space">
      <QueryComposer mode="ask" value={question} onChange={(value) => { changeDraft(); setQuestion(value); }} onRun={search}
        busy={!!busy} ready={!!question.trim() && kinds.length > 0}
        guidance={!kinds.length ? 'Choose at least one evidence type.' : undefined}
        scope={<ScopePicker sources={available} selected={eligibleIds} onSelect={(ids) => { changeDraft(); setDocuments(ids); }} disabled={!!busy}
          allDocuments showDocuments={kinds.includes('documents')} summary={summary || 'Choose evidence types'}
          kinds={<fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">Evidence types</legend>
            <div className="flex flex-wrap gap-2">
              {evidenceKinds.map((kind) => <label key={kind} className="action cursor-pointer has-checked:border-link/65">
                <input type="checkbox" className="size-4 accent-action" checked={kinds.includes(kind)}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    changeDraft();
                    setKinds((current) => evidenceKinds.filter((item) => item === kind ? checked : current.includes(item)));
                  }} />
                {kindLabels[kind]}
              </label>)}
            </div>
          </fieldset>} />} />
      {submitted && <QueryTurn question={submitted.question}>
        {busy === 'search' && <p className="text-sm text-copy" role="status">{actionStatus[busy]}</p>}
        {error?.operation === 'search' && <div className="space-y-2">
          <p className="break-words text-sm text-feedback" role="alert">{error.message}</p>
          <button type="button" className="action" disabled={!question.trim() || !kinds.length} onClick={search}>
            <RotateCcw className="size-4" aria-hidden="true" /> Run current lookup
          </button>
        </div>}

        {result && <section className="space-y-5">
          <div>
            <h2 className="section-title focus-target" ref={resultHeading} tabIndex={-1}>{hasMatches ? 'Local evidence' : 'No matching evidence'}</h2>
            <p className="mt-1 text-sm text-copy">{result.scope.kinds.map((kind) =>
              kind === 'documents' && result.scope.sourceIds ? `${result.scope.sourceIds.length} selected documents` : kindLabels[kind],
            ).join(' · ')}</p>
            {result.matches.retrieval === 'indexing' && <p className="mt-1 text-sm text-copy">Semantic indexing is in progress. Results include keyword matches.</p>}
            {result.matches.retrieval === 'keyword' && hasMatches && <p className="mt-1 text-sm text-copy">Keyword matches</p>}
            {!hasMatches && <p className="mt-2 text-sm text-copy">Try a distinctive term or include more evidence types.</p>}
          </div>
          {hasMatches && canEdit && <div className="flex flex-wrap items-center gap-2">
            {canSend && <p className="text-sm text-copy">{hasUnsavedScope ? 'Search again to use the changed question or scope.'
              : 'Select up to eight excerpts to preview for Gemini.'}</p>}
            {!canSend && provider && <p className="text-sm text-copy">Gemini is unavailable for Ask Memory in this workspace. You can still use these results.</p>}
            {providerFailed && <button className="action" onClick={retry}>Reload Gemini availability</button>}
          </div>}
          {evidenceKinds.map((kind) => result.matches[kind].length > 0 && <section key={kind}>
            <div className="flex items-center justify-between gap-3 pb-2">
              <h3 className="text-sm font-semibold">{kindLabels[kind]}</h3>
              <span className="rounded-md bg-elevated px-2 py-0.5 text-xs tabular-nums text-copy"
                aria-label={`${result.matches[kind].length} matches`}>{result.matches[kind].length}</span>
            </div>
            <ul className="record-list">
              {result.matches[kind].map((item) => {
                const { location, excerpt } = item;
                const id = evidenceId(location);
                const checked = selected.some((current) => evidenceId(current.location) === id);
                return <EvidenceRow key={id} title={locationName(location)} meta={locationDetail(location)} excerpt={excerpt}
                  href={locationHref(location, workspace)} follow={follow}
                  icon={kind === 'documents' ? FileText : kind === 'decisions' ? Scale : TriangleAlert}>
                  {canSend && <label className="inline-flex min-h-11 items-center gap-2 text-sm text-copy">
                    <input type="checkbox" className="size-4 accent-action" checked={checked}
                      aria-label={`Include ${locationName(location)}, ${locationDetail(location)} in Gemini preview`}
                      disabled={!!busy || hasUnsavedScope || (!checked && selected.length >= 8)} onChange={() => toggle(item)} />
                    Include in Gemini preview
                  </label>}
                </EvidenceRow>;
              })}
            </ul>
          </section>)}
          {hasMatches && <div className="flex flex-wrap gap-3">
            {canEdit && foundPassages.length > 0 && <button type="button" className="action" disabled={!!busy} onClick={() => setWriting(true)}>
              <BookmarkPlus className="size-4" aria-hidden="true" /> Save as finding
            </button>}
            {canSend && <button type="button" className="action" disabled={!selected.length || !!busy || hasUnsavedScope} onClick={() => void run('preview', async () => {
              setPreview(undefined);
              setAnswer(undefined);
              setPreview(await api.askPreview(workspace, result.scope.question, selected.map(({ location }) => selectionKey(location))));
            })}><Sparkles className="size-4" aria-hidden="true" /> Preview for Gemini ({selected.length}/8)</button>}
          </div>}
          {busy && busy !== 'search' && <p className="text-sm text-copy" role="status">{actionStatus[busy]}</p>}
          {error && error.operation !== 'search' && <p className="break-words text-sm text-feedback" role="alert">{error.message}</p>}
        </section>}
        {preview && <section className="workspace-panel section-space space-y-4">
          <h2 className="section-title focus-target" ref={previewHeading} tabIndex={-1}>Review what will be sent to Gemini</h2>
          <p className="text-sm text-copy">Model {preview.model} · Expires {displayDate(preview.expiresAt)}</p>
          <p className="whitespace-pre-wrap break-words text-sm">{preview.question}</p>
          <ol className="record-list">
            {preview.evidence.map(({ label, location, excerpt }) => <li key={label} className="space-y-1 py-3">
              <p className="text-sm font-semibold">{label} · {location.kind}{location.kind === 'decision' && ` · ${location.status}`}</p>
              <p className="whitespace-pre-wrap break-words text-sm text-copy">{excerpt}</p>
            </li>)}
          </ol>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="action action-primary" disabled={!!busy || !canSend || hasUnsavedScope} onClick={() => void run('send', async () => {
              setPreview(undefined);
              setAnswer(await api.askGenerate(workspace, preview.question, preview.requestId));
            })}><Send className="size-4" aria-hidden="true" /> Send to Gemini</button>
            <button type="button" className="action" disabled={!!busy} onClick={() => setPreview(undefined)}>Cancel preview</button>
          </div>
        </section>}
        {answer && <section className="section-space space-y-4" aria-label="Gemini answer">
          <h2 className="section-title focus-target" ref={answerHeading} tabIndex={-1}>
            {answer.status === 'answer' ? 'Answer from Gemini' : 'Gemini found insufficient evidence'}
          </h2>
          <ol className="space-y-4">
            {answer.claims.map((claim, index) => <li key={index} className="space-y-2 border-b border-border-subtle pb-4">
              <p className="whitespace-pre-wrap break-words">{claim.statement}</p>
              <ul className="space-y-2">
                {claim.citations.map(({ quote, location }, citation) => <li key={citation} className="text-sm text-copy">
                  <RouteLink href={locationHref(location, workspace)} follow={follow} className="quiet-link min-h-11 break-words">
                    <span className="rounded-md bg-elevated px-2 py-0.5 tabular-nums">{index + 1}.{citation + 1}</span>
                    {locationName(location)}
                  </RouteLink>
                  <span className="ml-2 text-text-muted">{locationDetail(location)}</span>
                  <blockquote className="mt-1 whitespace-pre-wrap break-words">“{quote}”</blockquote>
                </li>)}
              </ul>
            </li>)}
          </ol>
          {!!answer.gaps.length && <div>
            <h3 className="text-sm font-semibold">Evidence gaps</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-copy">
              {answer.gaps.map((gap, index) => <li key={index} className="break-words">{gap}</li>)}
            </ul>
          </div>}
        </section>}
      </QueryTurn>}
      {writing && result && <FindingEditor title={result.scope.question.slice(0, 255)} passages={foundPassages}
        onSave={onSaveFinding} onClose={() => setWriting(false)} />}
    </div>
  </div>;
}
