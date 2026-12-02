import React from 'react';
import {
  ArrowRight,
  Crosshair,
  FileText,
  GitBranch,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { Entity, EvidenceReference, Relationship } from '../../types/memory';
import { getEntityContext } from '../../services/memoryService';
import {
  ENTITY_TYPE_LABELS,
  getEntityPalette,
  RELATIONSHIP_TYPE_LABELS,
} from '../../utils/semantics';

interface EntityInspectorProps {
  entities: Entity[];
  relationships: Relationship[];
  selectedEntityId: string | null;
  selectedEdgeId: string | null;
  isLocalMode: boolean;
  onSelectEntity: (entityId: string) => void;
  onFocusLocal: (entityId: string) => void;
  onExitLocal: () => void;
  onOpenEvidence: (ref: EvidenceReference) => void;
  onClose?: () => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

export function EntityInspector({
  entities,
  relationships,
  selectedEntityId,
  selectedEdgeId,
  isLocalMode,
  onSelectEntity,
  onFocusLocal,
  onExitLocal,
  onOpenEvidence,
  onClose,
}: EntityInspectorProps) {
  // Edge Inspection Mode
  if (selectedEdgeId && !selectedEntityId) {
    const edge = relationships.find((r) => r.id === selectedEdgeId);
    if (!edge) return null;
    const source = entities.find((e) => e.id === edge.sourceId);
    const target = entities.find((e) => e.id === edge.targetId);
    const isConflict = edge.type === 'CONTRADICTS';

    return (
      <aside
        aria-label="Relationship inspector"
        className="h-full flex flex-col bg-[#121821] border-l border-[#273244] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#273244] flex items-start justify-between gap-3 shrink-0">
          <div>
            <div className="text-[11.5px] font-medium text-[#8995A8]">
              Relationship Edge ·{' '}
              <span className={isConflict ? 'text-[#F28289]' : 'text-[#89ABFF]'}>
                {RELATIONSHIP_TYPE_LABELS[edge.type]}
              </span>
            </div>
            <h2 className="text-[16px] font-semibold text-[#E7ECF4] mt-1">
              {edge.label}
            </h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="p-1.5 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Source -> Target */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[#8995A8]">
              Connected Nodes
            </div>
            <div className="rounded-lg bg-[#171E29] border border-[#273244] p-3.5 space-y-2.5">
              {source && (
                <button
                  type="button"
                  onClick={() => onSelectEntity(source.id)}
                  className="w-full flex items-center justify-between text-left hover:text-[#648DFF] transition-colors"
                >
                  <span className="text-[13.5px] font-medium text-[#E7ECF4]">
                    {source.name}
                  </span>
                  <span className="font-mono text-[11.5px] text-[#8995A8]">
                    {source.code}
                  </span>
                </button>
              )}
              <div className="flex items-center gap-2 text-[12px] text-[#8995A8] pl-1">
                <ArrowRight className="w-3.5 h-3.5 text-[#648DFF]" />
                <span>{edge.label}</span>
              </div>
              {target && (
                <button
                  type="button"
                  onClick={() => onSelectEntity(target.id)}
                  className="w-full flex items-center justify-between text-left hover:text-[#648DFF] transition-colors"
                >
                  <span className="text-[13.5px] font-medium text-[#E7ECF4]">
                    {target.name}
                  </span>
                  <span className="font-mono text-[11.5px] text-[#8995A8]">
                    {target.code}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Description */}
          <div>
            <div className="text-[12px] font-medium text-[#8995A8] mb-1.5">
              Relationship Summary
            </div>
            <p className="text-[13.5px] text-[#D3DCE8] leading-relaxed">
              {edge.description}
            </p>
          </div>

          {/* Verification */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#273244]">
            <div>
              <div className="text-[11.5px] text-[#8995A8]">Verification</div>
              <div className="flex items-center gap-1.5 mt-1 text-[13px] text-[#4CD6BA]">
                {isConflict ? (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-[#E55B64]" />
                    <span className="text-[#F28289]">Conflict Flagged</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Verified Record</span>
                  </>
                )}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-[#8995A8]">Recorded</div>
              <div className="font-mono text-[12.5px] text-[#E7ECF4] mt-1 tabular-nums">
                {formatDate(edge.createdAt)}
              </div>
            </div>
          </div>

          {/* Supporting Evidence */}
          {edge.evidenceRef && (
            <div className="pt-4 border-t border-[#273244]">
              <div className="text-[12px] font-medium text-[#8995A8] mb-2">
                Supporting Evidence
              </div>
              <button
                type="button"
                onClick={() => onOpenEvidence(edge.evidenceRef!)}
                className="w-full text-left rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF]/60 p-3.5 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
                    {edge.evidenceRef.documentTitle}
                  </span>
                  {edge.evidenceRef.pageNumber && (
                    <span className="font-mono text-[11px] text-[#4CD6BA] shrink-0">
                      p. {edge.evidenceRef.pageNumber}
                    </span>
                  )}
                </div>
                <p className="text-[12px] text-[#8995A8] mt-1.5 leading-relaxed line-clamp-3">
                  &ldquo;{edge.evidenceRef.excerpt}&rdquo;
                </p>
              </button>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // Empty Inspector Prompt
  const context = selectedEntityId
    ? getEntityContext(selectedEntityId, entities, relationships)
    : null;

  if (!context) {
    return (
      <aside
        aria-label="Entity inspector"
        className="h-full flex flex-col items-center justify-center p-6 text-center bg-[#121821] border-l border-[#273244]"
      >
        <div className="w-10 h-10 rounded-lg bg-[#171E29] border border-[#273244] flex items-center justify-center text-[#8995A8] mb-3">
          <GitBranch className="w-5 h-5" />
        </div>
        <h2 className="text-[14px] font-semibold text-[#E7ECF4]">
          Select a node or edge
        </h2>
        <p className="text-[12.5px] text-[#8995A8] mt-1.5 max-w-[240px] leading-relaxed">
          Click any entity to inspect its description, connected decisions, and supporting evidence. Double-click a node to isolate its local neighborhood.
        </p>
      </aside>
    );
  }

  const { entity, connectedEntities, relatedDecisions, supportingDocuments } =
    context;
  const palette = getEntityPalette(entity.type);

  return (
    <aside
      aria-label="Entity inspector"
      className="h-full flex flex-col bg-[#121821] border-l border-[#273244] overflow-hidden"
    >
      {/* Inspector Header */}
      <div className="px-5 py-4 border-b border-[#273244] shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11.5px] text-[#8995A8]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: palette.hex }}
                aria-hidden="true"
              />
              <span className={palette.textClass}>
                {ENTITY_TYPE_LABELS[entity.type]}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#8995A8]">{entity.code}</span>
            </div>
            <h2 className="text-[16.5px] font-semibold text-[#E7ECF4] mt-1 leading-snug">
              {entity.name}
            </h2>
            <div className="text-[12px] text-[#8995A8] mt-1">
              {entity.department}
              {entity.status ? ` · ${entity.status}` : ''}
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="p-1.5 rounded-md text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Local Neighborhood Action */}
        <div className="mt-3.5 flex items-center gap-2">
          {isLocalMode ? (
            <button
              type="button"
              onClick={onExitLocal}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
            >
              Return to Global Graph
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onFocusLocal(entity.id)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#171E29] border border-[#273244] hover:border-[#648DFF] text-[12px] font-medium text-[#E7ECF4] transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#648DFF]" />
              Focus Local Neighborhood
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
        {/* Description */}
        <section>
          <h3 className="text-[12px] font-medium text-[#8995A8] mb-1.5">
            Context Summary
          </h3>
          <p className="text-[13.5px] text-[#D3DCE8] leading-relaxed">
            {entity.description}
          </p>
        </section>

        {/* Key Attributes & Timestamps */}
        <section className="pt-4 border-t border-[#273244]">
          <h3 className="text-[12px] font-medium text-[#8995A8] mb-2.5">
            Attributes & Timestamps
          </h3>
          <dl className="space-y-2 text-[12.5px]">
            {Object.entries(entity.metadata).map(([key, value]) => (
              <div key={key} className="flex items-baseline justify-between gap-3">
                <dt className="text-[#8995A8] shrink-0">{key}</dt>
                <dd className="text-[#E7ECF4] text-right font-medium truncate">
                  {value}
                </dd>
              </div>
            ))}
            <div className="flex items-baseline justify-between gap-3 pt-1 border-t border-[#273244]/50">
              <dt className="text-[#8995A8]">First Indexed</dt>
              <dd className="font-mono text-[12px] text-[#D3DCE8] tabular-nums">
                {formatDate(entity.createdAt)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-[#8995A8]">Last Updated</dt>
              <dd className="font-mono text-[12px] text-[#D3DCE8] tabular-nums">
                {formatDate(entity.updatedAt)}
              </dd>
            </div>
          </dl>
        </section>

        {/* Connected Entities */}
        <section className="pt-4 border-t border-[#273244]">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-[12px] font-medium text-[#8995A8]">
              Connected Entities
            </h3>
            <span className="font-mono text-[11.5px] text-[#8995A8] tabular-nums">
              {connectedEntities.length}
            </span>
          </div>
          <div className="space-y-1.5">
            {connectedEntities.map(({ entity: peer, relationship, direction }) => {
              const peerPalette = getEntityPalette(peer.type);
              return (
                <button
                  key={`${relationship.id}-${peer.id}`}
                  type="button"
                  onClick={() => onSelectEntity(peer.id)}
                  className="w-full px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244]/80 hover:border-[#648DFF]/60 text-left transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: peerPalette.hex }}
                        aria-hidden="true"
                      />
                      <span className="text-[13px] font-medium text-[#E7ECF4] truncate">
                        {peer.name}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#8995A8] shrink-0">
                      {peer.code}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[#8995A8] mt-0.5 pl-4 truncate">
                    {direction === 'outgoing' ? '→ ' : '← '}
                    {relationship.label}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Related Decisions */}
        {relatedDecisions.length > 0 && (
          <section className="pt-4 border-t border-[#273244]">
            <h3 className="text-[12px] font-medium text-[#8995A8] mb-2">
              Related Decisions
            </h3>
            <div className="space-y-1.5">
              {relatedDecisions.map((dec) => (
                <button
                  key={dec.id}
                  type="button"
                  onClick={() => onSelectEntity(dec.id)}
                  className="w-full px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#9A83F5]/70 text-left transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-[#E7ECF4]">
                      {dec.name}
                    </span>
                    <span className="font-mono text-[11px] text-[#B3A1F8]">
                      {dec.code}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#8995A8] mt-1 line-clamp-2">
                    {dec.description}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Supporting Documents */}
        {supportingDocuments.length > 0 && (
          <section className="pt-4 border-t border-[#273244]">
            <h3 className="text-[12px] font-medium text-[#8995A8] mb-2">
              Linked Documents & Records
            </h3>
            <div className="space-y-1.5">
              {supportingDocuments.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onSelectEntity(doc.id)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#2EC4A6]/60 text-left transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[#4CD6BA] shrink-0" />
                    <span className="text-[12.5px] font-medium text-[#E7ECF4] truncate">
                      {doc.name}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-[#8995A8] shrink-0">
                    {doc.code}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Evidence References */}
        {entity.evidenceRefs.length > 0 && (
          <section className="pt-4 border-t border-[#273244]">
            <h3 className="text-[12px] font-medium text-[#8995A8] mb-2">
              Evidence References
            </h3>
            <div className="space-y-2">
              {entity.evidenceRefs.map((ref) => (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => onOpenEvidence(ref)}
                  className="w-full text-left p-3 rounded-lg bg-[#171E29] border border-[#273244] hover:border-[#648DFF]/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[#E7ECF4] truncate">
                      {ref.documentTitle}
                    </span>
                    {ref.pageNumber && (
                      <span className="font-mono text-[11px] text-[#4CD6BA] shrink-0">
                        p. {ref.pageNumber}
                      </span>
                    )}
                  </div>
                  {ref.section && (
                    <div className="text-[11px] text-[#8995A8] mt-0.5">
                      {ref.documentCode} · {ref.section}
                    </div>
                  )}
                  <p className="text-[12px] text-[#C5D0E0] mt-2 leading-relaxed">
                    &ldquo;{ref.excerpt}&rdquo;
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
