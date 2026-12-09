import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, FilePlus2, FileText, Search, Settings2 } from 'lucide-react';
import { RouteLink } from '../components/common/RouteLink';
import { PageHeading } from '../components/common/PageHeading';
import { OriginalActions } from '../components/common/OriginalActions';
import type { DocumentUpdate, IntakeSource, NoteSourceInput, Organization, Source, UploadSourceInput } from '../types/memory';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import { workspaceHref } from '../utils/workspaceRoute';
import { EvidenceIntake } from './EvidenceIntake';
import { PassageDetail } from './PassageDetail';
import { DocumentAnalysisPanel } from './DocumentAnalysisPanel';

type SourceApi = Pick<MemoryApi, 'getSource' | 'getSourceDownloadUrl' | 'getSourceLibrary' | 'getPassage'>;
type AnalysisApi = Pick<MemoryApi,
  'getDocumentAnalysis' | 'retryDocumentAnalysis' | 'updateDocumentFindingDraft' | 'approveDocumentFinding'>;

interface SourcesPageProps {
  activeOrg: Organization;
  isUploadAvailable: boolean;
  sourceApi: SourceApi;
  analysisApi?: AnalysisApi;
  sources: Source[];
  selectedId?: string;
  passageId?: string;
  citationBack?: { label: string; href: string };
  intake?: 'files' | 'note';
  onUploadSource: (input: UploadSourceInput) => Promise<IntakeSource>;
  onCreateNote: (input: NoteSourceInput) => Promise<IntakeSource>;
  onChangeDocument?: (id: string, changes: DocumentUpdate) => Promise<void>;
  onFindingApproved?: () => Promise<void>;
}

const formatDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function SourcesPage(props: SourcesPageProps) {
  const { activeOrg, isUploadAvailable, sourceApi, sources, selectedId, passageId, citationBack, intake } = props;
  const workspace = activeOrg.id;
  const libraryHref = workspaceHref({ page: 'documents', workspace });
  const addHref = workspaceHref({ page: 'documents', workspace, intake: 'files' });
  const sourceHref = (document: string) => workspaceHref({ page: 'documents', workspace, document });
  const showingPassage = selectedId !== undefined && passageId !== undefined;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [selectedId, Boolean(intake)]);

  return (
    <div className="evidence-surface">
      <div className="page">
        {(intake || selectedId) && <RouteLink
          href={showingPassage ? citationBack?.href ?? sourceHref(selectedId) : libraryHref}
          follow={showingPassage && citationBack ? () => window.history.back() : undefined}
          className="quiet-link mb-4 min-h-11">
          <ArrowLeft size={16} aria-hidden="true" /> {showingPassage ? citationBack?.label ?? 'Back to document' : 'Documents'}
        </RouteLink>}
        {intake && !isUploadAvailable ? (
          <PageHeading title="Add evidence">Only workspace editors can add evidence.</PageHeading>
        ) : intake ? (
          <EvidenceIntake workspace={workspace} mode={intake} heading={heading}
            api={sourceApi} sourceHref={sourceHref}
            onUpload={props.onUploadSource} onNote={props.onCreateNote} />
        ) : showingPassage ? (
          <PassageDetail key={JSON.stringify([selectedId, passageId])} workspace={workspace} sourceId={selectedId}
            passageId={passageId} api={sourceApi} />
        ) : selectedId ? (
          <SourceDetail key={selectedId} id={selectedId} workspace={workspace} api={sourceApi}
            initial={sources.find((source) => source.id === selectedId)} heading={heading}
            onChange={props.onChangeDocument} canReview={isUploadAvailable}
            onFindingApproved={props.onFindingApproved} analysisApi={props.analysisApi} />
        ) : (
          <>
            <PageHeading title="Documents" headingRef={heading} actions={isUploadAvailable && (
              <RouteLink className="action action-primary" href={addHref}>
                <FilePlus2 className="size-4" aria-hidden="true" /> Add evidence
              </RouteLink>
            )} />
            <SourceLibrary workspace={workspace} api={sourceApi} sourceHref={sourceHref} addHref={isUploadAvailable ? addHref : undefined} />
          </>
        )}
      </div>
    </div>
  );
}

