import { locatorLabel } from '../../utils/evidenceDisplay';
import type { EvidenceReference } from '../../types/memory';
import { workspaceHref } from '../../utils/workspaceRoute';
import type { FollowRoute } from './RouteLink';
import { EvidenceRow } from './EvidenceRow';

export function EvidenceList({ items, label, workspace, follow, preview = false }: {
  items: { reference: EvidenceReference; label?: string }[];
  label: string;
  workspace: string;
  follow: FollowRoute;
  preview?: boolean;
}) {
  return <ul aria-label={label} className="record-list">
    {items.map(({ reference, label: classification }) => {
      const hasPassage = reference.sourceChunkId != null;
      const meta = [classification, reference.publicationDate?.slice(0, 4), locatorLabel(reference),
        !hasPassage && 'Passage unavailable'].filter(Boolean).join(' · ');
      return <EvidenceRow key={reference.id} title={reference.documentTitle} meta={meta}
        href={workspaceHref({ page: 'documents', workspace, document: reference.sourceId,
          passage: hasPassage ? String(reference.sourceChunkId) : undefined })}
        follow={hasPassage ? follow : undefined} excerpt={preview || !hasPassage ? reference.excerpt : undefined} />;
    })}
  </ul>;
}
