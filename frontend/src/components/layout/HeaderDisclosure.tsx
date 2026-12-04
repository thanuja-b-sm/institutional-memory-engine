import { useEffect, useRef, type ReactNode } from 'react';

export function HeaderDisclosure({ label, trigger, align = 'left', children }: {
  label: string;
  trigger: ReactNode;
  align?: 'left' | 'right';
  children: (close: () => void) => ReactNode;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const close = () => {
    if (disclosure.current) disclosure.current.open = false;
    summary.current?.focus();
  };

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const element = disclosure.current;
      if (element?.open && !element.contains(event.target as Node)) element.open = false;
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);

  return (
    <details ref={disclosure} className="relative min-w-0" onKeyDown={(event) => {
      if (event.key === 'Escape' && disclosure.current?.open) close();
    }}>
      <summary ref={summary} aria-label={label} className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 hover:bg-elevated">
        {trigger}
      </summary>
      <div className={`absolute top-full z-20 mt-2 grid w-max max-w-[min(18rem,82vw)] min-w-44 gap-1 rounded-xl border border-border-subtle bg-surface p-1.5 ${align === 'right' ? 'right-0' : 'left-0'}`}>
        {children(close)}
      </div>
    </details>
  );
}
