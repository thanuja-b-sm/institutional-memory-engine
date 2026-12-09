import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Check, FileText, Search, SlidersHorizontal } from 'lucide-react';
import type { Source } from '../../types/memory';
import { PageHeading } from './PageHeading';
import { WorkspaceDialog } from './WorkspaceDialog';

export const DOCUMENT_LIMIT = 8;

export function QueryPage({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <div className="page lookup-page">
    <PageHeading title={title}>{description}</PageHeading>
    <div className="lookup-column section-space">{children}</div>
  </div>;
}

export function QueryComposer({ mode, value, onChange, onRun, scope, busy, ready, guidance }: {
  mode: 'ask' | 'search';
  value: string;
  onChange: (value: string) => void;
  onRun: () => void;
  scope: ReactNode;
  busy: boolean;
  ready: boolean;
  guidance?: string;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const label = mode === 'ask' ? 'Ask Memory' : 'Search documents';
  const Icon = mode === 'ask' ? ArrowUp : Search;

  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    const fit = () => {
      if (!input.offsetWidth) return;
      input.style.height = '0px';
      input.style.height = `${input.scrollHeight}px`;
    };
    fit();

    const form = input.form;
    if (!form || typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
    }

    let width = form.clientWidth;
    const observer = new ResizeObserver(() => {
      if (form.clientWidth === width) return;
      width = form.clientWidth;
      fit();
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, [value]);

  return <div className="min-w-0">
    <div className="query-composer">
      <form id={`${id}-form`} onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy) onRun();
      }}>
        <label htmlFor={id} className="sr-only">{label}</label>
        <textarea ref={field} id={id} rows={1} maxLength={500} value={value} readOnly={busy}
          aria-describedby={guidance ? `${id}-hint` : undefined}
          placeholder={mode === 'ask' ? 'Ask a question about your workspace…' : 'Ask a question or search by keyword…'}
          className="query-input"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              if (!event.repeat) event.currentTarget.form?.requestSubmit();
            }
          }} />
      </form>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="min-w-0">{scope}</div>
        <button type="submit" form={`${id}-form`} className="action action-primary icon-action shrink-0"
          disabled={busy || !ready} aria-label={label} title={label}>
          <Icon aria-hidden="true" className="size-5" />
        </button>
      </div>
    </div>
    {guidance && <p id={`${id}-hint`} className="mt-2 px-1 text-sm text-copy">{guidance}</p>}
  </div>;
}

export function ScopePicker({ sources, selected, onSelect, disabled, allDocuments = false, showDocuments = true, kinds, summary }: {
  sources: Source[];
  selected: string[];
  onSelect: (ids: string[]) => void;
  disabled: boolean;
  allDocuments?: boolean;
  showDocuments?: boolean;
  kinds?: ReactNode;
  summary?: string;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const matches = sources.filter(({ title, filename }) =>
    `${title} ${filename}`.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()));
  const count = selected.length;
  const documentSummary = count ? `${count} selected` : allDocuments ? 'All documents' : 'Choose documents';

  return <>
    <button type="button" className="action query-scope max-w-full" disabled={disabled} aria-haspopup="dialog"
      onClick={() => { setFilter(''); setOpen(true); }}>
      <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words text-left">{summary ?? documentSummary}</span>
    </button>
    {open && <WorkspaceDialog title={kinds ? 'Search scope' : 'Choose documents'} onClose={() => setOpen(false)} dismissOnBackdrop>
      <div className="mt-5 space-y-5">
        {kinds}
        {showDocuments && <section aria-label="Documents" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Documents <span className="ml-1 font-normal text-text-muted" aria-live="polite">
              {count || !allDocuments ? `${count}/${DOCUMENT_LIMIT} selected` : `All available (${sources.length})`}
            </span></p>
            {count > 0 && <button type="button" className="quiet-link min-h-11" onClick={() => onSelect([])}>
              {allDocuments ? 'Use all documents' : 'Clear selection'}
            </button>}
          </div>
          <label className="flex items-center gap-2 rounded-lg bg-canvas px-3">
            <Search className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="sr-only">Filter documents by title</span>
            <input type="search" className="field min-h-11 w-full border-0 bg-transparent px-0" placeholder="Filter documents"
              value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
          {matches.length ? <ul className="record-list max-h-56 overflow-y-auto">
            {matches.map(({ id, title, fileType }) => {
              const checked = selected.includes(id);
              return <li key={id}>
                <label className="record-button cursor-pointer has-checked:bg-elevated has-disabled:cursor-default has-disabled:opacity-55">
                  <input type="checkbox" className="size-4 shrink-0 accent-action" checked={checked}
                    disabled={!checked && count >= DOCUMENT_LIMIT}
                    onChange={() => onSelect(checked ? selected.filter((item) => item !== id) : [...selected, id])} />
                  <FileText aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
                  <span className="min-w-0 flex-1 break-words">{title}</span>
                  <span className="text-xs text-text-muted">{fileType}</span>
                </label>
              </li>;
            })}
          </ul> : <p className="text-sm text-copy" role="status">{sources.length ? 'No documents match this filter.' : 'No searchable documents yet.'}</p>}
          {count === DOCUMENT_LIMIT && <p className="text-sm text-copy">Remove a document to choose another.</p>}
        </section>}
        <div className="flex justify-end">
          <button type="button" className="action action-primary" onClick={() => setOpen(false)}>
            <Check className="size-4" aria-hidden="true" /> Done
          </button>
        </div>
      </div>
    </WorkspaceDialog>}
  </>;
}

export function QueryTurn({ question, children }: { question: string; children: ReactNode }) {
  return <section className="mt-8 min-w-0 space-y-5" aria-label="Current lookup">
    <div className="flex justify-end">
      <p className="max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-md bg-elevated px-4 py-3 text-sm">
        <span className="sr-only">You asked: </span>{question}
      </p>
    </div>
    {children}
  </section>;
}
