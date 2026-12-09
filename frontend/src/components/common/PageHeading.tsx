import type { ReactNode, Ref } from 'react';

export function PageHeading({ title, children, actions, headingRef }: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <header className="flex min-w-0 flex-col items-start justify-between gap-4 sm:flex-row">
      <div className="min-w-0">
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="page-title">{title}</h1>
        {children && <p className="page-intro">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 sm:max-w-[48%] sm:justify-end">{actions}</div>}
    </header>
  );
}

export function PageState({ children, error, retry }: {
  children: ReactNode;
  error?: boolean;
  retry?: () => void;
}) {
  return (
    <div className="page text-copy" role={error ? 'alert' : 'status'}>
      {children}
      {retry && <button type="button" className="action mt-4 flex" onClick={retry}>Try again</button>}
    </div>
  );
}