function SourceLibrary({ workspace, api, sourceHref, addHref }: {
  workspace: string; api: SourceApi; sourceHref: (id: string) => string; addHref?: string;
}) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);

  return (
    <>
      <div className="ev-library-tools">
        <form role="search" className="ev-find" onSubmit={(event) => {
          event.preventDefault();
          setQuery(input.trim());
        }}>
          <label className="sr-only" htmlFor="source-query">Find by title or filename</label>
          <input className="field min-h-11 min-w-0 flex-1" id="source-query" placeholder="Find by title or filename" value={input}
            maxLength={255} onChange={(event) => {
              setInput(event.target.value);
              if (!event.target.value) setQuery('');
            }} />
          <button className="action" type="submit"><Search size={16} aria-hidden="true" /> Find</button>
        </form>
        <label className="ev-filter">Status
          <select className="field min-h-11 min-w-0" value={archived ? 'archived' : 'active'}
            onChange={(event) => setArchived(event.target.value === 'archived')}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </select>
        </label>
      </div>
      <LibraryResults key={JSON.stringify([query, archived])} {...{ workspace, api, query, archived, sourceHref, addHref }} />
    </>
  );
}

function LibraryResults({ workspace, api, query, archived, sourceHref, addHref }: {
  workspace: string; api: SourceApi; query: string; archived: boolean;
  sourceHref: (id: string) => string; addHref?: string;
}) {
  const load = useCallback((signal: AbortSignal) => api.getSourceLibrary(workspace, { signal, query, archived }), [api, workspace, query, archived]);
  const { data, failed, retry, update } = useRequest(load);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function loadMore() {
    if (!data?.nextCursor || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const next = await api.getSourceLibrary(workspace, { query, archived, cursor: data.nextCursor, signal: controller.signal });
      if (!controller.signal.aborted) update((page) => ({ ...next, sources: [...page.sources, ...next.sources] }));
    } catch {
      if (!controller.signal.aborted) setMoreError(true);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  if (failed) return <p role="alert" className="ev-message">Couldn’t load documents. <button className="quiet-link" onClick={retry}>Try again</button></p>;
  if (!data) return <p role="status" className="ev-message">Loading documents…</p>;
  if (!data.sources.length) return (
    <div className="ev-message">
      <h2>{query ? 'No matching documents' : archived ? 'No archived documents' : 'There are no documents in this workspace yet'}</h2>
      {query && <p>Try a different title or filename.</p>}
      {!query && !archived && addHref && <RouteLink className="quiet-link" href={addHref}>Add your first source</RouteLink>}
    </div>
  );

  return (
    <>
      <ul className="record-list" aria-label="Documents">
        {data.sources.map((source) => <li key={source.id}>
          <RouteLink className="record-button" href={sourceHref(source.id)}>
            <span className="record-icon"><FileText className="size-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-semibold">{source.title}</span>
              <span className="mt-1 block text-xs text-text-muted">{[
                source.fileType,
                formatDate.format(new Date(source.uploadedAt)),
                source.archivedAt ? 'Archived' : source.status === 'failed' ? 'Processing failed'
                  : source.status === 'completed' ? 'Ready to search' : 'Processing',
              ].join(' · ')}</span>
              {source.filename !== source.title && <span className="mt-1 block text-xs text-text-muted">{source.filename}</span>}
            </span>
            <ChevronRight className="size-4 shrink-0 text-link" aria-hidden="true" />
          </RouteLink>
        </li>)}
      </ul>
      {moreError && <p className="ev-error" role="alert">Couldn’t load more documents. Try again.</p>}
      {data.nextCursor && <button className="action ev-load-more" type="button" disabled={loadingMore} onClick={() => void loadMore()}>
        {loadingMore ? 'Loading…' : 'Load more'}
      </button>}
    </>
  );
}

function SourceDetail({ id, workspace, api, initial, heading, onChange, canReview, onFindingApproved, analysisApi }: {
  id: string; workspace: string; api: SourceApi; initial?: Source;
  heading: React.RefObject<HTMLHeadingElement | null>;
  onChange?: SourcesPageProps['onChangeDocument'];
  canReview: boolean;
  onFindingApproved?: () => Promise<void>;
  analysisApi?: AnalysisApi;
}) {
  const load = useCallback((signal: AbortSignal) => api.getSource(id, workspace, signal), [api, id, workspace]);
  const { data, failed, retry, update } = useRequest(load);
  const [edit, setEdit] = useState<'title' | 'archive'>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (edit) editForm.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, [edit]);
  const source = data ?? initial;
  useEffect(() => {
    if (source) heading.current?.focus({ preventScroll: true });
  }, [Boolean(source), heading]);

  async function save(changes: DocumentUpdate) {
    if (busy || !onChange) return;
    setError('');
    setBusy(true);
    try {
      await onChange(id, changes);
      update((document) => ({
        ...document, ...(changes.title ? { title: changes.title } : {}),
        archivedAt: changes.archived === undefined ? document.archivedAt : changes.archived ? new Date().toISOString() : null,
      }));
      setEdit(undefined);
    } catch {
      setError('Couldn’t update this document. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (failed) return <p className="ev-message" role="alert">This document couldn’t be opened. <button className="quiet-link" onClick={retry}>Try again</button></p>;
  if (!source) return <p className="ev-message" role="status">Loading document…</p>;
  return (
    <article className="ev-detail">
      <PageHeading title={source.title} headingRef={heading} actions={<>
        {source.status === 'completed' && !source.archivedAt && (
          <RouteLink className="action action-primary" href={workspaceHref({ page: 'search', workspace, document: id })}>
            <Search className="size-4" aria-hidden="true" /> Search in this source
          </RouteLink>
        )}
        {onChange && <details className="ev-menu">
          <summary className="action cursor-pointer"><Settings2 className="size-4" aria-hidden="true" /> Manage document</summary>
          <div className="ev-menu-items">
            <button type="button" onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              setEdit('title');
            }}>Edit title</button>
            <button type="button" onClick={(event) => {
              event.currentTarget.closest('details')?.removeAttribute('open');
              setEdit('archive');
            }}>{source.archivedAt ? 'Restore document' : 'Archive document'}</button>
          </div>
        </details>}
      </>} />
      <div className="ev-detail-meta">
        <span>{source.fileType}</span><span>{formatDate.format(new Date(source.uploadedAt))}</span>
        {source.archivedAt && <span>Archived</span>}
      </div>
      {source.filename !== source.title && <p className="ev-filename">{source.filename}</p>}
      {source.pagesWithoutText ? <p className="ev-message">{source.pagesWithoutText} {source.pagesWithoutText === 1 ? 'page has' : 'pages have'} no searchable text.</p> : null}
      {source.errorMessage && <p className="ev-error">{source.errorMessage}</p>}
      <div className="ev-actions">
        <OriginalActions source={source} downloadHref={api.getSourceDownloadUrl(id, workspace)} />
      </div>
      {edit && <form ref={editForm} className="ev-edit" aria-label={edit === 'title' ? 'Edit title' : 'Change archive status'} onSubmit={(event) => {
        event.preventDefault();
        if (edit === 'title') {
          const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
          if (!title) setError('Enter a document title.');
          else void save({ title });
        } else void save({ archived: !source.archivedAt });
      }}>
        {edit === 'title' ? <label className="ev-field">Title
          <input className="field min-h-11 min-w-0" name="title" maxLength={255} required defaultValue={source.title} />
        </label> : <p>{source.archivedAt ? 'Restore this document to make it available in search.' : 'Archiving removes this document from search and preserves existing links.'}</p>}
        {error && <p className="ev-error" role="alert">{error}</p>}
        <div className="ev-actions">
          <button className={`action ${edit === 'archive' && !source.archivedAt ? 'action-danger' : 'action-primary'}`} disabled={busy} type="submit">
            {edit === 'title' ? 'Save title' : source.archivedAt ? 'Restore document' : 'Archive document'}
          </button>
          <button className="action" type="button" disabled={busy} onClick={() => { setEdit(undefined); setError(''); }}>Cancel</button>
        </div>
      </form>}
      {analysisApi && <DocumentAnalysisPanel sourceId={id} workspace={workspace} api={analysisApi} canReview={canReview && !source.archivedAt}
        onFindingApproved={onFindingApproved} />}
    </article>
  );
}
