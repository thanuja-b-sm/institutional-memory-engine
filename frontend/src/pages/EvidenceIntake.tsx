import { PageHeading } from '../components/common/PageHeading';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CloudUpload, FileText, X } from 'lucide-react';
import { RouteLink } from '../components/common/RouteLink';
import { ApiError } from '../services/api/apiClient';
import type { MemoryApi } from '../services/api/MemoryApi';
import { useRequest } from '../services/useRequest';
import type { IntakePolicy, IntakeSource, NoteSourceInput, UploadSourceInput } from '../types/memory';
import { workspaceHref } from '../utils/workspaceRoute';

type Outcome = { source?: IntakeSource; error?: string; progress?: number; working?: boolean };
type FileItem = Outcome & { id: number; file: File; delimiter?: ',' | ';'; validation?: string };

const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
function fileSize(bytes: number) {
  if (bytes >= 1_000_000) return `${decimal.format(bytes / 1_000_000)} MB`;
  if (bytes >= 1_000) return `${decimal.format(bytes / 1_000)} KB`;
  return `${bytes} B`;
}

function fileFormat(file: File) {
  return file.name.toLowerCase().split('.').at(-1) ?? '';
}

function intakeError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.isNetworkError) return 'Connection interrupted. Check your connection, then try again.';
    if (error.status === 401) return 'Sign in again to continue.';
    if (error.status === 403) return 'You do not have permission to add evidence in this workspace.';
    const detail = error.detail as { detail?: unknown } | undefined;
    if (typeof detail?.detail === 'string') return detail.detail;
    if (error.status === 413) return 'The request is too large. Choose a smaller file.';
  }
  return 'Couldn’t add this source. Try again.';
}

