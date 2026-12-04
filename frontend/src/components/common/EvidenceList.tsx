import { ChevronRight } from 'lucide-react';
import type { EvidenceReference } from '../../types/memory';

export const stageLabels = {
  recommended: 'What was recommended',
  implemented: 'What changed',
  later_finding: 'What the later review found',
} as const;

export function EvidenceList({ items, label, onOpen, preview = false }: {
  items: { reference: EvidenceReference; label?: string }[];
  label: string;
  onOpen: (reference: EvidenceReference) => void;
  preview?: boolean;
}) {
  return (
    <ul aria-label={label} className="record-list">
      {items.map(({ reference, label: title }) => (
        <li key={reference.id}>
          <button
            type="button"
            onClick={() => onOpen(reference)}
            className={`record-button grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4 ${title ? 'sm:grid-cols-[12rem_minmax(0,1fr)_auto]' : ''}`}
          >
            {title && <span className="font-semibold">{title}</span>}
            <span className={`min-w-0 break-words ${title ? 'col-start-1 row-start-2 text-copy sm:col-start-2 sm:row-start-1' : ''}`}>
              {reference.documentTitle}
              <span className="text-text-muted">
                {reference.publicationDate && ` · ${reference.publicationDate.slice(0, 4)}`}
                {reference.pageNumber && ` · Page ${reference.pageNumber}`}
              </span>
              {preview && <span className="mt-1 line-clamp-2 leading-relaxed text-copy">{reference.excerpt}</span>}
            </span>
            <ChevronRight aria-hidden="true" className={`size-4 text-link ${title ? 'col-start-2 row-span-2 row-start-1 sm:col-start-3 sm:row-span-1' : ''}`} />
          </button>
        </li>
      ))}
    </ul>
  );
}
