import { useState, useId, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, FileText, type LucideIcon } from 'lucide-react';
import { RouteLink, type FollowRoute } from './RouteLink';

export function EvidenceRow({ title, meta, href, follow, excerpt, icon: Icon = FileText, children }: {
  title: string;
  meta?: string;
  href: string;
  follow?: FollowRoute;
  excerpt?: string;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const hasMore = !!excerpt && excerpt.length > 210;

  return <li className="evidence-row">
    <RouteLink className="record-button items-start px-0 py-0 hover:bg-transparent" href={href} follow={follow}>
      <span className="record-icon"><Icon className="size-4" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1 break-words">
        <span className="block font-semibold text-link underline-offset-4 hover:underline">{title}</span>
        {meta && <span className="mt-1 block text-xs text-text-muted">{meta}</span>}
      </span>
      <ChevronRight className="mt-1 size-4 shrink-0 text-link" aria-hidden="true" />
    </RouteLink>
    {(excerpt || children) && <div className="mt-1 space-y-2 sm:pl-11">
      {excerpt && <p id={id} className="evidence-excerpt">
        {hasMore && !expanded ? `${excerpt.slice(0, 210).trimEnd()}…` : excerpt}
      </p>}
      {(hasMore || children) && <div className="flex flex-wrap items-center gap-x-5">
        {hasMore && <button type="button" className="quiet-link min-h-11" aria-expanded={expanded} aria-controls={id}
          onClick={() => setExpanded((value) => !value)}>
          <ChevronDown aria-hidden="true" className={`size-4 ${expanded ? 'rotate-180' : ''}`} />
          {expanded ? 'Show less' : 'Read full excerpt'}
        </button>}
        {children}
      </div>}
    </div>}
  </li>;
}
