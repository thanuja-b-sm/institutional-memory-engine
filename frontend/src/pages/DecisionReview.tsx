import { useState, type FormEvent } from 'react';
import { ApiError } from '../services/api/apiClient';
import type { DecisionDetail, DecisionFields, ReviewOutcome, ReviewView } from '../types/decision';
import type { EvidenceReference } from '../types/memory';
import { Citations, IdentifierFields, RecordMatching, SelectedEvidence, recordHref, type MatchingProps } from '../components/common/RecordMatching';
import { GeminiReview } from './GeminiReview';
import { RouteLink } from '../components/common/RouteLink';

export const outcomeLabel: Record<ReviewOutcome, string> = {
  approve: 'Approved initial decision', revise: 'Approved revision', reaffirm: 'Reaffirmed', defer: 'Deferred',
};

const textFields = [
  ['rationale', 'Rationale'], ['assumptions', 'Assumptions'], ['scope', 'Scope'],
  ['authority', 'Authority'], ['reviewCondition', 'Review condition'],
] as const;

export function displayDate(timestamp: string) {
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    ...(timestamp.length === 10 ? { timeZone: 'UTC' } : { timeStyle: 'short' }),
  }).format(date);
}

export function showError(error: unknown, fallback: string) {
  return error instanceof ApiError && [400, 403, 404, 409].includes(error.status) ? error.message : fallback;
}

export function togglePassage(evidence: EvidenceReference[], item: EvidenceReference) {
  if (evidence.some(({ id }) => id === item.id)) return evidence.filter(({ id }) => id !== item.id);
  return evidence.length < 24 ? [...evidence, item] : evidence;
}

export function DecisionSnapshot({ fields }: { fields: DecisionFields }) {
  return <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
    {textFields.map(([key, label]) => <div className={key === 'rationale' ? 'sm:col-span-2' : ''} key={key}>
      <dt className="text-sm font-semibold">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm text-copy">{fields[key] || '—'}</dd>
    </div>)}
    <div><dt className="text-sm font-semibold">Effective date</dt>
      <dd className="mt-1 text-sm text-copy">{fields.effectiveDate ? displayDate(fields.effectiveDate) : '—'}</dd></div>
    <div><dt className="text-sm font-semibold">Affected assets or lots</dt>
      <dd className="mt-1 break-words text-sm text-copy">{fields.identifiers.map(({ kind, value }) => `${kind === 'asset' ? 'Asset' : 'Lot'} ${value}`).join(', ') || '—'}</dd></div>
  </dl>;
}

