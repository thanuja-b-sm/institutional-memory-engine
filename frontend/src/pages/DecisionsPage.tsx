import { useCallback, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { RouteLink } from '../components/common/RouteLink';
import { Citations, IdentifierFields, RecordMatching, SelectedEvidence, recordHref, type MatchingProps } from '../components/common/RecordMatching';
import { useRequest } from '../services/useRequest';
import type { AuditPacketFormat, DecisionDetail, Identifier } from '../types/decision';
import type { EvidenceReference } from '../types/memory';
import { navigate, workspaceHref, type WorkspaceRoute } from '../utils/workspaceRoute';
import { DecisionReview, DecisionSnapshot, displayDate, outcomeLabel, showError, togglePassage } from './DecisionReview';

const PAGE_SIZE = 25;

type RecordProps = MatchingProps & { canEdit: boolean };

function NewRecord({ incident, fromIncident, ...matching }: RecordProps & { incident: boolean; fromIncident?: string }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [occurred, setOccurred] = useState('');
  const [identifiers, setIdentifiers] = useState<Identifier[]>([]);
  const [evidence, setEvidence] = useState<EvidenceReference[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { workspace, api, follow } = matching;
  const kind = incident ? 'incidents' : 'decisions';

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const created = incident ? await api.logIncident(workspace, {
        title, description, occurredAt: new Date(occurred).toISOString(),
        identifiers: identifiers.filter(({ value }) => value.trim()),
        passageIds: evidence.flatMap(({ sourceChunkId }) => sourceChunkId == null ? [] : [sourceChunkId]),
      }) : await api.createDecision(workspace, title, fromIncident);
      navigate(recordHref(workspace, kind, created.id), true);
    } catch (failure) { setError(showError(failure, 'Couldn’t save the record. Try again.')); }
    finally { setBusy(false); }
  }

  return <div className="page">
    <RouteLink className="quiet-link mb-4" href={recordHref(workspace, kind, undefined, fromIncident)}>Back to {kind}</RouteLink>
    <PageHeading title={incident ? 'Log incident' : 'Draft a decision'} />
    <div className="section-space max-w-3xl space-y-5">
      <form id="new-record" className="space-y-4" onSubmit={(event) => void save(event)}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="grid gap-1 text-sm font-semibold">Title
            <input className="field font-normal" required maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          {incident && <>
            <label className="grid gap-1 text-sm font-semibold">What happened
              <textarea className="field min-h-24 font-normal" required maxLength={6000}
                value={description} onChange={(event) => setDescription(event.target.value)} /></label>
            <label className="grid w-fit gap-1 text-sm font-semibold">When it occurred (local time)
              <input type="datetime-local" required className="field font-normal"
                value={occurred} onChange={(event) => setOccurred(event.target.value)} /></label>
            <IdentifierFields items={identifiers} onChange={setIdentifiers} />
          </>}
        </fieldset>
      </form>
      {incident && <>
        <SelectedEvidence evidence={evidence} workspace={workspace} follow={follow}
          onRemove={(item) => { if (!busy) setEvidence((items) => togglePassage(items, item)); }} />
        <RecordMatching {...matching} context={{ identifiers: identifiers.filter(({ value }) => value.trim()) }}
          selected={evidence} onToggle={(item) => { if (!busy) setEvidence((items) => togglePassage(items, item)); }} />
      </>}
      {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
      <button type="submit" className="action action-primary" form="new-record" disabled={busy || !title.trim()}>
        {busy ? 'Saving…' : incident ? 'Log incident' : 'Create draft'}
      </button>
    </div>
  </div>;
}

function RecordsList({ incident, fromIncident, api, workspace, canEdit, ...rest }: RecordProps & {
  incident: boolean;
  fromIncident?: string;
}) {
  const [offset, setOffset] = useState(0);
  const kind = incident ? 'incidents' : 'decisions';
  const load = useCallback(async (signal: AbortSignal) => incident
    ? api.listIncidents(workspace, offset, signal) : api.listDecisions(workspace, offset, signal),
    [api, incident, workspace, offset]);
  const { data, failed, retry } = useRequest(load);
  const title = incident ? 'Incidents' : 'Decisions';
  const newHref = workspaceHref({ page: 'decisions', workspace, records: kind, create: true, incident: fromIncident });

  return <div className="page">
    <PageHeading title={title} actions={canEdit && <RouteLink className="action action-primary" href={newHref}>
      {incident ? 'Log incident' : 'Draft a decision'}
    </RouteLink>} />
    <nav className="mt-4 flex flex-wrap gap-4" aria-label="Record lists">
      <RouteLink className="quiet-link" aria-current={!incident ? 'page' : undefined} href={recordHref(workspace, 'decisions', undefined, fromIncident)}>Decisions</RouteLink>
      <RouteLink className="quiet-link" aria-current={incident ? 'page' : undefined} href={recordHref(workspace, 'incidents')}>Incidents</RouteLink>
    </nav>
    {fromIncident && <RouteLink className="quiet-link mt-4" href={recordHref(workspace, 'incidents', fromIncident)}>Back to linked incident</RouteLink>}
    <div className="section-space grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <section aria-label={title}>
        {failed && <><p role="alert" className="text-sm text-feedback">Couldn’t load {kind}.</p>
          <button type="button" className="action mt-3" onClick={retry}>Try again</button></>}
        {!failed && !data && <p role="status" className="text-sm text-copy">Loading {kind}…</p>}
        {data?.length === 0 && <p className="text-sm text-copy">{offset ? 'No more records.' : incident ? 'No incidents logged yet.' : 'No decisions drafted yet.'}</p>}
        {data && data.length > 0 && <ul className="record-list">
          {data.map((record) => <li key={record.id}>
            <RouteLink className="record-button flex-wrap justify-between" href={recordHref(workspace, kind, record.id, fromIncident)}>
              <span className="break-words font-semibold">{record.title}</span>
              <span className="text-xs text-text-muted">{'occurredAt' in record ? displayDate(record.occurredAt) :
                record.activeVersion === null ? 'Draft' : `Version ${record.activeVersion}${record.hasOpenReview ? ' · Review open' : ''}`}</span>
            </RouteLink>
          </li>)}
        </ul>}
        {(offset > 0 || data?.length === PAGE_SIZE) && <div className="mt-3 flex gap-3">
          <button type="button" className="action" disabled={offset === 0 || !data} onClick={() => setOffset(offset - PAGE_SIZE)}>Previous page</button>
          <button type="button" className="action" disabled={data?.length !== PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>Next page</button>
        </div>}
      </section>
      <RecordMatching workspace={workspace} api={api} {...rest} context={{ incidentId: fromIncident }} />
    </div>
  </div>;
}

function IncidentRecord({ id, ...matching }: RecordProps & { id: string }) {
  const { workspace, api, follow, canEdit } = matching;
  const load = useCallback((signal: AbortSignal) => api.getIncident(workspace, id, signal), [api, workspace, id]);
  const { data, failed, retry } = useRequest(load);
  if (failed) return <PageState error retry={retry}>This incident couldn’t be opened.</PageState>;
  if (!data) return <PageState>Loading incident…</PageState>;
  return <div className="page">
    <RouteLink className="quiet-link mb-4" href={recordHref(workspace, 'incidents')}>Back to incidents</RouteLink>
    <PageHeading title={data.title} actions={canEdit && <RouteLink href={recordHref(workspace, 'decisions', undefined, id)}
      className="action action-primary">Choose a decision to review</RouteLink>}>
      {displayDate(data.occurredAt)}
    </PageHeading>
    <div className="section-space workspace-columns workspace-detail">
      <div className="space-y-5">
        <p className="whitespace-pre-wrap break-words text-copy">{data.description}</p>
        {data.identifiers.length > 0 && <p className="break-words text-sm text-copy">{data.identifiers.map(({ kind, value }) =>
          `${kind === 'asset' ? 'Asset' : 'Lot'} ${value}`).join(', ')}</p>}
        <h2 className="section-title">Incident evidence</h2>
        <Citations evidence={data.evidence} workspace={workspace} follow={follow} />
        {data.decisions.length > 0 && <section>
          <h2 className="section-title mb-3">Linked decisions</h2>
          <ul className="record-list">{data.decisions.map((decision) => <li key={decision.id}>
            <RouteLink href={recordHref(workspace, 'decisions', decision.id, id)} className="record-button break-words">{decision.title}</RouteLink>
          </li>)}</ul>
        </section>}
      </div>
      <RecordMatching {...matching} context={{ incidentId: id }} />
    </div>
  </div>;
}

function DecisionRecord({ id, fromIncident, ...matching }: RecordProps & { id: string; fromIncident?: string }) {
  const { workspace, api, follow, canEdit } = matching;
  const load = useCallback((signal: AbortSignal) => api.getDecision(workspace, id, signal), [api, workspace, id]);
  const { data, failed, retry, update } = useRequest(load);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<AuditPacketFormat | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [stale, setStale] = useState(false);

  async function exportPacket(format: AuditPacketFormat) {
    if (exporting) return;
    setExporting(format);
    setError('');
    setSaved('');
    try {
      const { blob, filename } = await api.downloadDecisionAuditPacket(workspace, id, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setSaved(`Audit packet exported (${format === 'markdown' ? 'Markdown' : 'JSON'})`);
    } catch (failure) {
      setError(showError(failure, 'Couldn’t export the audit packet. Try again.'));
    } finally { setExporting(null); }
  }

  async function start() {
    if (busy) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const opened = await api.startDecisionReview(workspace, id, fromIncident);
      update((decision) => ({ ...decision, openReview: opened, hasOpenReview: true }));
      setStale(false);
    } catch (failure) {
      setError(showError(failure, 'Couldn’t start the review. Try again.'));
      setStale(failure instanceof Error && failure.message.includes('already open'));
    } finally { setBusy(false); }
  }

  if (failed) return <PageState error retry={retry}>This decision couldn’t be opened.</PageState>;
  if (!data) return <PageState>Loading decision…</PageState>;
  const active = data.versions.find(({ number }) => number === data.activeVersion);
  const publish = (result: NonNullable<DecisionDetail['openReview']>, refreshed?: DecisionDetail) => {
    if (refreshed) update(() => refreshed);
    else {
      setSaved(result.outcome ? outcomeLabel[result.outcome] : '');
      retry();
    }
  };

  return <div className="page">
    <RouteLink className="quiet-link mb-4" href={recordHref(workspace, fromIncident ? 'incidents' : 'decisions', fromIncident)}>
      {fromIncident ? 'Back to incident' : 'Back to decisions'}
    </RouteLink>
    <PageHeading title={data.title} actions={<div className="flex flex-wrap items-center gap-3">
      <button type="button" className="action" disabled={exporting !== null}
        aria-label="Export audit packet as Markdown" onClick={() => void exportPacket('markdown')}>
        <Download size={16} aria-hidden="true" /> {exporting === 'markdown' ? 'Exporting .md…' : 'Export .md'}
      </button>
      <button type="button" className="action" disabled={exporting !== null}
        aria-label="Export audit packet as JSON" onClick={() => void exportPacket('json')}>
        <Download size={16} aria-hidden="true" /> {exporting === 'json' ? 'Exporting .json…' : 'Export .json'}
      </button>
      {canEdit && active && !data.openReview &&
        <button type="button" className="action action-primary" disabled={busy} onClick={() => void start()}>
          {busy ? 'Opening…' : fromIncident ? 'Review from this incident' : 'Start a review'}
        </button>}
    </div>}>
      {active ? `Active version ${active.number}` : 'Draft decision'}
    </PageHeading>
    {saved && <p role="status" className="mt-4 text-sm text-copy">{saved}.</p>}
    {error && <p role="alert" className="mt-4 text-sm text-feedback">{error}</p>}
    {stale && <button className="action mt-3" type="button" onClick={() => { setError(''); setStale(false); retry(); }}>Reload decision</button>}
    <div className="max-w-4xl">
      {active && <section className="section-space space-y-5" aria-label="Active decision">
        <DecisionSnapshot fields={active.fields} />
        <div><h2 className="section-title mb-3">Decision evidence</h2>
          <Citations evidence={active.evidence} workspace={workspace} follow={follow} /></div>
      </section>}
      {data.openReview && <DecisionReview key={data.openReview.id} {...matching} decision={data} review={data.openReview} onSave={publish} />}
      {!data.openReview && <div className="section-space">
        <RecordMatching {...matching} context={{ decisionId: id, incidentId: fromIncident }} />
      </div>}
      {data.history.length > 0 && <section className="section-space space-y-3 border-t border-border-subtle pt-6" aria-label="Review history">
        <h2 className="section-title">Review history</h2>
        {data.history.map((review) => {
          const version = data.versions.find((item) => item.id === (review.approvedVersionId ?? review.baseVersionId));
          return <details key={review.id} className="rounded-lg border border-border-subtle bg-surface p-4">
            <summary className="cursor-pointer break-words text-sm font-semibold">
              {review.outcome && outcomeLabel[review.outcome]}{version && ` · Version ${version.number}`}
              {review.closedAt && ` · ${displayDate(review.closedAt)}`}
            </summary>
            <div className="mt-4 space-y-4">
              <p className="text-sm font-semibold">{review.reviewerName}</p>
              <p className="whitespace-pre-wrap break-words text-sm text-copy">{review.reason}</p>
              {review.incidentId && <RouteLink className="quiet-link" href={recordHref(workspace, 'incidents', review.incidentId)}>Open linked incident</RouteLink>}
              {version && <>
                {version.fields.title !== data.title && <h3 className="font-semibold">{version.fields.title}</h3>}
                <DecisionSnapshot fields={version.fields} />
              </>}
              <Citations evidence={review.evidence} workspace={workspace} follow={follow} />
            </div>
          </details>;
        })}
      </section>}
    </div>
  </div>;
}

export function DecisionsPage({ route, ...props }: RecordProps & { route: WorkspaceRoute }) {
  const incident = route.records === 'incidents';
  if (route.create) {
    return props.canEdit ? <NewRecord {...props} incident={incident} fromIncident={route.incident} /> :
      <PageState error>Workspace editors can create records.</PageState>;
  }
  if (route.record) return incident ? <IncidentRecord id={route.record} {...props} /> :
    <DecisionRecord id={route.record} fromIncident={route.incident} {...props} />;
  return <RecordsList {...props} incident={incident} fromIncident={route.incident} />;
}
