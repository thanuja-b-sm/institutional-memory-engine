import { locatorLabel } from '../../utils/evidenceDisplay';
import { ChevronRight } from 'lucide-react';
import type { EvidenceReference } from '../../types/memory';
import { workspaceHref } from '../../utils/workspaceRoute';
import { RouteLink, type FollowRoute } from './RouteLink';

export function EvidenceList({ items, label, workspace, follow, preview = false }: {
  items: { reference: EvidenceReference; label?: string }[];
  label: string;
  workspace: string;
  follow: FollowRoute;
  preview?: boolean;
}) {
  return (
    <ul aria-label={label} className="record-list">
      {items.map(({ reference, label: title }) => (
        <li key={reference.id}>
          <RouteLink
            href={workspaceHref({
              page: 'documents', workspace, document: reference.sourceId,
              passage: reference.sourceChunkId == null ? undefined : String(reference.sourceChunkId),
            })}
            follow={reference.sourceChunkId == null ? undefined : follow}
            className={`record-button grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4 ${title ? 'sm:grid-cols-[12rem_minmax(0,1fr)_auto]' : ''}`}
          >
            {title && <span className="font-semibold">{title}</span>}
            <span className={`min-w-0 break-words ${title ? 'col-start-1 row-start-2 text-copy sm:col-start-2 sm:row-start-1' : ''}`}>
              {reference.documentTitle}
              <span className="text-text-muted">
                {reference.publicationDate && ` · ${reference.publicationDate.slice(0, 4)}`}
                {locatorLabel(reference) && ` · ${locatorLabel(reference)}`}
              </span>
              {reference.sourceChunkId == null && <span className="mt-1 block text-text-muted">Document reference · Passage unavailable</span>}
              {reference.sourceChunkId == null && reference.excerpt && <span className="mt-1 block whitespace-pre-wrap leading-relaxed text-copy">Stored excerpt: {reference.excerpt}</span>}
              {preview && reference.sourceChunkId != null && <span className="mt-1 line-clamp-2 leading-relaxed text-copy">{reference.excerpt}</span>}
            </span>
            <ChevronRight aria-hidden="true" className={`size-4 text-link ${title ? 'col-start-2 row-span-2 row-start-1 sm:col-start-3 sm:row-span-1' : ''}`} />
          </RouteLink>
        </li>
      ))}
    </ul>
  );
}
