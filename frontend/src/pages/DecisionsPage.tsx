import { ArrowLeft, ChevronRight, Download, FilePlus2, Scale, Search, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { PageHeading, PageState } from '../components/common/PageHeading';
import { RouteLink } from '../components/common/RouteLink';
import { Citations, IdentifierFields, RecordMatching, SelectedEvidence, recordHref, type MatchingProps } from '../components/common/RecordMatching';
import { useRequest } from '../services/useRequest';
import type { AuditPacketFormat, DecisionDetail, DecisionFilters, DecisionSummary, Identifier } from '../types/decision';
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
    <RouteLink className="quiet-link mb-4 min-h-11" href={recordHref(workspace, kind, undefined, fromIncident)}><ArrowLeft className="size-4" aria-hidden="true" /> Back to {kind}</RouteLink>
    <PageHeading title={incident ? 'Log incident' : 'Draft a decision'} />
    <div className="section-space reading-column space-y-5">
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
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="action action-primary" form="new-record" disabled={busy || !title.trim()}>
          {busy ? 'Saving…' : incident ? 'Log incident' : 'Create draft'}
        </button>
        <RouteLink className="action" href={recordHref(workspace, kind, undefined, fromIncident)}>Cancel</RouteLink>
      </div>
    </div>
  </div>;
}

function statusLabel(record: DecisionSummary) {
  const status = record.status.charAt(0).toUpperCase() + record.status.slice(1);
  return [
    record.archivedAt ? 'Archived' : status,
    record.activeVersion && `Version ${record.activeVersion}`,
    record.hasOpenReview && !record.archivedAt && record.status !== 'draft' && 'Review open',
    record.reviewDue && !record.archivedAt && 'Review due',
    record.missingEvidence && 'No evidence attached',
  ].filter(Boolean).join(' · ');
}

