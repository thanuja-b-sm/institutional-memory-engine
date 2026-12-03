import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
} from 'lucide-react';
import {
  Organization,
  Source,
  SourceStatus,
  UploadSourceInput,
} from '../types/memory';
import {
  ENTITY_TYPE_LABELS,
  getEntityPalette,
  RELATIONSHIP_TYPE_LABELS,
} from '../utils/semantics';

import { MemoryApi } from '../services/api/MemoryApi';

interface SourcesPageProps {
  activeOrg: Organization;
  isUploadAvailable: boolean;
  sourceApi: Pick<MemoryApi, 'getSource' | 'getSourceDownloadUrl'>;
  sources: Source[];
  onUploadSource: (input: UploadSourceInput) => Promise<Source>;
  onInspectEntityInGraph: (entityId: string) => void;
}

const STATUS_FILTERS: Array<{ id: SourceStatus | 'all'; label: string }> = [
  { id: 'all', label: 'All Sources' },
  { id: 'completed', label: 'Completed' },
  { id: 'processing', label: 'Processing' },
  { id: 'pending', label: 'Pending' },
  { id: 'failed', label: 'Failed' },
];

function StatusDisplay({ status }: { status: SourceStatus }) {
  switch (status) {
    case 'completed':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4CD6BA] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          Completed
        </span>
      );
    case 'processing':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#89ABFF] whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
          Processing
        </span>
      );
    case 'pending':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#F0BD5E] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          Pending
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#F28289] whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Failed
        </span>
      );
  }
}