export function EvidenceIntake({ workspace, mode, heading, api, onUpload, onNote, sourceHref }: {
  workspace: string; mode: 'files' | 'note'; heading: React.RefObject<HTMLHeadingElement | null>;
  api: Pick<MemoryApi, 'getSourceLibrary'>;
  onUpload: (input: UploadSourceInput) => Promise<IntakeSource>;
  onNote: (input: NoteSourceInput) => Promise<IntakeSource>;
  sourceHref: (id: string) => string;
}) {
  const load = useCallback((signal: AbortSignal) => api.getSourceLibrary(workspace, { signal }), [api, workspace]);
  const { data, failed, retry } = useRequest(load);
  const [items, setItems] = useState<FileItem[]>([]);
  const [queueMessage, setQueueMessage] = useState('');
  const [note, setNote] = useState({ title: '', text: '' });
  const [noteOutcome, setNoteOutcome] = useState<Outcome>({});
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const action = useRef<AbortController | null>(null);
  const nextId = useRef(0);

  useEffect(() => () => action.current?.abort(), []);

  function updateFile(id: number, changes: Partial<FileItem>) {
    setItems((rows) => rows.map((item) => item.id === id ? { ...item, ...changes } : item));
  }

  async function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (action.current) return;
    const controller = new AbortController();
    action.current = controller;
    setBusy(true);
    try {
      await operation(controller.signal);
    } finally {
      action.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function addFiles(files: FileList | File[], policy: IntakePolicy) {
    if (action.current || !files.length) return;
    const room = Math.max(0, policy.queueFiles - items.length);
    setQueueMessage(files.length > room ? `You can queue ${policy.queueFiles} files at a time. Remove a file to make room.` : '');
    const selected = Array.from(files).slice(0, room).map((file): FileItem => {
      const format = fileFormat(file);
      const limit = policy.fileBytes[format];
      let validation: string | undefined;
      if (!limit) validation = 'Choose a PDF, TXT, CSV, or TSV file.';
      else if (!file.size) validation = 'This file is empty. Choose a file with content.';
      else if (file.size > limit) validation = `Over the ${fileSize(limit)} limit. Choose a smaller file.`;
      return { id: nextId.current++, file, delimiter: format === 'csv' ? ',' : undefined, validation };
    });
    setItems((rows) => [...rows, ...selected]);
  }

  async function upload(files: FileItem[], signal: AbortSignal) {
    for (const item of files) {
      if (signal.aborted) return;
      updateFile(item.id, { working: true, error: undefined, progress: undefined });
      try {
        const source = await onUpload({
          file: item.file, delimiter: item.delimiter, signal,
          onProgress: (progress) => { if (!signal.aborted) updateFile(item.id, { progress }); },
        });
        if (!signal.aborted) updateFile(item.id, { working: false, source, progress: undefined });
      } catch (error) {
        if (!signal.aborted) updateFile(item.id, { working: false, error: intakeError(error), progress: undefined });
      }
    }
  }

  async function saveNote(signal: AbortSignal) {
    setNoteOutcome({ working: true });
    try {
      const source = await onNote({ title: note.title, text: note.text, signal });
      if (!signal.aborted) setNoteOutcome({ source });
    } catch (error) {
      if (!signal.aborted) setNoteOutcome({ error: intakeError(error) });
    }
  }

  const queued = items.filter((item) => !item.source && !item.validation && !item.error);
  const noteBytes = new TextEncoder().encode(note.text).length;
  const addHref = (intake: 'files' | 'note') => workspaceHref({ page: 'documents', workspace, intake });

  return (
    <section className="ev-intake reading-column">
      <PageHeading title="Add evidence" headingRef={heading} />
      <nav className="workspace-tabs my-5" aria-label="Evidence type">
        {(['files', 'note'] as const).map((type) => (
          <RouteLink key={type} href={addHref(type)} aria-current={mode === type ? 'page' : undefined}>
            {type === 'files' ? 'Upload files' : 'Write or paste a note'}
          </RouteLink>
        ))}
      </nav>
      <p className="ev-hint mb-4">The configured external AI provider receives selected document text excerpts to create a summary and draft findings.</p>
      {failed && <p className="ev-message" role="alert">Couldn’t load upload limits. <button className="quiet-link" onClick={retry}>Try again</button></p>}
      {!failed && !data && <p className="ev-message" role="status">Loading intake…</p>}
      {data && (mode === 'files' ? (
        <>
          <div className="ev-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            event.preventDefault();
            addFiles(event.dataTransfer.files, data.policy);
          }}>
            <CloudUpload size={26} aria-hidden="true" />
            <div>
              <p className="ev-drop-title">Drop up to {data.policy.queueFiles} files here</p>
              <p>PDF {fileSize(data.policy.fileBytes.pdf)} / {data.policy.pdfPages.toLocaleString()} pages · TXT {fileSize(data.policy.fileBytes.txt)} · CSV {fileSize(data.policy.fileBytes.csv)} · TSV {fileSize(data.policy.fileBytes.tsv)}</p>
            </div>
            <input hidden type="file" aria-label="Choose files" ref={picker} accept=".pdf,.txt,.csv,.tsv" multiple
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files, data.policy);
                event.target.value = '';
              }} />
            <button className="action" type="button" disabled={busy} onClick={() => picker.current?.click()}>Choose files</button>
          </div>
          {queueMessage && <p className="ev-error" role="alert">{queueMessage}</p>}
          {items.length > 0 && <ul className="ev-queue" aria-label="Upload queue">
            {items.map((item) => <li key={item.id} className="ev-queue-row">
              <FileText className="ev-file-icon" size={20} aria-hidden="true" />
              <div className="ev-row-main">
                <strong>{item.file.name}</strong>
                <span>{fileSize(item.file.size)}</span>
                <IntakeOutcome outcome={{ ...item, error: item.validation ?? item.error }} workspace={workspace} sourceHref={sourceHref} showQueued />
              </div>
              <div className="ev-queue-tools">
                {item.delimiter && !item.source && !item.validation && <label className="ev-field">Delimiter
                  <select className="field min-h-11 min-w-0" value={item.delimiter} disabled={busy}
                    onChange={(event) => updateFile(item.id, { delimiter: event.target.value === ';' ? ';' : ',' })}>
                    <option value=",">Comma</option><option value=";">Semicolon</option>
                  </select>
                </label>}
                {item.error && <button type="button" className="action" disabled={busy}
                  onClick={() => void run((signal) => upload([item], signal))}>Retry</button>}
                <button className="action ev-queue-remove" type="button" disabled={busy} aria-label={`Remove ${item.file.name} from the queue`}
                  onClick={() => {
                    setItems((rows) => rows.filter(({ id }) => id !== item.id));
                    setQueueMessage('');
                  }}><X size={18} aria-hidden="true" /></button>
              </div>
            </li>)}
          </ul>}
          <div className="ev-actions ev-queue-actions">
            {queued.length > 0 && <button className="action action-primary" type="button" disabled={busy}
              onClick={() => void run((signal) => upload(queued, signal))}>Upload {queued.length} {queued.length === 1 ? 'file' : 'files'}</button>}
          </div>
        </>
      ) : (
        <form className="ev-note" onSubmit={(event) => {
          event.preventDefault();
          if (note.title.trim() && note.text.trim() && noteBytes <= data.policy.noteBytes) void run(saveNote);
        }}>
          <label className="ev-field">Title
            <input className="field min-h-11 min-w-0" maxLength={255} required value={note.title} disabled={busy}
              onChange={(event) => { setNote({ ...note, title: event.target.value }); setNoteOutcome({}); }} />
          </label>
          <label className="ev-field">Note
            <textarea className="field min-h-11 min-w-0" rows={11} required value={note.text} disabled={busy} aria-describedby="note-size"
              onChange={(event) => { setNote({ ...note, text: event.target.value }); setNoteOutcome({}); }} />
          </label>
          <p id="note-size" className={noteBytes > data.policy.noteBytes ? 'ev-error' : 'ev-hint'}>
            {noteBytes > data.policy.noteBytes ? 'Shorten the note. ' : ''}{fileSize(noteBytes)} of {fileSize(data.policy.noteBytes)}
          </p>
          <IntakeOutcome outcome={noteOutcome} workspace={workspace} sourceHref={sourceHref} />
          <div className="ev-actions">
            {!noteOutcome.source && <button type="submit" className="action action-primary"
              disabled={busy || !note.title.trim() || !note.text.trim() || noteBytes > data.policy.noteBytes}>Save note</button>}
            {noteOutcome.source && <button type="button" className="action" onClick={() => {
              setNote({ title: '', text: '' });
              setNoteOutcome({});
            }}>Write another note</button>}
          </div>
        </form>
      ))}
    </section>
  );
}

