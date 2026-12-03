import React, { useEffect } from 'react';
import { ExternalLink, FileText, X, ArrowUpRight } from 'lucide-react';
import { EvidenceReference, Source } from '../../types/memory';
import { EVIDENCE_CLASSIFICATION_LABELS } from '../../utils/semantics';

interface EvidenceModalProps {
  evidence: EvidenceReference | null;
  source?: Source | null;
  onClose: () => void;
  onNavigateToEntity?: (entityId: string) => void;
}

export function EvidenceModal({
  evidence,
  source,
  onClose,
  onNavigateToEntity,
}: EvidenceModalProps) {
  useEffect(() => {
    if (!evidence && !source) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [evidence, source, onClose]);

  if (!evidence && !source) return null;

  const title = evidence?.documentTitle ?? source?.title ?? 'Source Evidence';
  const code = evidence?.documentCode ?? source?.code ?? '';
  const excerpt = evidence?.excerpt ?? source?.rawExcerpt ?? '';
  const pageText = evidence?.pageNumber
    ? `Page ${evidence.pageNumber}`
    : source?.pageCount
    ? `${source.pageCount} pages`
    : 'Document Record';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-[#121821] border border-[#273244] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#273244] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[12px] text-[#4CD6BA]">
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono">{code}</span>
              <span className="text-[#8995A8]" aria-hidden="true">
                ·
              </span>
              <span className="text-[#8995A8]">{pageText}</span>
              {evidence?.section && (
                <>
                  <span className="text-[#8995A8]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#8995A8] truncate">{evidence.section}</span>
                </>
              )}
              {evidence?.evidenceClassification && (
                <>
                  <span className="text-[#8995A8]" aria-hidden="true">
                    ·
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#171E29] border border-[#273244] text-[10.5px] text-[#B3A1F8]">
                    {EVIDENCE_CLASSIFICATION_LABELS[evidence.evidenceClassification] ??
                      evidence.evidenceClassification}
                  </span>
                </>
              )}
            </div>
            <h2
              id="evidence-modal-title"
              className="text-[16px] font-semibold text-[#E7ECF4] mt-1"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence viewer"
            className="p-1.5 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div>
            <div className="text-[12px] font-medium text-[#8995A8] mb-2">
              {source?.hasOriginal ? 'Extracted text' : 'Passage or summary'}
            </div>
            <p className="whitespace-pre-wrap break-words p-4 rounded-lg bg-[#0D1117] border border-[#273244] text-[13.5px] text-[#E7ECF4] leading-relaxed">
              {excerpt || 'No passage is attached to this record.'}
            </p>
          </div>

          {source && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#273244] text-[12.5px]">
              <div>
                <div className="text-[#8995A8]">Format</div>
                <div className="font-mono text-[#E7ECF4] mt-0.5">
                  {source.fileType}
                </div>
              </div>
              <div>
                <div className="text-[#8995A8]">Department</div>
                <div className="text-[#E7ECF4] mt-0.5">{source.department}</div>
              </div>
              <div>
                <div className="text-[#8995A8]">Publisher</div>
                <div className="text-[#E7ECF4] mt-0.5">
                  {source.publisher ?? source.department}
                </div>
              </div>
              <div>
                <div className="text-[#8995A8]">Published</div>
                <div className="font-mono text-[#E7ECF4] mt-0.5 tabular-nums">
                  {source.publicationDate ?? 'Unstated'}
                </div>
              </div>
            </div>
          )}

          {source?.sourceUrl && (
            <div className="pt-2">
              <a
                href={source.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[12.5px] text-[#648DFF] hover:text-[#89ABFF] hover:underline break-all"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>{source.sourceUrl}</span>
              </a>
            </div>
          )}

          {source && source.extractedEntities.length > 0 && onNavigateToEntity && (
            <div className="pt-4 border-t border-[#273244]">
              <div className="text-[12px] font-medium text-[#8995A8] mb-2.5">
                Linked Knowledge Graph Entities
              </div>
              <div className="flex flex-wrap gap-2">
                {source.extractedEntities.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      if (item.matchedEntityId) {
                        onNavigateToEntity(item.matchedEntityId);
                        onClose();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] text-[#E7ECF4] transition-colors"
                  >
                    <span className="font-mono text-[#89ABFF]">{item.code}</span>
                    <span>{item.name}</span>
                    <ArrowUpRight className="w-3 h-3 text-[#8995A8]" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#0D1117] border-t border-[#273244] flex items-center justify-between">
          <span className="text-[12px] text-[#8995A8]">
            {source?.sourceUrl ? 'Check wording against the original record.' : 'Source details'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#36455E] text-[12.5px] font-medium text-[#E7ECF4] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
