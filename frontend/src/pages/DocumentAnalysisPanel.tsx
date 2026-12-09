import { useCallback, useState } from 'react';
import type { DocumentAnalysis, DocumentFindingDraft } from '../types/memory';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import { RouteLink } from '../components/common/RouteLink';
import { workspaceHref } from '../utils/workspaceRoute';

type AnalysisApi = Pick<MemoryApi,
  'getDocumentAnalysis' | 'retryDocumentAnalysis' | 'updateDocumentFindingDraft' | 'approveDocumentFinding'>;

export function DocumentAnalysisPanel({ sourceId, workspace, api, canReview, onFindingApproved }: {
  sourceId: string; workspace: string; api: AnalysisApi; canReview: boolean; onFindingApproved?: () => Promise<void>;
}) {
  const load = useCallback((signal: AbortSignal) => api.getDocumentAnalysis(sourceId, workspace, signal), [api, sourceId, workspace]);
  const { data, failed, retry, update } = useRequest(load);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<DocumentAnalysis | null>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await action();
      update(() => result);
    } catch {
      setError('Couldn’t update the AI findings. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function apply(next: DocumentAnalysis) { update(() => next); }

  return (
    <section className="mt-7 border-t border-border-subtle pt-6" aria-labelledby="document-analysis-heading">
      <h2 id="document-analysis-heading" className="section-title">AI summary and findings</h2>
      <p className="mt-2 max-w-prose text-sm text-text-muted">
        The configured external AI provider receives selected document text excerpts to create this summary and draft findings.
        Drafts become workspace knowledge only after a member approves them.
      </p>
      {failed && <p className="ev-error mt-4" role="alert">Couldn’t load the analysis. <button className="quiet-link" type="button" onClick={retry}>Try again</button></p>}
      {!failed && data === undefined && <p className="mt-4 text-sm text-text-muted" role="status">Loading AI analysis…</p>}
      {!failed && data === null && <div className="mt-4">
        <p className="text-sm text-text-muted">No AI analysis is stored for this document yet.</p>
        {canReview && <button className="action mt-3" type="button" disabled={busy}
          onClick={() => void run(() => api.retryDocumentAnalysis(sourceId, workspace))}>
          {busy ? 'Generating…' : 'Generate summary and findings'}
        </button>}
      </div>}
      {data?.status === 'running' && <p className="mt-4 text-sm text-text-muted" role="status">Generating the summary and findings…</p>}
      {data?.status === 'failed' && <div className="mt-4">
        <p className="ev-error" role="alert">{data.errorMessage || 'AI analysis failed.'}</p>
        {canReview && <button className="action mt-3" type="button" disabled={busy}
          onClick={() => void run(() => api.retryDocumentAnalysis(sourceId, workspace))}>
          {busy ? 'Retrying…' : 'Retry analysis'}
        </button>}
      </div>}
      {data?.status === 'partial' && <div className="mt-4">
        <p className="ev-error" role="status">
          {data.errorMessage || 'Some findings were omitted because their citations could not be verified. You can review the verified findings below.'}
        </p>
        {canReview && <button className="action ml-3" type="button" disabled={busy}
          onClick={() => void run(() => api.retryDocumentAnalysis(sourceId, workspace))}>
          {busy ? 'Retrying…' : 'Retry analysis'}
        </button>}
      </div>}
      {(data?.status === 'completed' || data?.status === 'partial') && <>
        <p className="mt-2 text-xs text-text-muted">Generated with {data.model} via {data.provider} · prompt {data.promptVersion}</p>
        {data.summary && <div className="mt-4 rounded-lg border border-border-subtle bg-surface p-4">
          <h3 className="font-semibold">Summary</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{data.summary}</p>
        </div>}
        <div className="mt-5 space-y-3">
          <h3 className="font-semibold">Findings ({data.findings.length})</h3>
          {!data.findings.length && <p className="text-sm text-text-muted">The model did not identify any supported findings.</p>}
          {data.findings.map((finding) => <FindingDraft key={finding.id} finding={finding} analysis={data}
            sourceId={sourceId} workspace={workspace} canReview={canReview} busy={busy}
            onRun={run} onChange={apply} api={api} onFindingApproved={onFindingApproved} />)}
        </div>
      </>}
      {error && <p className="ev-error mt-3" role="alert">{error}</p>}
    </section>
  );
}

function FindingDraft({ finding, analysis, sourceId, workspace, canReview, busy, onRun, onChange, api, onFindingApproved }: {
  finding: DocumentFindingDraft; analysis: DocumentAnalysis; sourceId: string; workspace: string;
  canReview: boolean; busy: boolean;
  onRun: (action: () => Promise<DocumentAnalysis>) => Promise<void>;
  onChange: (analysis: DocumentAnalysis) => void;
  api: AnalysisApi;
  onFindingApproved?: () => Promise<void>;
}) {
  const [title, setTitle] = useState(finding.title);
  const [statement, setStatement] = useState(finding.statement);
  const changed = title.trim() !== finding.title || statement.trim() !== finding.statement;
  const citation = (id: number) => workspaceHref({ page: 'documents', workspace, document: sourceId, passage: String(id) });
  const canEdit = canReview && finding.status !== 'approved';
  async function save(rejected = false) {
    const result = await api.updateDocumentFindingDraft(sourceId, workspace, analysis.id, finding.id, {
      title: title.trim(), statement: statement.trim(), rejected,
    });
    onChange(result);
    return result;
  }
  async function approve() {
    const result = await api.approveDocumentFinding(sourceId, workspace, analysis.id, finding.id, {
      title: title.trim(), statement: statement.trim(),
    });
    onChange(result);
    await onFindingApproved?.();
    return result;
  }

  return (
    <article className="rounded-lg border border-border-subtle p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          {finding.evidenceClassification.replaceAll('_', ' ')} · {finding.status === 'pending' ? 'Draft' : finding.status}
        </span>
        {finding.status === 'approved' && finding.insightId && <RouteLink className="quiet-link"
          href={workspaceHref({ page: 'overview', workspace, finding: finding.insightId })}>Open saved finding</RouteLink>}
      </div>
      {canEdit ? <div className="mt-3 space-y-3">
        <label className="block text-sm font-medium">Finding title
          <input className="field mt-1 min-h-11 w-full" maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="block text-sm font-medium">Finding
          <textarea className="field mt-1 min-h-24 w-full" maxLength={1800} value={statement} onChange={(event) => setStatement(event.target.value)} />
        </label>
      </div> : <>
        <h4 className="mt-3 font-semibold">{finding.title}</h4>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{finding.statement}</p>
      </>}
      <ul className="mt-3 space-y-2 border-l-2 border-border-subtle pl-3 text-sm text-text-muted">
        {finding.citations.map((item) => <li key={item.sourceChunkId}>
          <RouteLink className="quiet-link" href={citation(item.sourceChunkId)}>
            {item.locator ? `${item.locator.kind} ${item.locator.start}${item.locator.end !== item.locator.start ? `–${item.locator.end}` : ''}` : 'Open cited passage'}
          </RouteLink>
          <span className="ml-2">“{item.quote}”</span>
        </li>)}
      </ul>
      {canReview && finding.status !== 'approved' && <div className="ev-actions mt-4">
        {changed && <button className="action" type="button" disabled={busy} onClick={() => void onRun(() => save(false))}>Save edits</button>}
        {finding.status === 'pending' && <button className="action action-primary" type="button" disabled={busy || !title.trim() || !statement.trim()}
          onClick={() => void onRun(approve)}>Approve and save finding</button>}
        <button className="action" type="button" disabled={busy}
          onClick={() => void onRun(() => save(finding.status !== 'rejected'))}>
          {finding.status === 'rejected' ? 'Restore draft' : 'Dismiss'}
        </button>
      </div>}
    </article>
  );
}
