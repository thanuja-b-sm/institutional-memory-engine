import { useId, useRef, useState, useEffect, type FormEvent, type Ref } from 'react';
import type { DecisionApi, Identifier, MatchRequest, MatchResult, RelatedRecord } from '../../types/decision';
import type { EvidenceReference, Source } from '../../types/memory';
import { locatorLabel } from '../../utils/evidenceDisplay';
import { workspaceHref } from '../../utils/workspaceRoute';
import { EvidenceList } from './EvidenceList';
import { RouteLink, type FollowRoute } from './RouteLink';

const reasonLabel = { linked: 'Linked record', identifier: 'Matching asset or lot', text: 'Matching text' };

export interface MatchingProps {
  workspace: string;
  api: DecisionApi;
  sources: Source[];
  follow: FollowRoute;
}

export function recordHref(workspace: string, records: 'decisions' | 'incidents', record?: string, incident?: string) {
  return workspaceHref({ page: 'decisions', workspace, records, record, incident });
}

export function IdentifierFields({ items, onChange }: { items: Identifier[]; onChange: (items: Identifier[]) => void }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-semibold">Affected assets or lots</legend>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2">
          <select className="field" aria-label={`Identifier ${index + 1} type`} value={item.kind}
            onChange={(event) => onChange(items.map((current, i) => i === index ? { ...current, kind: event.target.value as Identifier['kind'] } : current))}>
            <option value="asset">Asset</option>
            <option value="lot">Lot</option>
          </select>
          <input className="field min-w-0" aria-label={`Identifier ${index + 1} value`} value={item.value} maxLength={120}
            onChange={(event) => onChange(items.map((current, i) => i === index ? { ...current, value: event.target.value } : current))} />
          <button className="action" type="button" aria-label={`Remove identifier ${index + 1}`}
            onClick={() => onChange(items.filter((_, i) => i !== index))}>Remove</button>
        </div>
      ))}
      {items.length < 12 && <button className="action" type="button"
        onClick={() => onChange([...items, { kind: 'asset', value: '' }])}>Add identifier</button>}
    </fieldset>
  );
}

export function Citations({ evidence, workspace, follow }: Pick<MatchingProps, 'workspace' | 'follow'> & { evidence: EvidenceReference[] }) {
  return evidence.length ? <EvidenceList items={evidence.map((reference) => ({ reference }))} workspace={workspace}
    label="Evidence passages" follow={follow} preview /> : <p className="text-sm text-copy">No passages attached.</p>;
}

function RelatedList({ workspace, kind, items, incidentId }: {
  workspace: string;
  kind: 'decisions' | 'incidents';
  items: RelatedRecord[];
  incidentId?: string;
}) {
  if (!items.length) return null;
  return <div>
    <h3 className="mb-2 text-sm font-semibold capitalize">{kind}</h3>
    <ul className="record-list">
      {items.map((item) => <li key={item.id}><RouteLink href={recordHref(workspace, kind, item.id, incidentId)} className="record-button justify-between">
        <span className="break-words">{item.title}</span>
        <span className="shrink-0 text-xs text-text-muted">{reasonLabel[item.reason]}</span>
      </RouteLink></li>)}
    </ul>
  </div>;
}

