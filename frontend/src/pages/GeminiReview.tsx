import { useCallback, useId, useRef, useState } from 'react';
import { Citations, type MatchingProps } from '../components/common/RecordMatching';
import { useRequest } from '../services/useRequest';
import { apiFeedback } from '../services/api/apiClient';
import type { DecisionApi, GeminiComparison, GeminiPreview, ReviewProviderState } from '../types/decision';
import type { AskMemoryApi } from '../types/askMemory';
import type { EvidenceReference } from '../types/memory';
import { locatorLabel } from '../utils/evidenceDisplay';

const findingLabel = { supports: 'Supports rationale', challenges: 'Challenges rationale', conflict: 'Conflicting evidence' };

export function providerName(provider: ReviewProviderState['provider'] | undefined) {
  if (provider === 'openrouter') return 'OpenRouter';
  if (provider === 'google') return 'Gemini';
  return 'the AI provider';
}

export function GeminiSettings({ workspace, api, ask = false }: {
  workspace: string; api: DecisionApi & AskMemoryApi; ask?: boolean;
}) {
  const load = useCallback((signal: AbortSignal) => (ask ? api.getAskProvider(workspace, signal) : api.getReviewProvider(workspace, signal)), [api, ask, workspace]);
  const { data, failed, retry, update } = useRequest(load);
  const name = providerName(data?.provider);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [error, setError] = useState('');
  const heading = useId();

  async function change(enabled: boolean) {
    if (busy) return;
    setError('');
    setFeedbackText('');
    setBusy(true);
    try {
      const next = await (ask ? api.setAskProvider(workspace, enabled, confirmed)
        : api.setReviewProvider(workspace, enabled, confirmed));
      update(() => next);
      setConfirmed(false);
      setFeedbackText(next.enabled ? 'Workspace AI access enabled.' : 'Workspace AI access disabled.');
    } catch (failure) {
      setError(apiFeedback(failure, 'Couldn’t save workspace policy. Try again.'));
    } finally { setBusy(false); }
  }

  return <section aria-labelledby={heading} className="workspace-panel reading-column section-space space-y-3">
    <h2 id={heading} className="section-title">{ask ? 'AI for Ask Memory' : 'AI review assistance'}</h2>
    {failed && <><p role="alert" className="text-sm text-feedback">Couldn’t load AI settings.</p>
      <button type="button" className="action" onClick={retry}>Try again</button></>}
    {!data && !failed && <p role="status" className="text-sm text-copy">Loading AI settings…</p>}
    {data && <>
      <p className="text-sm text-copy">Workspace access to {name} is {data.enabled ? 'enabled' : 'disabled'}.</p>
      {!data.configured && <p className="text-sm text-copy">A server administrator needs to configure the API key for {name}.</p>}
      {data.enabled ? <button type="button" className="action" disabled={busy} onClick={() => void change(false)}>Disable AI access</button> : <>
        <label className="flex items-start gap-3 text-sm text-copy">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-action" checked={confirmed}
            disabled={busy || !data.configured} onChange={(event) => setConfirmed(event.target.checked)} />
          I’ve confirmed that our provider agreement allows {ask ? 'questions and selected documents, approved decisions, and incident excerpts'
            : 'approved decision context and selected excerpts'} to be sent to {name}.
        </label>
        <button type="button" className="action" disabled={!confirmed || !data.configured || busy}
          onClick={() => void change(true)}>Enable {name}</button>
      </>}
    </>}
    {feedbackText && <p role="status" className="text-sm text-copy">{feedbackText}</p>}
    {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
  </section>;
}

export function GeminiReview({ workspace, api, follow, decisionId, reviewId, passages }: Omit<MatchingProps, 'sources'> & {
  decisionId: string;
  reviewId: string;
  passages: EvidenceReference[];
}) {
  const load = useCallback((signal: AbortSignal) => api.getReviewProvider(workspace, signal), [api, workspace]);
  const { data, failed, retry } = useRequest(load);
  const name = providerName(data?.provider);
  const [selected, setSelected] = useState<number[]>([]);
  const [preview, setPreview] = useState<GeminiPreview>();
  const [result, setResult] = useState<GeminiComparison>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'preview' | 'comparison'>();
  const heading = useId();
  const buttonLock = useRef(false);
  const available = new Set(passages.flatMap(({ sourceChunkId }) => sourceChunkId == null ? [] : [sourceChunkId]));
  const chosen = selected.filter((id) => available.has(id));
  const currentPreview = preview && preview.passages.every(({ reference }) => reference.sourceChunkId != null
    && chosen.includes(reference.sourceChunkId)) ? preview : undefined;

  function toggle(id: number) {
    setSelected(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);
    setPreview(undefined);
    setResult(undefined);
    setError('');
  }

  async function run(compare?: GeminiPreview) {
    if (buttonLock.current) return;
    buttonLock.current = true;
    setError('');
    setResult(undefined);
    setPreview(undefined);
    setPending(compare ? 'comparison' : 'preview');
    try {
      if (compare) setResult(await api.compareWithGemini(workspace, decisionId, reviewId, compare.requestId));
      else setPreview(await api.previewGemini(workspace, decisionId, reviewId, chosen));
    } catch (failure) {
      setError(apiFeedback(failure, compare ? 'Couldn’t compare the evidence. Continue with manual review.' :
        'Couldn’t preview the selected excerpts. Try again.'));
    } finally { setPending(undefined); buttonLock.current = false; }
  }

  return <section aria-labelledby={heading} className="space-y-4 rounded-lg border border-border-subtle bg-surface p-4 sm:p-5">
    <h3 id={heading} className="section-title">AI evidence comparison</h3>
    {failed && <><p role="alert" className="text-sm text-feedback">Couldn’t check AI availability.</p>
      <button type="button" className="action" onClick={retry}>Try again</button></>}
    {!data && !failed && <p role="status" className="text-sm text-copy">Checking AI availability…</p>}
    {data && (!data.enabled || !data.configured) && <p className="text-sm text-copy">
      {data.enabled ? `A server administrator needs to configure the API key for ${name}.` :
        'AI comparison is disabled for this workspace. You can continue the review manually.'}
    </p>}
    {data?.enabled && data.configured && <>
      {passages.length === 0 ? <p className="text-sm text-copy">Find current passages above, then select the excerpts to compare.</p> :
        <fieldset className="space-y-2" disabled={Boolean(pending)}>
          <legend className="mb-2 text-sm font-semibold">Passages to share <span className="font-normal text-text-muted">({chosen.length}/8)</span></legend>
          {passages.flatMap((passage) => {
            const id = passage.sourceChunkId;
            if (id == null) return [];
            const checked = chosen.includes(id);
            return <label key={passage.id} className="flex items-start gap-3 text-sm text-copy">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-action" checked={checked}
                disabled={!checked && chosen.length >= 8} onChange={() => toggle(id)} />
              <span className="min-w-0 break-words">{passage.documentTitle}{locatorLabel(passage) && ` · ${locatorLabel(passage)}`}</span>
            </label>;
          })}
          <button type="button" className="action" disabled={!chosen.length || Boolean(pending)}
            onClick={() => void run()}>Preview what will be sent</button>
        </fieldset>}
      {pending && <p role="status" className="text-sm text-copy">
        {pending === 'preview' ? 'Preparing the preview…' : 'Comparing the selected excerpts…'}
      </p>}
      {currentPreview && <div className="space-y-4 border-t border-border-subtle pt-4">
        <h4 className="font-semibold">Review what will be sent to {name}</h4>
        <dl className="space-y-3 text-sm">
          {Object.entries(currentPreview.context).map(([label, value]) => <div key={label}>
            <dt className="font-semibold capitalize">{label}</dt>
            <dd className="whitespace-pre-wrap break-words text-copy">{value}</dd>
          </div>)}
        </dl>
        {currentPreview.passages.map(({ label, excerpt, reference }) => <div key={label} className="space-y-2">
          <p className="break-words text-sm font-semibold">{label} · {reference.documentTitle}</p>
          <blockquote className="whitespace-pre-wrap break-words border-l border-border-subtle pl-3 text-sm text-copy">{excerpt}</blockquote>
        </div>)}
        <div className="flex flex-wrap gap-3">
          <button type="button" className="action action-primary" onClick={() => void run(currentPreview)}>Send selected excerpts</button>
          <button type="button" className="action" onClick={() => setPreview(undefined)}>Cancel preview</button>
        </div>
      </div>}
      {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
      {result && <div className="space-y-4 border-t border-border-subtle pt-4">
        <h4 className="font-semibold" role="status">
          {result.status === 'insufficient_evidence' ? 'Insufficient evidence for a comparison' : `Comparison from ${name}`}
        </h4>
        {result.findings.map((finding, index) => <article className="space-y-2" key={index}>
          <h5 className="text-sm font-semibold">{findingLabel[finding.kind]}</h5>
          <p className="break-words text-sm text-copy">{finding.statement}</p>
          {finding.citations.map(({ quote, reference }, citationIndex) => <div className="space-y-1" key={citationIndex}>
            <blockquote className="whitespace-pre-wrap break-words border-l border-border-subtle pl-3 text-sm text-copy">{quote}</blockquote>
            <Citations evidence={[reference]} workspace={workspace} follow={follow} />
          </div>)}
        </article>)}
        {result.gaps.length > 0 && <div>
          <h5 className="text-sm font-semibold">Evidence still needed</h5>
          <ul className="ml-5 list-disc break-words text-sm text-copy">{result.gaps.map((gap, index) => <li key={index}>{gap}</li>)}</ul>
        </div>}
      </div>}
    </>}
  </section>;
}