function ExplorerFilters({ id, open, apply }: { id: string; open: boolean; apply: (filters: DecisionFilters) => void }) {
  const [fields, setFields] = useState<DecisionFilters>({});
  const [error, setError] = useState('');
  const textFilters = [['owner', 'Owner'], ['department', 'Department or process'], ['asset', 'Asset'], ['lot', 'Lot']] as const;
  const dates = [['effectiveFrom', 'Effective from'], ['effectiveTo', 'Effective through']] as const;
  return <form id={id} hidden={!open} aria-label="Decision filters" className="mb-4 space-y-4 rounded-xl border border-border-subtle bg-surface p-4 sm:p-5"
    onSubmit={(event) => {
      event.preventDefault();
      if (fields.effectiveFrom && fields.effectiveTo && fields.effectiveFrom > fields.effectiveTo) {
        setError('Enter an end date on or after the start date.');
        return;
      }
      setError('');
      apply(fields);
    }}>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="grid gap-1 text-sm font-semibold">Lifecycle
        <select className="field capitalize font-normal" value={fields.status ?? ''}
          onChange={(event) => setFields({ ...fields, status: event.target.value as DecisionFilters['status'] })}>
          <option value="">Any status</option>
          {['draft', 'scheduled', 'active', 'expired', 'revoked'].map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm font-semibold">Review
        <select className="field font-normal" value={fields.review ?? ''}
          onChange={(event) => setFields({ ...fields, review: event.target.value as DecisionFilters['review'] })}>
          <option value="">Any review state</option><option value="open">Open</option><option value="due">Due</option>
        </select>
      </label>
      {textFilters.map(([key, label]) => <label key={key} className="grid min-w-0 gap-1 text-sm font-semibold">{label}
        <input className="field font-normal" maxLength={key === 'asset' || key === 'lot' ? 120 : 255} value={fields[key] ?? ''}
          onChange={(event) => setFields({ ...fields, [key]: event.target.value })} /></label>)}
      {dates.map(([key, label]) => <label key={key} className="grid min-w-0 gap-1 text-sm font-semibold">{label}
        <input type="date" className="field min-w-0 font-normal" value={fields[key] ?? ''}
          onChange={(event) => setFields({ ...fields, [key]: event.target.value })} /></label>)}
    </div>
    <div className="flex flex-wrap gap-4">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-action"
        checked={fields.missingEvidence ?? false} onChange={(event) => setFields({ ...fields, missingEvidence: event.target.checked })} />Missing evidence</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-action"
        checked={fields.archived ?? false} onChange={(event) => setFields({ ...fields, archived: event.target.checked })} />Archived only</label>
    </div>
    {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className="action">Apply filters</button>
      <button type="button" className="action" onClick={() => { setFields({}); setError(''); apply({}); }}>Clear filters</button>
    </div>
  </form>;
}

function RecordsList({ incident, fromIncident, api, workspace, canEdit, ...rest }: RecordProps & {
  incident: boolean;
  fromIncident?: string;
}) {
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<DecisionFilters>({});
  const filterCount = Object.values(filters).filter(Boolean).length;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const matchingHeading = useRef<HTMLHeadingElement>(null);
  const kind = incident ? 'incidents' : 'decisions';
  const load = useCallback(async (signal: AbortSignal) => incident
    ? api.listIncidents(workspace, offset, signal) : api.listDecisions(workspace, offset, signal, filters),
    [api, incident, workspace, offset, filters]);
  const { data, failed, retry } = useRequest(load);
  const title = incident ? 'Incidents' : 'Decisions';
  const newHref = workspaceHref({ page: 'decisions', workspace, records: kind, create: true, incident: fromIncident });

  return <div className="page">
    <PageHeading title={title} actions={canEdit && <RouteLink className="action action-primary" href={newHref}>
      {incident ? <TriangleAlert className="size-4" aria-hidden="true" /> : <FilePlus2 className="size-4" aria-hidden="true" />}
      {incident ? 'Log incident' : 'Draft a decision'}
    </RouteLink>} />
    <div className="register-toolbar">
      <nav className="workspace-tabs" aria-label="Record lists">
        <RouteLink aria-current={!incident ? 'page' : undefined} href={recordHref(workspace, 'decisions', undefined, fromIncident)}>
          <Scale className="size-4" aria-hidden="true" /> Decisions
        </RouteLink>
        <RouteLink aria-current={incident ? 'page' : undefined} href={recordHref(workspace, 'incidents')}>
          <TriangleAlert className="size-4" aria-hidden="true" /> Incidents
        </RouteLink>
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="action hidden lg:inline-flex" onClick={() => matchingHeading.current?.focus()}>
          <Search className="size-4" aria-hidden="true" /> Find related records
        </button>
        {!incident && <button type="button" className="action" aria-expanded={filtersOpen} aria-controls={filterId}
          onClick={() => setFiltersOpen((open) => !open)}>
          <SlidersHorizontal className="size-4" aria-hidden="true" /> Filter decisions
          {filterCount > 0 && <span className="rounded-md bg-elevated px-1.5 text-xs tabular-nums text-copy">{filterCount}</span>}
        </button>}
      </div>
    </div>
    {fromIncident && <RouteLink className="quiet-link mt-4" href={recordHref(workspace, 'incidents', fromIncident)}>
      <ArrowLeft className="size-4" aria-hidden="true" /> Back to linked incident
    </RouteLink>}
    <div className="mt-4">
      <section aria-label={title}>
        {!incident && <ExplorerFilters id={filterId} open={filtersOpen} apply={(next) => { setOffset(0); setFilters(next); }} />}
        {filterCount > 0 && <p className="mb-3 text-sm text-copy" role="status">{filters.archived ? 'Showing archived decisions' : 'Decision filters applied'}</p>}
        {failed && <><p role="alert" className="text-sm text-feedback">Couldn’t load {kind}.</p>
          <button type="button" className="action mt-3" onClick={retry}>Try again</button></>}
        {!failed && !data && <p role="status" className="text-sm text-copy">Loading {kind}…</p>}
        {data?.length === 0 && <p className="text-sm text-copy">{offset ? 'No more records.' : incident ? 'No incidents logged yet.' : filterCount ? 'No decisions match these filters.' : 'No decisions drafted yet.'}</p>}
        {data && data.length > 0 && <ul className="record-list">
          {data.map((record) => <li key={record.id}>
            <RouteLink className="record-button" href={recordHref(workspace, kind, record.id, fromIncident)}>
              <span className="record-icon">{incident ? <TriangleAlert className="size-4" aria-hidden="true" />
                : <Scale className="size-4" aria-hidden="true" />}</span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block font-semibold">{record.title}</span>
                <span className="mt-1 block text-xs text-text-muted">{'occurredAt' in record ? displayDate(record.occurredAt)
                  : statusLabel(record)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-link" aria-hidden="true" />
            </RouteLink>
          </li>)}
        </ul>}
        {(offset > 0 || data?.length === PAGE_SIZE) && <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" className="action" disabled={offset === 0 || !data} onClick={() => setOffset(offset - PAGE_SIZE)}>Previous page</button>
          <button type="button" className="action" disabled={data?.length !== PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>Next page</button>
        </div>}
      </section>
      <div className="section-space border-t border-border-subtle pt-6">
        <div className="reading-column">
          <RecordMatching workspace={workspace} api={api} {...rest} context={{ incidentId: fromIncident }} headingRef={matchingHeading} />
        </div>
      </div>
    </div>
  </div>;
}

function IncidentRecord({ id, field, citationBack, ...matching }: RecordProps & { id: string; field?: string; citationBack?: string }) {
  const { workspace, api, follow, canEdit } = matching;
  const load = useCallback((signal: AbortSignal) => api.getIncident(workspace, id, signal), [api, workspace, id]);
  const { data, failed, retry } = useRequest(load);
  const focus = useRef<HTMLElement>(null);
  useEffect(() => { if (data && field) focus.current?.focus(); }, [data, field]);
  if (failed) return <PageState error retry={retry}>This incident couldn’t be opened.</PageState>;
  if (!data) return <PageState>Loading incident…</PageState>;
  return <div className="page">
    <RouteLink className="quiet-link mb-4 min-h-11" href={citationBack ?? recordHref(workspace, 'incidents')}>
      <ArrowLeft className="size-4" aria-hidden="true" /> {citationBack ? 'Back to Ask Memory' : 'Back to incidents'}
    </RouteLink>
    <div tabIndex={field === 'title' ? -1 : undefined}
      ref={field === 'title' ? (element) => { focus.current = element; } : undefined}>
      <PageHeading title={data.title} actions={<div className="flex flex-wrap items-center gap-2">
        <RouteLink href={workspaceHref({ page: 'knowledge', workspace, focalKind: 'incident', focalId: id })}
          className="action">Knowledge Map</RouteLink>
        {canEdit && <RouteLink href={recordHref(workspace, 'decisions', undefined, id)}
          className="action action-primary">Choose a decision to review</RouteLink>}
      </div>}>
        {displayDate(data.occurredAt)}
      </PageHeading>
    </div>
    <div className="section-space workspace-columns workspace-detail">
      <div className="space-y-5">
        <p className="whitespace-pre-wrap break-words text-copy" ref={field === 'description' ? (element) => { focus.current = element; } : undefined}
          tabIndex={field === 'description' ? -1 : undefined}>{data.description}</p>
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

function DecisionHistory({ data, workspace, follow }: Pick<MatchingProps, 'workspace' | 'follow'> & { data: DecisionDetail }) {
  return data.history.length > 0 ? <section className="section-space space-y-3 border-t border-border-subtle pt-6" aria-label="Review history">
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
  </section> : null;
}

function DecisionRecord({ id, fromIncident, version, field, citationBack, ...matching }: RecordProps & {
  id: string; fromIncident?: string; version?: string; field?: string; citationBack?: string;
}) {
  const { workspace, api, follow, canEdit } = matching;
  const load = useCallback((signal: AbortSignal) => api.getDecision(workspace, id, signal), [api, workspace, id]);
  const { data, failed, retry, update } = useRequest(load);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState<AuditPacketFormat | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [stale, setStale] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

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

  async function archive() {
    if (!data || busy) return;
    setBusy(true);
    setError('');
    try {
      const updated = await api.setDecisionArchived(workspace, id, !data.archivedAt);
      update(() => updated);
      setConfirmArchive(false);
      setSaved(updated.archivedAt ? 'Decision archived' : 'Decision restored');
    } catch (failure) {
      setError(showError(failure, 'Couldn’t change the archive status. Try again.'));
    } finally { setBusy(false); }
  }

  if (failed) return <PageState error retry={retry}>This decision couldn’t be opened.</PageState>;
  if (!data) return <PageState>Loading decision…</PageState>;
  const active = data.versions.find(({ number }) => number === data.activeVersion);
  const cited = version ? data.versions.find((item) => item.id === version) : undefined;
  const canArchive = canEdit && (data.archivedAt || ['draft', 'expired', 'revoked'].includes(data.status));
  const mayReview = canEdit && !data.archivedAt && (data.status === 'active' || data.status === 'scheduled');
  const publish = (result: NonNullable<DecisionDetail['openReview']>, refreshed?: DecisionDetail) => {
    if (refreshed) update(() => refreshed);
    else {
      setSaved(result.outcome ? outcomeLabel[result.outcome] : '');
      retry();
    }
  };

  if (version) return <div className="page">
    <RouteLink className="quiet-link mb-4 min-h-11" href={citationBack ?? recordHref(workspace, 'decisions', id, fromIncident)}>
      <ArrowLeft className="size-4" aria-hidden="true" /> {citationBack ? 'Back to Ask Memory' : 'Back to decision'}
    </RouteLink>
    {cited ? <div className="reading-column lg:max-w-none">
      <PageHeading title={cited.fields.title}>
        Approved version {cited.number}{active?.id !== cited.id ? ' · Historical'
          : data.status !== 'active' ? ` · ${data.status}` : ''}{data.archivedAt && ' · Archived'}
      </PageHeading>
      <div className="section-space space-y-5">
        <DecisionSnapshot fields={cited.fields} focusField={field} />
        <div><h2 className="section-title mb-3">Decision evidence</h2>
          <Citations evidence={cited.evidence} workspace={workspace} follow={follow} /></div>
      </div>
      <DecisionHistory data={data} workspace={workspace} follow={follow} />
    </div> : <PageState error>This version is unavailable.</PageState>}
  </div>;

  return <div className="page">
    <RouteLink className="quiet-link mb-4 min-h-11" href={recordHref(workspace, fromIncident ? 'incidents' : 'decisions', fromIncident)}>
      <ArrowLeft className="size-4" aria-hidden="true" /> {fromIncident ? 'Back to incident' : 'Back to decisions'}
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
      {mayReview && active && !data.openReview &&
        <button type="button" className="action action-primary" disabled={busy} onClick={() => void start()}>
          {busy ? 'Opening…' : fromIncident ? 'Review from this incident' : 'Start a review'}
        </button>}
    </div>}>
      {statusLabel(data)}
    </PageHeading>
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {active && <RouteLink className="quiet-link" href={workspaceHref({
        page: 'decisions', workspace, record: id, incident: fromIncident, version: active.id, field: 'rationale',
      })}>Why does this decision exist?</RouteLink>}
      {canArchive && (confirmArchive ? <>
        <button type="button" className="action action-danger" disabled={busy} onClick={() => void archive()}>Confirm archive</button>
        <button type="button" className="action" disabled={busy} onClick={() => setConfirmArchive(false)}>Cancel</button>
      </> : <button type="button" className="action" disabled={busy} onClick={() => {
        if (data.archivedAt) void archive();
        else setConfirmArchive(true);
      }}>{data.archivedAt ? 'Restore decision' : 'Archive decision'}</button>)}
    </div>
    {saved && <p role="status" className="mt-4 text-sm text-copy">{saved}.</p>}
    {error && <p role="alert" className="mt-4 text-sm text-feedback">{error}</p>}
    {stale && <button className="action mt-3" type="button" onClick={() => { setError(''); setStale(false); retry(); }}>Reload decision</button>}
    <div className="reading-column lg:max-w-none">
      {active && <section className="section-space space-y-5" aria-label="Active decision">
        <DecisionSnapshot fields={active.fields} />
        <div><h2 className="section-title mb-3">Decision evidence</h2>
          <Citations evidence={active.evidence} workspace={workspace} follow={follow} /></div>
      </section>}
      {data.openReview && <DecisionReview key={data.openReview.id} {...matching} decision={data} review={data.openReview} canEdit={canEdit && !data.archivedAt} onSave={publish} />}
      {!data.openReview && !data.archivedAt && <div className="reading-column section-space border-t border-border-subtle pt-6">
        <RecordMatching {...matching} context={{ decisionId: id, incidentId: fromIncident }} />
      </div>}
      <DecisionHistory data={data} workspace={workspace} follow={follow} />
      {data.archiveHistory.length > 0 && <section className="section-space space-y-3 border-t border-border-subtle pt-6">
        <h2 className="section-title">Archive history</h2>
        <ul className="record-list">{data.archiveHistory.map((event) => <li key={event.occurredAt} className="py-2 text-sm">
          {event.archived ? 'Archived' : 'Restored'} by {event.actorName} · {displayDate(event.occurredAt)}
        </li>)}</ul>
      </section>}
    </div>
  </div>;
}

export function DecisionsPage({ route, citationBack, ...props }: RecordProps & { route: WorkspaceRoute; citationBack?: string }) {
  const incident = route.records === 'incidents';
  if (route.create) {
    return props.canEdit ? <NewRecord {...props} incident={incident} fromIncident={route.incident} /> :
      <PageState error>Workspace editors can create records.</PageState>;
  }
  if (route.record) return incident ? <IncidentRecord id={route.record} {...props} field={route.field} citationBack={citationBack} /> :
    <DecisionRecord id={route.record} fromIncident={route.incident} version={route.version}
      field={route.field} citationBack={citationBack} {...props} />;
  return <RecordsList {...props} incident={incident} fromIncident={route.incident} />;
}