function IntakeOutcome({ outcome, workspace, sourceHref, showQueued = false }: {
  outcome: Outcome; workspace: string; sourceHref: (id: string) => string; showQueued?: boolean;
}) {
  if (outcome.error) return <p className="ev-error" role="alert">{outcome.error}</p>;
  if (outcome.working) return outcome.progress !== undefined && outcome.progress < 1
    ? <div className="ev-transfer"><span>Uploading</span><progress aria-label="Upload progress" max={1} value={outcome.progress} /></div>
    : <p role="status">{outcome.progress === 1 || !showQueued ? 'Preparing searchable text and AI findings…' : 'Starting upload…'}</p>;
  if (outcome.source) return <div className="ev-outcome" role="status">
    <span>{outcome.source.intakeOutcome === 'duplicate'
      ? outcome.source.archivedAt ? 'Already added · Archived' : 'Already added'
      : 'Ready for search'}</span>
    <RouteLink className="quiet-link" href={sourceHref(outcome.source.id)}>Open document <ArrowUpRight size={15} aria-hidden="true" /></RouteLink>
    {!outcome.source.archivedAt && outcome.source.status === 'completed' && (
      <RouteLink className="quiet-link" href={workspaceHref({ page: 'search', workspace, document: outcome.source.id })}>Find passages</RouteLink>
    )}
  </div>;
  return showQueued ? <p>Queued</p> : null;
}
