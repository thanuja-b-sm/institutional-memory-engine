import type { ReactNode } from 'react';

export function PageHeading({ title, children, actions }: {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {children && <p className="page-intro">{children}</p>}
      </div>
      {actions}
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
