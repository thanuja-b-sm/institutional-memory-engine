import { useState, type FormEvent } from 'react';
import type { FindingWrite } from '../../types/memory';
import { WorkspaceDialog } from './WorkspaceDialog';

export interface PassageChoice {
  id: number;
  label: string;
  excerpt?: string;
}

interface FindingEditorProps {
  title?: string;
  summary?: string;
  passages?: PassageChoice[];
  editing?: boolean;
  onSave: (input: FindingWrite) => Promise<void>;
  onClose: () => void;
}

export function FindingEditor({
  title: initialTitle = '', summary: initialSummary = '', passages, editing, onSave, onClose,
}: FindingEditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [summary, setSummary] = useState(initialSummary);
  const [included, setIncluded] = useState(() => passages?.map(({ id }) => id) ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || !summary.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onSave({ title: title.trim(), summary: summary.trim(), chunkIds: passages ? included : undefined });
      onClose();
    } catch {
      setError('Couldn’t save this finding. Check that its source passages are available.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceDialog title={editing ? 'Edit finding' : 'New finding'} onClose={onClose} busy={busy}>
      <form onSubmit={(event) => void submit(event)} className="mt-5 grid gap-4">
        <label className="grid gap-2 text-sm font-semibold">
          Title
          <input className="field font-normal" required maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="grid gap-2 text-sm font-semibold">
          Finding
          <textarea className="field min-h-28 resize-y font-normal" required maxLength={8000}
            value={summary} onChange={(event) => setSummary(event.target.value)} />
        </label>
        {!!passages?.length && (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold">Supporting passages</legend>
            <ul className="record-list">
              {passages.map(({ id, label, excerpt }) => (
                <li key={id}>
                  <label className="record-button items-start">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-action"
                      checked={included.includes(id)} onChange={(event) => setIncluded((current) =>
                        event.target.checked ? [...current, id] : current.filter((value) => value !== id)
                      )} />
                    <span className="min-w-0 break-words">
                      {label}
                      {excerpt && <span className="mt-1 line-clamp-2 text-copy">{excerpt}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        {error && <p className="text-sm text-feedback" role="alert">{error}</p>}
        <button type="submit" disabled={busy || !title.trim() || !summary.trim()} className="action action-primary">
          {busy ? 'Saving…' : 'Save finding'}
        </button>
      </form>
    </WorkspaceDialog>
  );
}
