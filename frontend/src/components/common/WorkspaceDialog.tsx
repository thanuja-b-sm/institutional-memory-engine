import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function WorkspaceDialog({ title, children, onClose, busy = false, wide = false, dismissOnBackdrop = false }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  dismissOnBackdrop?: boolean;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = dialog.current;
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    return () => {
      element?.close();
      trigger.current?.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => {
        if (busy || !dismissOnBackdrop || event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onClose();
      }}
      className={`m-auto max-h-[88dvh] w-[calc(100%-2rem)] overflow-auto rounded-2xl border border-border-subtle bg-surface p-5 text-text-main shadow-xl shadow-black/35 backdrop:bg-black/65 sm:p-7 ${wide ? 'max-w-2xl' : 'max-w-xl'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="section-title" id={titleId}>{title}</h2>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close dialog"
          className="rounded-md p-1 hover:bg-elevated disabled:opacity-50">
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
