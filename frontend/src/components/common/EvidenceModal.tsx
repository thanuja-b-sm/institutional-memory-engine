import { locatorLabel } from '../../utils/evidenceDisplay';
import { ExternalLink } from 'lucide-react';
import { WorkspaceDialog } from './WorkspaceDialog';
import type { EvidenceReference, Source } from '../../types/memory';

interface EvidenceModalProps {
  evidence: EvidenceReference;
  source?: Source;
  onClose: () => void;
}

export function EvidenceModal({ evidence, source, onClose }: EvidenceModalProps) {
  const locator = [evidence.section, locatorLabel(evidence)]
    .filter(Boolean).join(' · ');
  const original = source?.sourceUrl;
  const sourceUrl = original && evidence.pdfPage
    ? `${original.split('#')[0]}#page=${evidence.pdfPage}`
    : original;

  return (
    <WorkspaceDialog title={evidence.documentTitle} onClose={onClose} wide dismissOnBackdrop>
      {locator && <p className="mt-2 text-sm text-text-muted">{locator}</p>}
      {evidence.excerpt && (
        <div className="my-6 border-y border-border-subtle py-4">
          <p className="text-sm font-semibold text-text-muted">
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
        <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className="quiet-link mt-3">
          Open original document <ExternalLink aria-hidden="true" className="size-4" />
        </a>
      )}
    </WorkspaceDialog>
  );
}
