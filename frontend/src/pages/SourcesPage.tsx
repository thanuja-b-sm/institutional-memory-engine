import { useCallback, useRef, useState } from 'react';
import { ArrowRight, FileText, Upload } from 'lucide-react';
import type { Organization, Source, UploadSourceInput } from '../types/memory';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';

interface SourcesPageProps {
  activeOrg: Organization;
  isUploadAvailable: boolean;
  sourceApi: Pick<MemoryApi, 'getSource' | 'getSourceDownloadUrl'>;
  sources: Source[];
  onUploadSource: (input: UploadSourceInput) => Promise<Source>;
  onInspectEntityInGraph: (entityId: string) => void;
}

export function SourcesPage({
  activeOrg, isUploadAvailable, sourceApi, sources, onUploadSource, onInspectEntityInGraph,
}: SourcesPageProps) {
  const [selectedId, setSelectedId] = useState('');
  const [department, setDepartment] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const selection = sources.find(({ id }) => id === selectedId) ?? sources[0];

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
      setSelectedId(source.id);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message.replace(/^HTTP \d+: /, '') : 'Couldn’t upload the document.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <h1 className="text-3xl font-semibold">Documents</h1>
      {isUploadAvailable && (
        <section
          aria-label="Upload a document"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); void upload(event.dataTransfer.files); }}
          className="my-6 rounded-xl border border-dashed border-border-subtle bg-surface p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Upload a document</h2>
              <p className="mt-1 text-sm text-[#AAB7CA]">Drop one file here or choose a text-based PDF, TXT, or CSV.</p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="grid gap-1 text-sm text-[#BCC8D8]">
                Department (optional)
                <input value={department} maxLength={100} onChange={(event) => setDepartment(event.target.value)}
                  disabled={uploading}
                  className="h-9 rounded-md border border-border-subtle bg-canvas px-2 text-text-main"
                />
              </label>
              <input ref={input} type="file" accept=".pdf,.txt,.csv" hidden disabled={uploading} onChange={(event) => {
                void upload(event.currentTarget.files);
                event.currentTarget.value = '';
              }} />
              <button type="button" disabled={uploading} onClick={() => input.current?.click()}
                className="inline-flex h-9 items-center gap-2 rounded-md bg-[#B4C8FF] px-3 text-sm font-semibold text-[#101C33] hover:bg-[#D1DEFF] disabled:opacity-65"
              >
                <Upload aria-hidden="true" className="size-4" />
                {uploading ? 'Reading file…' : 'Choose file'}
              </button>
            </div>
          </div>
          {uploadError && <p role="alert" className="mt-3 text-sm text-[#F9A4AA]">{uploadError}</p>}
        </section>
      )}

      {selection ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <ul aria-label="Workspace documents" className="divide-y divide-border-subtle border-y border-border-subtle">
            {sources.map((source) => (
              <li key={source.id}>
                <button
                  aria-current={selection.id === source.id ? 'true' : undefined}
                  onClick={() => setSelectedId(source.id)}
                  type="button"
                  className="flex w-full items-start gap-3 rounded px-3 py-3 text-left text-sm leading-snug hover:bg-surface aria-[current=true]:bg-elevated aria-[current=true]:font-semibold"
                >
                  <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#89ABFF]" />
                  <span className="min-w-0 break-words">{source.title}</span>
                </button>
              </li>
            ))}
          </ul>
          <DocumentDetail key={selection.id} source={selection} workspace={activeOrg.id}
            sourceApi={sourceApi} onInspectEntityInGraph={onInspectEntityInGraph}
          />
        </div>
      ) : (
        <p className="mt-5 text-[#BCC8D8]">There are no documents in this workspace yet.</p>
      )}
    </div>
  );
}

function DocumentDetail({ source, workspace, sourceApi, onInspectEntityInGraph }: {
  source: Source;
  workspace: string;
  sourceApi: SourcesPageProps['sourceApi'];
  onInspectEntityInGraph: SourcesPageProps['onInspectEntityInGraph'];
}) {
  const load = useCallback(
    (signal: AbortSignal) => sourceApi.getSource(source.id, workspace, signal),
    [sourceApi, source.id, workspace],
  );
  const { data, failed, retry } = useRequest(load);
  const document = data ?? source;
  const chunks = document.chunks ?? [];
  const linkedRecords = document.extractedEntities.filter(({ matchedEntityId }) => matchedEntityId);

  return (
    <article className="min-w-0" aria-labelledby="document-title">
      <h2 id="document-title" className="break-words text-xl font-semibold leading-snug">{document.title}</h2>
      {(document.publisher || document.publicationDate) && (
        <p className="mt-2 text-sm text-[#AAB7CA]">{[document.publisher, document.publicationDate].filter(Boolean).join(' · ')}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-4 text-sm text-[#A9C1FF]">
        {document.hasOriginal && (
          <a href={sourceApi.getSourceDownloadUrl(document.id, workspace)} className="hover:underline">Download original</a>
        )}
        {document.sourceUrl && (
          <a href={document.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">Open original document</a>
        )}
      </div>
      {failed ? (
        <p className="my-5 text-sm text-[#F9A4AA]" role="alert">
          Couldn’t load the document. <button className="text-[#A9C1FF] underline" type="button" onClick={retry}>Try again</button>
        </p>
      ) : !data && chunks.length === 0 ? (
        <p className="my-5 text-sm text-[#BCC8D8]" role="status">Loading document…</p>
      ) : chunks.length > 0 ? (
        <ul className="mt-5 divide-y divide-border-subtle border-y border-border-subtle">
          {chunks.map((chunk) => (
            <li key={chunk.id} className="py-4">
              <p className="text-sm text-[#AAB7CA]">
                {[
                  chunk.verbatim ? 'Source excerpt' : document.hasOriginal ? 'Extracted text' : 'Summary',
                  chunk.chapterSection,
                  chunk.pageNumber && `Page ${chunk.pageNumber}`,
                ].filter(Boolean).join(' · ')}
              </p>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#D4DEEB]">{chunk.content}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="my-5 text-sm text-[#BCC8D8]">{document.errorMessage || 'No text passages are available for this document.'}</p>
      )}
      <details className="mt-5 text-sm">
        <summary className="w-fit cursor-pointer rounded text-[#BCC8D8]">Document details</summary>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[#BCC8D8]">
          <dt>File</dt><dd className="break-words">{document.filename}</dd>
          <dt>Format</dt><dd>{document.fileType}</dd>
          {document.department && <><dt>Department</dt><dd>{document.department}</dd></>}
          {document.checksumSha256 && <><dt>SHA-256</dt><dd className="break-all">{document.checksumSha256}</dd></>}
          {document.retrievedAt && <><dt>Retrieved</dt><dd>{document.retrievedAt.slice(0, 10)}</dd></>}
        </dl>
        {document.citationText && <p className="mt-3 text-[#BCC8D8]">{document.citationText}</p>}
      </details>
      {linkedRecords.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="w-fit cursor-pointer rounded text-[#BCC8D8]">Linked records</summary>
          <ul className="mt-3 space-y-2">
            {linkedRecords.map((record) => (
              <li key={record.code}>
                <button type="button" onClick={() => { if (record.matchedEntityId) onInspectEntityInGraph(record.matchedEntityId); }}
                  className="inline-flex items-center gap-2 text-left text-[#A9C1FF] hover:underline"
                >
                  {record.name}<ArrowRight aria-hidden="true" className="size-4 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
