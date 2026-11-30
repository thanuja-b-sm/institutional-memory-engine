import React, { useMemo, useRef, useState } from 'react';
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
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  Department,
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

const MAX_FILE_SIZE_MB = 25;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

interface SourcesPageProps {
  activeOrg: Organization;
  isUploadAvailable?: boolean;
  canReprocess?: boolean;
  sources: Source[];
  onUploadSource: (input: UploadSourceInput) => Promise<Source>;
  onRetrySource: (sourceId: string) => Promise<Source>;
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
  isUploadAvailable = true,
  canReprocess = true,
  sources,
  onUploadSource,
  onRetrySource,
  onInspectEntityInGraph,
}: SourcesPageProps) {
  const availableDepartments = useMemo(() => {
    const defaults = [
      'Safety Oversight',
      'Human Spaceflight',
      'Quality Assurance',
      'Investigation',
      'Engineering',
    ];
    return Array.from(new Set([...sources.map((s) => s.department), ...defaults])).filter(
      Boolean
    );
  }, [sources]);

  const [statusFilter, setStatusFilter] = useState<SourceStatus | 'all'>('all');
  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    sources[0]?.id ?? ''
  );
  const [uploadDept, setUploadDept] = useState<Department>(
    sources[0]?.department ?? 'Safety Oversight'
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const visibleSources = useMemo(() => {
    if (statusFilter === 'all') return sources;
    return sources.filter((s) => s.status === statusFilter);
  }, [sources, statusFilter]);

  const selectedSource =
    sources.find((s) => s.id === selectedSourceId) ?? visibleSources[0] ?? null;

  const submitUpload = async (input: UploadSourceInput) => {
    const ext = input.filename.split('.').pop()?.toLowerCase() ?? '';
    if (!['pdf', 'docx', 'txt', 'csv'].includes(ext)) {
      setUploadError(
        `Unsupported file format ".${ext || 'unknown'}". Supported formats: PDF, DOCX, TXT, and CSV.`
      );
      return;
    }

    if (input.fileSizeBytes > MAX_FILE_SIZE_BYTES) {
      setUploadError(
        `File "${input.filename}" exceeds the ${MAX_FILE_SIZE_MB} MB upload limit.`
      );
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    try {
      const created = await onUploadSource({
        ...input,
        organizationId: activeOrg.id,
      });
      setSelectedSourceId(created.id);
      setStatusFilter('all');
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to submit document upload.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileList = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    void submitUpload({
      file,
      filename: file.name,
      fileSizeBytes: file.size,
      department: uploadDept,
      organizationId: activeOrg.id,
    });
  };

  const handleRunPendingOrRetry = async (source: Source) => {
    setUploadError(null);
    try {
      await onRetrySource(source.id);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to reprocess source document.'
      );
    }
  };

  return (
    <div className="p-5 lg:p-8 max-w-[1340px] mx-auto space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-[#273244]">
        <div>
          <h2 className="text-[22px] font-semibold text-[#E7ECF4]">
            Knowledge Sources & Ingestion
          </h2>
          <p className="text-[13.5px] text-[#8995A8] mt-1">
            Inspect verified source documents, provenance metadata, cryptographic checksums, structured text chunks, and extracted knowledge graph records.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[12px] text-[#8995A8] font-mono tabular-nums">
          <span>
            {sources.filter((s) => s.status === 'completed').length} completed
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {sources.filter((s) => s.status === 'processing' || s.status === 'pending').length}{' '}
            in queue
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-[#F28289]">
            {sources.filter((s) => s.status === 'failed').length} failed
          </span>
        </div>
      </div>

      <section
        aria-label="Document upload workspace"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFileList(e.dataTransfer.files);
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
                Drop organizational records here to queue ingestion
              </h3>
              <p className="text-[13px] text-[#8995A8] mt-1">
                Supported formats: <span className="font-mono text-[#D3DCE8]">PDF</span> ·{' '}
                <span className="font-mono text-[#D3DCE8]">DOCX</span> ·{' '}
                <span className="font-mono text-[#D3DCE8]">TXT</span> ·{' '}
                <span className="font-mono text-[#D3DCE8]">CSV</span> (max {MAX_FILE_SIZE_MB} MB)
              </p>
              {!isUploadAvailable && (
                <p
                  role="status"
                  className="text-[12px] text-[#F0BD5E] mt-1.5"
                >
                  Interactive file upload is disabled in this configuration; displaying persisted PostgreSQL source records below.
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label htmlFor="upload-dept-select" className="sr-only">
              Target organizational unit for uploaded document
            </label>
            <select
              id="upload-dept-select"
              value={uploadDept}
              onChange={(e) => setUploadDept(e.target.value as Department)}
              disabled={!isUploadAvailable}
              className="h-9 px-3 rounded-lg bg-[#0D1117] border border-[#273244] text-[12.5px] text-[#E7ECF4] focus:border-[#648DFF] disabled:opacity-50"
            >
              {availableDepartments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.csv"
              className="sr-only"
              onChange={(e) => {
                handleFileList(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              disabled={!isUploadAvailable || isUploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF] disabled:opacity-50 text-[12.5px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
            >
              {isUploading ? 'Uploading…' : 'Choose File'}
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
                          {src.code} · {src.department} · {src.extractionSummary}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-7 sm:pl-0 shrink-0">
                      <StatusDisplay status={src.status} />
                      {canReprocess && (src.status === 'failed' || src.status === 'pending') && (
                        <button
                          type="button"
                          onClick={() => {
                            void handleRunPendingOrRetry(src);
                          }}
                          aria-label={
                            src.status === 'failed'
                              ? `Retry extraction for ${src.title}`
                              : `Start extraction for ${src.title}`
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0D1117] border border-[#273244] hover:border-[#648DFF] text-[11.5px] text-[#E7ECF4] transition-colors whitespace-nowrap"
                        >
                          <RefreshCw className="w-3 h-3" />
                          {src.status === 'failed' ? 'Retry' : 'Process'}
                        </button>
                      )}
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
              Select a source document to inspect extracted entities and proposed relationships.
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
                  {selectedSource.filename} · Indexed by{' '}
                  {selectedSource.uploadedBy} ({selectedSource.uploadedAt})
                </div>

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
                    {selectedSource.chunks && selectedSource.chunks.length > 0
                      ? 'Verified Document Chunks'
                      : 'Document Excerpt'}
                  </div>
                  {selectedSource.chunks && selectedSource.chunks.length > 0 && (
                    <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                      {selectedSource.chunks.length}
                    </span>
                  )}
                </div>
                {selectedSource.chunks && selectedSource.chunks.length > 0 ? (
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
                        <p className="text-[12.5px] text-[#C5D0E0] leading-relaxed">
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
                    Extracted Entity Preview
                  </h4>
                  <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
                    {selectedSource.extractedEntities.length}
                  </span>
                </div>
                {selectedSource.extractedEntities.length === 0 ? (
                  <p className="text-[12.5px] text-[#6B778B]">
                    No entities extracted yet.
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
                    No relationship triples proposed yet.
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