export function DecisionReview({ decision, review, canEdit, onSave, ...matching }: MatchingProps & {
  decision: DecisionDetail;
  review: ReviewView;
  canEdit: boolean;
  onSave: (result: ReviewView, refreshed?: DecisionDetail) => void;
}) {
  const [base, setBase] = useState(review);
  const [fields, setFields] = useState(review.fields);
  const [evidence, setEvidence] = useState(review.evidence);
  const [matches, setMatches] = useState<EvidenceReference[]>([]);
  const [outcome, setOutcome] = useState<ReviewOutcome>(review.baseVersionId ? 'reaffirm' : 'approve');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<DecisionDetail>();
  const { workspace, api, follow } = matching;
  const isInitial = base.baseVersionId === null;
  const editVersion = isInitial || outcome === 'revise';

  async function reload() {
    setBusy(true);
    try {
      const refreshed = await api.getDecision(workspace, decision.id, new AbortController().signal);
      setLatest(refreshed);
      setError('');
    } catch (failure) {
      setError(showError(failure, 'Couldn’t reload the current review. Try again.'));
    } finally { setBusy(false); }
  }

  async function save(finalize: boolean) {
    if (busy || conflict) return;
    setBusy(true);
    setSaved(false);
    setError('');
    const payload = {
      revision: base.revision,
      fields: { ...fields, identifiers: fields.identifiers.filter((item) => item.value.trim()) },
      passageIds: evidence.flatMap((item) => item.sourceChunkId == null ? [] : [item.sourceChunkId]),
    };
    try {
      const current = finalize
        ? await api.submitDecisionReview(workspace, decision.id, base.id, { ...payload, outcome, reason })
        : await api.saveDecisionReview(workspace, decision.id, base.id, payload);
      setBase(current);
      setFields(current.fields);
      setEvidence(current.evidence);
      setSaved(!finalize);
      if (finalize) onSave(current);
    } catch (failure) {
      setConflict(failure instanceof ApiError && failure.status === 409);
      setError(showError(failure, finalize ? 'Couldn’t record the outcome. Try again.' : 'Couldn’t save the draft. Try again.'));
    } finally { setBusy(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void save(true);
  }

  return <section className="section-space space-y-5 border-t border-border-subtle pt-6" aria-label="Open review">
    <h2 className="section-title">{isInitial ? 'Initial decision' : 'Open review'}</h2>
    {base.incidentId && <RouteLink className="quiet-link" href={recordHref(workspace, 'incidents', base.incidentId)}>Open linked incident</RouteLink>}
    {!canEdit ? <><DecisionSnapshot fields={fields} /><Citations evidence={evidence} workspace={workspace} follow={follow} /></> : <>
      {!isInitial && <label className="grid w-fit gap-1 text-sm font-semibold">Outcome
        <select className="field font-normal" value={outcome} disabled={busy || conflict}
          onChange={(event) => { setOutcome(event.target.value as ReviewOutcome); setSaved(false); }}>
          <option value="reaffirm">Reaffirm decision</option>
          <option value="revise">Approve a revision</option>
          <option value="defer">Defer for more evidence</option>
        </select>
      </label>}
      <form id="decision-outcome" onSubmit={submit} className="space-y-4">
        {editVersion && <fieldset disabled={busy} className="space-y-4">
          <legend className="mb-2 text-sm font-semibold">{isInitial ? 'Decision details' : 'Proposed revision'}</legend>
          <label className="grid gap-1 text-sm font-semibold">Title
            <input className="field font-normal" value={fields.title} maxLength={255} required
              onChange={(event) => setFields({ ...fields, title: event.target.value })} /></label>
          {textFields.map(([key, label]) => <label key={key} className="grid gap-1 text-sm font-semibold">{label}
            <textarea className="field min-h-20 resize-y font-normal" value={fields[key]} required maxLength={6000}
              onChange={(event) => setFields({ ...fields, [key]: event.target.value })} /></label>)}
          <label className="grid w-fit gap-1 text-sm font-semibold">Effective date
            <input type="date" className="field font-normal" value={fields.effectiveDate ?? ''} required
              onChange={(event) => setFields({ ...fields, effectiveDate: event.target.value || null })} /></label>
          <IdentifierFields items={fields.identifiers} onChange={(identifiers) => setFields({ ...fields, identifiers })} />
        </fieldset>}
        <label className="grid gap-1 text-sm font-semibold">Reason for the outcome
          <textarea className="field min-h-20 resize-y font-normal" required maxLength={6000} value={reason} disabled={busy}
            onChange={(event) => setReason(event.target.value)} /></label>
      </form>
      <SelectedEvidence evidence={evidence} workspace={workspace} follow={follow}
        onRemove={(item) => { if (!busy) setEvidence((items) => togglePassage(items, item)); }} />
      <RecordMatching {...matching} context={{
        decisionId: decision.id, incidentId: base.incidentId ?? undefined,
        identifiers: fields.identifiers.filter((item) => item.value.trim()),
      }} selected={evidence} onPassages={setMatches} onToggle={(item) => { if (!busy) setEvidence((items) => togglePassage(items, item)); }} />
      {!isInitial && <GeminiReview workspace={workspace} api={api} follow={follow} decisionId={decision.id}
        reviewId={base.id} passages={matches} />}
      {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
      {saved && <p role="status" className="text-sm text-copy">Draft saved.</p>}
      {conflict ? <div className="flex flex-wrap items-center gap-3">
        {!latest && <button type="button" className="action" disabled={busy} onClick={() => void reload()}>Reload current review</button>}
        {latest?.openReview?.id === base.id && <>
          <p className="w-full text-sm text-copy">A newer draft is available. Choose which edits to keep before saving.</p>
          <button type="button" className="action" onClick={() => {
            setBase(latest.openReview!); setConflict(false); setLatest(undefined);
          }}>Keep my edits</button>
          <button type="button" className="action" onClick={() => {
            const updated = latest.openReview!;
            setBase(updated); setFields(updated.fields); setEvidence(updated.evidence); setConflict(false); setLatest(undefined);
          }}>Use saved draft</button>
        </>}
        {latest && latest.openReview?.id !== base.id && <>
          <p role="status" className="w-full text-sm text-copy">This review closed. Your text is still available above to copy.</p>
          <button type="button" className="action" onClick={() => onSave(base, latest)}>Open current decision</button>
        </>}
      </div> : <div className="flex flex-wrap gap-3">
        <button type="submit" form="decision-outcome" className="action action-primary" disabled={busy}>
          {busy ? 'Saving…' : isInitial ? 'Approve decision' : 'Record outcome'}
        </button>
        <button type="button" className="action" disabled={busy || !fields.title.trim()}
          onClick={() => void save(false)}>Save draft</button>
      </div>}
    </>}
  </section>;
}
