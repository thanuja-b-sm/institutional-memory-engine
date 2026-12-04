import { RouteLink } from '../components/common/RouteLink';
import { useCallback, useRef, useState } from 'react';
import { ArrowRight, FileText, Upload } from 'lucide-react';
import { WorkspaceDialog } from '../components/common/WorkspaceDialog';
import { PageHeading } from '../components/common/PageHeading';
import type { DocumentUpdate, Organization, Source, UploadSourceInput } from '../types/memory';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import { navigate, workspaceHref } from '../utils/workspaceRoute';

interface SourcesPageProps {
  activeOrg: Organization;
  isUploadAvailable: boolean;
  sourceApi: Pick<MemoryApi, 'getSource' | 'getSourceDownloadUrl'>;
  sources: Source[];
  selectedId?: string;
  onUploadSource: (input: UploadSourceInput) => Promise<Source>;
  onChangeDocument?: (id: string, changes: DocumentUpdate) => Promise<void>;
}

export function SourcesPage({
  activeOrg, isUploadAvailable, sourceApi, sources, selectedId, onUploadSource, onChangeDocument,
}: SourcesPageProps) {
  const [archiveList, setArchiveList] = useState(false);
  const [department, setDepartment] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const requested = sources.find(({ id }) => id === selectedId);
  const showArchived = requested ? Boolean(requested.archivedAt) : archiveList;
  const visible = sources.filter(({ archivedAt }) => Boolean(archivedAt) === showArchived);
  const selection = selectedId ? requested : visible[0];
  const documentHref = (document?: string) => workspaceHref({ page: 'documents', workspace: activeOrg.id, document });

  const upload = async (files: FileList | null) => {
    if (!isUploadAvailable || uploading || !files?.length) return;
    if (files.length !== 1) {
      setUploadError('Choose one file at a time.');
      return;
    }
    setUploadError('');
    setUploading(true);
    try {
      const source = await onUploadSource({ file: files[0], department: department.trim() });
      navigate(documentHref(source.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setUploadError(message.match(/^HTTP (400|413|415|422): (.+)$/)?.[2] ?? 'Couldn’t upload the document. Try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="page">
      <PageHeading title="Documents" actions={sources.some(({ archivedAt }) => archivedAt) && (
        <button className="action" type="button" onClick={() => {
          setArchiveList(!showArchived);
          navigate(documentHref());
        }}>
          {showArchived ? 'Show active documents' : 'Show archived documents'}
        </button>
      )}>Read the source records or add a document of your own.</PageHeading>
      {isUploadAvailable && !showArchived && (
        <section
          aria-label="Upload a document"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void upload(event.dataTransfer.files); }}
          className="section-space rounded-xl border border-border-subtle bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Upload a document</h2>
              <p className="mt-1 text-sm text-text-muted">Drop one file here or choose a text-based PDF, TXT, or CSV.</p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-sm text-copy">
                Department (optional)
                <input value={department} maxLength={100} onChange={(event) => setDepartment(event.target.value)}
                  disabled={uploading}
                  className="field bg-canvas"
                />
              </label>
              <input ref={input} type="file" accept=".pdf,.txt,.csv" hidden disabled={uploading} onChange={(event) => {
                void upload(event.currentTarget.files);
                event.currentTarget.value = '';
              }} />
              <button type="button" disabled={uploading} onClick={() => input.current?.click()}
                className="action action-primary"
              >
                <Upload aria-hidden="true" className="size-4" />
                {uploading ? 'Reading file…' : 'Choose file'}
              </button>
            </div>
          </div>
          {uploadError && <p role="alert" className="mt-3 text-sm text-feedback">{uploadError}</p>}
        </section>
      )}

      {selection ? (
        <div className="workspace-columns section-space">
          <ul aria-label="Workspace documents" className="record-list">
            {visible.map((source) => (
              <li key={source.id}>
                <RouteLink
                  aria-current={selection.id === source.id ? 'true' : undefined}
                  href={documentHref(source.id)}
                  className="record-button items-start"
                >
                  <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-link" />
                  <span className="min-w-0 break-words">{source.title}</span>
                </RouteLink>
              </li>
            ))}
          </ul>
          <DocumentDetail key={selection.id} source={selection} workspace={activeOrg.id}
            sourceApi={sourceApi}
            onChangeDocument={onChangeDocument && (async (id, changes) => {
              await onChangeDocument(id, changes);
              if (changes.archived) {
                setArchiveList(false);
                navigate(documentHref(), true);
              }
            })}
          />
        </div>
      ) : (
        <p className="mt-5 text-copy">{selectedId ? 'This document is unavailable.' : showArchived ? 'There are no archived documents.' : 'There are no documents in this workspace yet.'}</p>
      )}
    </div>
  );
}

function DocumentDetail({ source, workspace, sourceApi, onChangeDocument }: {
  source: Source;
  workspace: string;
  sourceApi: SourcesPageProps['sourceApi'];
  onChangeDocument?: SourcesPageProps['onChangeDocument'];
}) {
  const load = useCallback(
    (signal: AbortSignal) => sourceApi.getSource(source.id, workspace, signal),
    [sourceApi, source.id, workspace],
  );
  const { data, failed, retry } = useRequest(load);
  const [editing, setEditing] = useState(false);
  const document = data ? { ...data, title: source.title, department: source.department, archivedAt: source.archivedAt } : source;
  const chunks = document.chunks ?? [];
  const linkedRecords = document.extractedEntities.flatMap((record) =>
    record.matchedEntityId ? [{ ...record, entityId: record.matchedEntityId }] : []);

  return (
    <article className="min-w-0" aria-labelledby="document-title">
      <h2 id="document-title" className="section-title break-words">{document.title}</h2>
      {(document.publisher || document.publicationDate) && (
        <p className="mt-2 text-sm text-text-muted">{[document.publisher, document.publicationDate].filter(Boolean).join(' · ')}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-4 text-sm text-link">
        {onChangeDocument && <button type="button" className="quiet-link" onClick={() => setEditing(true)}>
          {document.archivedAt ? 'Restore document' : 'Edit document'}
        </button>}
        {document.archivedAt && <span className="text-text-muted">Archived</span>}
        {document.status === 'completed' && !document.archivedAt && (
          <RouteLink href={workspaceHref({ page: 'compare', workspace, document: document.id })} className="quiet-link">Search this document</RouteLink>
        )}
        {document.hasOriginal && (
          <a href={sourceApi.getSourceDownloadUrl(document.id, workspace)} className="quiet-link">Download original</a>
        )}
        {document.sourceUrl && (
          <a href={document.sourceUrl} target="_blank" rel="noopener noreferrer" className="quiet-link">Open original document</a>
        )}
      </div>
      {failed ? (
        <p className="my-5 text-sm text-feedback" role="alert">
          Couldn’t load the document. <button className="text-link underline" type="button" onClick={retry}>Try again</button>
        </p>
      ) : !data && chunks.length === 0 ? (
        <p className="my-5 text-sm text-copy" role="status">Loading document…</p>
      ) : chunks.length > 0 ? (
        <ul className="record-list mt-5">
          {chunks.map((chunk) => (
            <li key={chunk.id} className="py-4">
              <p className="text-sm text-text-muted">
                {[
                  chunk.verbatim ? 'Source excerpt' : document.hasOriginal ? 'Extracted text' : 'Summary',
                  chunk.chapterSection,
                  chunk.pageNumber && `Page ${chunk.pageNumber}`,
                ].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-copy">{chunk.content}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="my-5 text-sm text-copy">{document.errorMessage || 'No text passages are available for this document.'}</p>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded text-copy">Document details</summary>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-copy">
          <dt>File</dt><dd className="break-words">{document.filename}</dd>
          <dt>Format</dt><dd>{document.fileType}</dd>
          {document.department && <><dt>Department</dt><dd>{document.department}</dd></>}
          {document.checksumSha256 && <><dt>SHA-256</dt><dd className="break-all">{document.checksumSha256}</dd></>}
          {document.retrievedAt && <><dt>Retrieved</dt><dd>{document.retrievedAt.slice(0, 10)}</dd></>}
        </dl>
        {document.citationText && <p className="mt-3 text-copy">{document.citationText}</p>}
      </details>
      {linkedRecords.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="w-fit cursor-pointer rounded text-copy">Linked records</summary>
          <ul className="mt-3 space-y-2">
            {linkedRecords.map((record) => (
              <li key={record.code}>
                <RouteLink href={workspaceHref({ page: 'connections', workspace, record: record.entityId })}
                  className="inline-flex items-center gap-2 text-left text-link hover:underline"
                >
                  {record.name}<ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </RouteLink>
              </li>
            ))}
          </ul>
        </details>
      )}
      {editing && onChangeDocument && <DocumentEditor document={document}
        onSave={(changes) => onChangeDocument(document.id, changes)} onClose={() => setEditing(false)} />}
    </article>
  );
}

function DocumentEditor({ document, onSave, onClose }: {
  document: Source;
  onSave: (changes: DocumentUpdate) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(document.title);
  const [department, setDepartment] = useState(document.department === 'Unassigned' ? '' : document.department);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(changes: DocumentUpdate) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onSave(changes);
      onClose();
    } catch {
      setError('Couldn’t update the document. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog title={document.archivedAt ? 'Restore document' : 'Edit document'} onClose={onClose} busy={busy}>
      <form className="mt-5 grid gap-4" onSubmit={(event) => {
        event.preventDefault();
        if (title.trim()) void save({ title: title.trim(), department: department.trim() || null });
      }}>
        {document.archivedAt ? (
          <p className="text-sm text-copy">Restore this document to make it available in search again.</p>
        ) : <>
          <label className="grid gap-2 text-sm font-semibold">
            Title
            <input className="field font-normal" required maxLength={255}
              value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="grid gap-2 text-sm font-semibold">
            Department (optional)
            <input className="field font-normal" maxLength={100}
              value={department} onChange={(event) => setDepartment(event.target.value)} />
          </label>
        </>}
        {error && <p role="alert" className="text-sm text-feedback">{error}</p>}
        <div className="flex flex-wrap gap-3">
          {!document.archivedAt && <button type="submit" disabled={busy || !title.trim()} className="action action-primary">Save changes</button>}
          <button type="button" disabled={busy} className="action"
            onClick={() => void save({ archived: !document.archivedAt })}>
            {document.archivedAt ? 'Restore document' : 'Archive document'}
          </button>
        </div>
        {!document.archivedAt && <p className="text-sm text-text-muted">Archiving removes this document from search and keeps existing citations available.</p>}
      </form>
    </WorkspaceDialog>
  );
}
