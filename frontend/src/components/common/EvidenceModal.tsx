import { useEffect, useRef } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { EvidenceReference, Source } from '../../types/memory';

interface EvidenceModalProps {
  evidence: EvidenceReference;
  source?: Source;
  onClose: () => void;
}

export function EvidenceModal({ evidence, source, onClose }: EvidenceModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (document.activeElement instanceof HTMLElement) trigger.current = document.activeElement;
    element?.showModal();
    return () => element?.close();
  }, []);
  const close = () => {
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
    onClose();
  };

  const locator = [evidence.section, evidence.pageNumber && `Page ${evidence.pageNumber}`]
    .filter(Boolean).join(' · ');
  const original = source?.sourceUrl;
  const sourceUrl = original && evidence.pdfPage
    ? `${original.split('#')[0]}#page=${evidence.pdfPage}`
    : original;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="evidence-title"
      onCancel={(event) => { event.preventDefault(); close(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-auto rounded-2xl border border-border-subtle bg-surface text-text-main shadow-xl shadow-black/35 backdrop:bg-black/65"
    >
      <div className="p-5 sm:p-7">
        <div className="flex items-start justify-between gap-5">
          <h2 id="evidence-title" className="text-xl font-semibold leading-snug">{evidence.documentTitle}</h2>
          <button type="button" onClick={close} aria-label="Close evidence" className="grid size-9 shrink-0 place-items-center rounded-md hover:bg-elevated">
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        {locator && <p className="mt-2 text-sm text-[#AAB7CA]">{locator}</p>}
        {evidence.excerpt && (
          <div className="my-6 border-y border-border-subtle py-4">
            <p className="text-sm font-semibold text-[#AAB7CA]">
              {evidence.verbatim ? 'Source excerpt' : source?.hasOriginal ? 'Extracted text' : 'Summary'}
            </p>
            {evidence.verbatim ? (
              <blockquote className="mt-2 whitespace-pre-wrap break-words text-base leading-relaxed">{evidence.excerpt}</blockquote>
            ) : (
              <p className="mt-2 whitespace-pre-wrap break-words text-base leading-relaxed">{evidence.excerpt}</p>
            )}
          </div>
        )}
        {sourceUrl && (
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-2 text-sm text-[#A9C1FF] hover:underline">
            Open original document <ExternalLink aria-hidden="true" className="size-4" />
          </a>
        )}
      </div>
    </dialog>
  );
}