export function SourcesPage({
  activeOrg,
  isUploadAvailable,
  sourceApi,
  sources,
  onUploadSource,
  onInspectEntityInGraph,
}: SourcesPageProps) {
  const [statusFilter, setStatusFilter] = useState<SourceStatus | 'all'>('all');
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [uploadDept, setUploadDept] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const visibleSources = useMemo(() => {
    if (statusFilter === 'all') return sources;
    return sources.filter((s) => s.status === statusFilter);
  }, [sources, statusFilter]);

  const selection =
    visibleSources.find((source) => source.id === selectedSourceId) ?? visibleSources[0];
  const uploadSourceId = selection?.hasOriginal ? selection.id : undefined;
  const organizationId = activeOrg.id;
  const [detail, setDetail] = useState<{ sourceId: string; source?: Source; error?: string }>();
  const [detailAttempt, setDetailAttempt] = useState(0);

  useEffect(() => {
    if (!uploadSourceId) return;
    const request = new AbortController();
    void sourceApi.getSource(uploadSourceId, organizationId, request.signal)
      .then((source) => {
        if (!request.signal.aborted) setDetail({ sourceId: uploadSourceId, source });
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setDetail({
          sourceId: uploadSourceId,
          error: error instanceof Error ? error.message : 'Unable to load extracted text.',
        });
      });
    return () => request.abort();
  }, [sourceApi, organizationId, uploadSourceId, detailAttempt]);

  const currentDetail = detail?.sourceId === uploadSourceId ? detail : undefined;
  const selectedSource = currentDetail?.source ?? selection;
  const isLoadingText = Boolean(uploadSourceId && !currentDetail);

  const handleFileList = async (files: FileList | null) => {
    if (!isUploadAvailable || isUploading || !files?.length) return;
    if (files.length !== 1) {
      setUploadError('Choose one file at a time.');
      return;
    }
    setUploadError(null);
    setIsUploading(true);
    try {
      const created = await onUploadSource({ file: files[0], department: uploadDept.trim() });
      setSelectedSourceId(created.id);
      setStatusFilter('all');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload the document.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="p-5 lg:p-8 max-w-[1340px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#273244]">
        <div>
          <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
            Source documents
          </h2>
          <p className="text-[13.5px] text-[#8995A8] mt-1">
            Upload records and inspect their text and source details.
          </p>
        </div>
      </div>

      <section
        aria-label="Document upload workspace"
        onDragOver={(e) => {
          e.preventDefault();
          if (isUploadAvailable && !isUploading) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFileList(e.dataTransfer.files);
        }}
        className={`rounded-xl border border-dashed p-6 transition-colors ${
          isDragging
            ? 'bg-[#648DFF]/10 border-[#648DFF]'
            : 'bg-[#121821] border-[#273244] hover:border-[#36455E]'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-lg bg-[#171E29] border border-[#273244] flex items-center justify-center text-[#648DFF] shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-[#E7ECF4]">
                Upload a document
              </h3>
              <p className="text-[13px] text-[#8995A8] mt-1">
                Text-based PDF, UTF-8 TXT, or UTF-8 CSV. Drop one file here or choose a file.
              </p>
              {!isUploadAvailable && (
                <p
                  role="status"
                  className="text-[12px] text-[#F0BD5E] mt-1.5"
                >
                  Your access allows you to view documents in this workspace.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="flex flex-col gap-1 text-[12px] text-[#B9C4D6]">
              Department (optional)
              <input
                value={uploadDept}
                maxLength={100}
                onChange={(event) => setUploadDept(event.target.value)}
                disabled={!isUploadAvailable || isUploading}
                className="h-9 px-3 rounded-lg bg-[#0D1117] border border-[#273244] text-[#E7ECF4] disabled:opacity-50"
              />
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.csv"
              disabled={!isUploadAvailable || isUploading}
              tabIndex={-1}
              className="sr-only"
              onChange={(e) => {
                void handleFileList(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              disabled={!isUploadAvailable || isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] disabled:opacity-50 text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
            >
              {isUploading ? 'Extracting text…' : 'Choose file'}
            </button>
          </div>
        </div>

        {uploadError && (
          <p role="alert" className="mt-3 text-[12.5px] text-[#F28289]">
            {uploadError}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 rounded-xl bg-[#121821] border border-[#273244] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#273244] flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filter sources by processing status"
              className="flex flex-wrap items-center gap-1"
            >
              {STATUS_FILTERS.map((f) => {
                const active = statusFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                        : 'text-[#8995A8] hover:text-[#E7ECF4] border border-transparent'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
              {visibleSources.length} files
            </span>
          </div>

          {visibleSources.length === 0 ? (
            <div className="p-10 text-center text-[13.5px] text-[#8995A8]">
              {sources.length === 0
                ? 'No source documents indexed in this workspace yet.'
                : 'No source documents in this status category.'}
            </div>
          ) : (
            <div className="divide-y divide-[#273244]/70">
              {visibleSources.map((src) => {
                const isSelected = selectedSource?.id === src.id;
                const Icon =
                  src.fileType === 'CSV' ? FileSpreadsheet : FileText;
                return (
                  <div
                    key={src.id}
                    className={`px-4 py-3.5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isSelected ? 'bg-[#171E29]' : 'hover:bg-[#171E29]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSourceId(src.id)}
                      className="flex items-start gap-3 text-left min-w-0 flex-1"
                    >
                      <Icon className="w-4 h-4 text-[#4CD6BA] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium text-[#E7ECF4] truncate">
                            {src.title}
                          </span>
                          <span className="font-mono text-[11px] text-[#8995A8] shrink-0">
                            {src.fileType}
                          </span>
                        </div>
                        <div className="text-[12px] text-[#8995A8] mt-0.5 truncate">
                          {[src.code, src.department, src.extractionSummary].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                      <StatusDisplay status={src.status} />

                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-5 rounded-xl bg-[#121821] border border-[#273244] overflow-hidden">
          {!selectedSource ? (
            <div className="p-8 text-center text-[13.5px] text-[#8995A8]">
              Select a document to see its text and source details.
            </div>
          ) : (
            <div className="divide-y divide-[#273244]">
              <div className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] text-[#4CD6BA]">
                    {selectedSource.code} · {selectedSource.fileType} ·{' '}
                    {selectedSource.fileSizeKb} KB
                  </span>
                  <StatusDisplay status={selectedSource.status} />
                </div>
                <h3 className="text-[16px] font-semibold text-[#E7ECF4] mt-1.5">
                  {selectedSource.title}
                </h3>
                <div className="text-[12px] text-[#8995A8] mt-1">
                  {selectedSource.filename} · Added by{' '}
                  {selectedSource.uploadedBy} ({selectedSource.uploadedAt})
                </div>

                {selectedSource.hasOriginal && (
                  <a
                    className="inline-flex mt-3 text-[13px] text-[#89ABFF] hover:underline"
                    href={sourceApi.getSourceDownloadUrl(selectedSource.id, organizationId)}
                  >
                    Download original
                  </a>
                )}

                {(selectedSource.sourceUrl ||
                  selectedSource.publisher ||
                  selectedSource.publicationDate ||
                  selectedSource.checksumSha256) && (
                  <div className="mt-4 p-3.5 rounded-lg bg-[#0D1117] border border-[#273244] space-y-2 text-[12px]">
                    {selectedSource.publisher && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8995A8]">Publisher</span>
                        <span className="text-[#E7ECF4] text-right">
                          {selectedSource.publisher}
                        </span>
                      </div>
                    )}
                    {selectedSource.publicationDate && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8995A8]">Publication Date</span>
                        <span className="font-mono text-[#E7ECF4]">
                          {selectedSource.publicationDate}
                        </span>
                      </div>
                    )}
                    {selectedSource.retrievedAt && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8995A8]">Retrieved</span>
                        <span className="font-mono text-[#E7ECF4]">
                          {selectedSource.retrievedAt}
                        </span>
                      </div>
                    )}
                    {selectedSource.checksumSha256 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8995A8]">SHA-256</span>
                        <span
                          className="font-mono text-[#4CD6BA] truncate max-w-[240px]"
                          title={selectedSource.checksumSha256}
                        >
                          {selectedSource.checksumSha256.slice(0, 16)}…
                        </span>
                      </div>
                    )}
                    {selectedSource.sourceUrl && (
                      <div className="pt-1 border-t border-[#273244]">
                        <a
                          href={selectedSource.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[#89ABFF] hover:underline break-all"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>{selectedSource.sourceUrl}</span>
                        </a>
                      </div>
                    )}
                    {selectedSource.citationText && (
                      <p className="pt-1 border-t border-[#273244] text-[#9AA6B8] leading-relaxed">
                        {selectedSource.citationText}
                      </p>
                    )}
                  </div>
                )}

                {selectedSource.errorMessage &&
                  selectedSource.status === 'failed' && (
                    <div className="mt-4 p-3.5 rounded-lg bg-[#E55B64]/10 border border-[#E55B64]/35 text-[12.5px] text-[#F28289] leading-relaxed">
                      {selectedSource.errorMessage}
                    </div>
                  )}
              </div>

              <div className="p-5">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[12px] font-medium text-[#8995A8]">
                    {selectedSource.hasOriginal ? 'Extracted text' : 'Curated source passages'}
                  </div>
                  {selectedSource.chunks && selectedSource.chunks.length > 0 && (
                    <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                      {selectedSource.chunks.length}
                    </span>
                  )}
                </div>
                {isLoadingText ? (
                  <p role="status" className="text-[13px] text-[#B9C4D6]">Loading extracted text…</p>
                ) : currentDetail?.error ? (
                  <div role="alert" className="space-y-2 text-[13px] text-[#F28289]">
                    <p>{currentDetail.error}</p>
                    <button
                      type="button"
                      className="text-[#89ABFF] underline"
                      onClick={() => {
                        setDetail(undefined);
                        setDetailAttempt((attempt) => attempt + 1);
                      }}
                    >
                      Retry loading text
                    </button>
                  </div>
                ) : selectedSource.chunks?.length ? (
                  <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                    {selectedSource.chunks.map((chunk) => (
                      <div
                        key={chunk.id}
                        className="p-3 rounded-lg bg-[#0D1117] border border-[#273244] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#4CD6BA]">
                          <span>
                            {chunk.chapterSection ?? `Chunk ${chunk.chunkIndex + 1}`}
                            {chunk.pageNumber ? ` · Page ${chunk.pageNumber}` : ''}
                          </span>
                          {chunk.heading && (
                            <span className="text-[#8995A8] truncate max-w-[220px]">
                              {chunk.heading}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[12.5px] text-[#C5D0E0] leading-relaxed">
                          {chunk.content}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-[#C5D0E0] leading-relaxed p-3.5 rounded-lg bg-[#0D1117] border border-[#273244]">
                    {selectedSource.rawExcerpt ||
                      'No extracted text available for this source.'}
                  </p>
                )}
              </div>

              <div className="p-5">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-[12.5px] font-medium text-[#8995A8]">
                    Linked records
                  </h4>
                  <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                    {selectedSource.extractedEntities.length}
                  </span>
                </div>
                {selectedSource.extractedEntities.length === 0 ? (
                  <p className="text-[12.5px] text-[#6B778B]">
                    No linked records.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedSource.extractedEntities.map((ent) => {
                      const palette = getEntityPalette(ent.type);
                      return (
                        <button
                          key={ent.code}
                          type="button"
                          onClick={() =>
                            ent.matchedEntityId &&
                            onInspectEntityInGraph(ent.matchedEntityId)
                          }
                          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-left transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: palette.hex }}
                            />
                            <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
                              {ent.name}
                            </span>
                            <span className="text-[11.5px] text-[#8995A8] shrink-0">
                              {ENTITY_TYPE_LABELS[ent.type]}
                            </span>
                          </div>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#89ABFF] shrink-0">
                            {ent.code}
                            <ArrowUpRight className="w-3 h-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="p-5">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-[12.5px] font-medium text-[#8995A8]">
                    Proposed Relationships
                  </h4>
                  <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                    {selectedSource.proposedRelationships.length}
                  </span>
                </div>
                {selectedSource.proposedRelationships.length === 0 ? (
                  <p className="text-[12.5px] text-[#6B778B]">
                    No proposed relationships.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedSource.proposedRelationships.map((rel, idx) => (
                      <div
                        key={`${rel.sourceCode}-${rel.targetCode}-${idx}`}
                        className="p-3 rounded-lg bg-[#171E29] border border-[#273244]"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[12px] font-mono">
                          <span className="text-[#E7ECF4] font-medium">
                            {rel.sourceCode}
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#648DFF]" />
                          <span
                            className={
                              rel.relationType === 'CONTRADICTS'
                                ? 'text-[#F28289]'
                                : 'text-[#89ABFF]'
                            }
                          >
                            {RELATIONSHIP_TYPE_LABELS[rel.relationType]}
                          </span>
                          <ArrowRight className="w-3 h-3 text-[#648DFF]" />
                          <span className="text-[#E7ECF4] font-medium">
                            {rel.targetCode}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#8995A8] mt-1">
                          {rel.rationale}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