export function RecordMatching({ workspace, api, sources, follow, context, selected, onToggle, onPassages, headingRef }: MatchingProps & {
  context?: Pick<MatchRequest, 'decisionId' | 'incidentId' | 'identifiers'>;
  selected?: EvidenceReference[];
  onToggle?: (item: EvidenceReference) => void;
  onPassages?: (passages: EvidenceReference[]) => void;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const [question, setQuestion] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [result, setResult] = useState<MatchResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const heading = useId();

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (result) resultHeading.current?.focus({ preventScroll: true }); }, [result]);

  function clearResults() {
    setResult(undefined);
    onPassages?.([]);
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    clearResults();
    try {
      const matches = await api.matchRecords(workspace, {
        ...context, question: question.trim(), sourceIds: sourceId ? [sourceId] : undefined,
      }, controller.signal);
      if (!controller.signal.aborted) {
        setResult(matches);
        onPassages?.(matches.passages);
      }
    } catch {
      if (!controller.signal.aborted) setError('Couldn’t search for related records. Try again.');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  const hasResults = result && (result.passages.length > 0 || result.decisions.length > 0 || result.incidents.length > 0);
  const contextSearch = context?.decisionId || context?.incidentId || context?.identifiers?.length;
  return (
    <section className="space-y-4" aria-labelledby={heading}>
      <h2 className="section-title focus-target" id={heading} ref={headingRef} tabIndex={headingRef ? -1 : undefined}>Find related records and evidence</h2>
      <form onSubmit={(event) => void search(event)} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-sm font-semibold">Keywords or question
            <input className="field font-normal" value={question} onChange={(event) => { setQuestion(event.target.value); clearResults(); }}
              disabled={busy} maxLength={500} required={!contextSearch} />
          </label>
          <label className="grid min-w-0 gap-1 text-sm font-semibold">Documents to search
            <select className="field w-full font-normal" disabled={busy} value={sourceId}
              onChange={(event) => { setSourceId(event.target.value); clearResults(); }}>
              <option value="">All available documents</option>
              {sources.filter((source) => source.status === 'completed' && !source.archivedAt).map((source) =>
                <option key={source.id} value={source.id}>{source.title}</option>)}
            </select>
          </label>
        </div>
        <button type="submit" className="action" disabled={busy || (!contextSearch && !question.trim())}>
          {busy ? 'Searching…' : 'Find matches'}
        </button>
      </form>
      {busy && <p role="status" className="text-sm text-copy">Searching this workspace…</p>}
      {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
      {result && <div className="space-y-4">
        <h3 tabIndex={-1} ref={resultHeading} className="text-sm font-semibold">
          {hasResults ? 'Matching records and passages' : 'No matches'}
        </h3>
        {result.retrieval === 'keyword' && <p className="text-sm text-copy">Keyword search only.</p>}
        {result.retrieval === 'indexing' && <p className="text-sm text-copy">Semantic indexing is in progress. These results include keyword matches.</p>}
        {!hasResults && <p className="text-sm text-copy">Try an exact identifier, a distinctive phrase, or a different document.</p>}
        <RelatedList workspace={workspace} kind="decisions" items={result.decisions} incidentId={context?.incidentId} />
        <RelatedList workspace={workspace} kind="incidents" items={result.incidents} />
        {result.passages.length > 0 && (onToggle ? <ul className="record-list" aria-label="Matching passages">
          {result.passages.map((item) => {
            const attached = selected?.some(({ id }) => id === item.id);
            const available = attached || (selected?.length ?? 0) < 24;
            return <li key={item.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <Citations evidence={[item]} workspace={workspace} follow={follow} />
              <button type="button" className="action" aria-pressed={attached} disabled={!available}
                aria-label={`${attached ? 'Detach' : 'Attach'} passage from ${item.documentTitle}, ${locatorLabel(item) ?? item.id}`}
                onClick={() => onToggle(item)}>{attached ? 'Attached' : 'Attach'}</button>
            </li>;
          })}
        </ul> : <Citations evidence={result.passages} workspace={workspace} follow={follow} />)}
      </div>}
    </section>
  );
}

export function SelectedEvidence({ evidence, workspace, follow, onRemove }: Pick<MatchingProps, 'workspace' | 'follow'> & {
  evidence: EvidenceReference[];
  onRemove: (item: EvidenceReference) => void;
}) {
  return <div className="space-y-2">
    <h3 className="text-sm font-semibold">Attached passages <span className="font-normal text-text-muted">({evidence.length}/24)</span></h3>
    {evidence.length === 0 && <p className="text-sm text-copy">Find passages to attach them here.</p>}
    {evidence.map((item) => <div key={item.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <Citations evidence={[item]} workspace={workspace} follow={follow} />
      <button type="button" className="action" aria-label={`Remove passage from ${item.documentTitle}, ${locatorLabel(item) ?? item.id}`}
        onClick={() => onRemove(item)}>Remove</button>
    </div>)}
  </div>;
}
