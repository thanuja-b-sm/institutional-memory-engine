import React, { useMemo, useState } from 'react';
import {
  Filter,
  Network,
  Search,
  RotateCcw,
  Globe,
  Crosshair,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  Department,
  Entity,
  EntityType,
  EvidenceReference,
  GraphFilterState,
  Relationship,
  RelationshipType,
} from '../types/memory';
import { filterGraphData } from '../services/memoryService';
import {
  ENTITY_TYPE_LABELS,
  getEntityPalette,
  RELATIONSHIP_TYPE_LABELS,
} from '../utils/semantics';
import { KnowledgeGraphCanvas } from '../components/graph/KnowledgeGraphCanvas';
import { EntityInspector } from '../components/graph/EntityInspector';

interface KnowledgeGraphPageProps {
  entities: Entity[];
  relationships: Relationship[];
  selectedEntityId: string | null;
  selectedEdgeId: string | null;
  onSelectEntity: (entityId: string | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onOpenEvidence: (ref: EvidenceReference) => void;
}

const DEFAULT_FILTERS: GraphFilterState = {
  searchQuery: '',
  entityTypes: [],
  departments: [],
  relationshipTypes: [],
  mode: 'global',
  localFocusEntityId: null,
};

export function KnowledgeGraphPage({
  entities,
  relationships,
  selectedEntityId,
  selectedEdgeId,
  onSelectEntity,
  onSelectEdge,
  onOpenEvidence,
}: KnowledgeGraphPageProps) {
  const [filters, setFilters] = useState<GraphFilterState>(DEFAULT_FILTERS);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const availableEntityTypes = useMemo(
    () =>
      Array.from(new Set(entities.map((e) => e.type))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [entities]
  );

  const availableDepartments = useMemo(
    () =>
      Array.from(new Set(entities.map((e) => e.department).filter(Boolean))).sort(),
    [entities]
  );

  const availableRelTypes = useMemo(
    () =>
      Array.from(new Set(relationships.map((r) => r.type))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [relationships]
  );

  const filtered = useMemo(
    () => filterGraphData(entities, relationships, filters),
    [entities, relationships, filters]
  );

  // Exclude filtered-out peers from the inspector while preserving inspection of the currently selected entity
  const inspectorEntities = useMemo(() => {
    if (!selectedEntityId || filtered.entities.some((e) => e.id === selectedEntityId)) {
      return filtered.entities;
    }
    const selected = entities.find((e) => e.id === selectedEntityId);
    return selected ? [selected, ...filtered.entities] : filtered.entities;
  }, [entities, filtered.entities, selectedEntityId]);

  const activeFilterCount =
    filters.entityTypes.length +
    filters.departments.length +
    filters.relationshipTypes.length +
    (filters.searchQuery.trim() ? 1 : 0) +
    (filters.mode === 'local' ? 1 : 0);

  const toggleEntityType = (type: EntityType) => {
    setFilters((prev) => ({
      ...prev,
      entityTypes: prev.entityTypes.includes(type)
        ? prev.entityTypes.filter((t) => t !== type)
        : [...prev.entityTypes, type],
    }));
  };

  const toggleDepartment = (dept: Department) => {
    setFilters((prev) => ({
      ...prev,
      departments: prev.departments.includes(dept)
        ? prev.departments.filter((d) => d !== dept)
        : [...prev.departments, dept],
    }));
  };

  const toggleRelType = (rel: RelationshipType) => {
    setFilters((prev) => ({
      ...prev,
      relationshipTypes: prev.relationshipTypes.includes(rel)
        ? prev.relationshipTypes.filter((r) => r !== rel)
        : [...prev.relationshipTypes, rel],
    }));
  };

  const handleFocusLocal = (entityId: string) => {
    onSelectEntity(entityId);
    onSelectEdge(null);
    setFilters((prev) => ({
      ...prev,
      mode: 'local',
      localFocusEntityId: entityId,
    }));
  };

  const handleModeChange = (mode: 'global' | 'local') => {
    if (mode === 'local') {
      const targetId = selectedEntityId ?? entities[0]?.id ?? null;
      if (targetId) {
        onSelectEntity(targetId);
        onSelectEdge(null);
      }
      setFilters((prev) => ({
        ...prev,
        mode: 'local',
        localFocusEntityId: targetId,
      }));
    } else {
      setFilters((prev) => ({
        ...prev,
        mode: 'global',
        localFocusEntityId: null,
      }));
    }
  };

  const handleClearFilters = () => {
    setFilters(DEFAULT_FILTERS);
  };

  const filterPanelBody = (
    <div className="flex flex-col h-full bg-[#121821] border-r border-[#273244] overflow-hidden">
      {/* Top Search & Mode Toggle */}
      <div className="p-4 border-b border-[#273244] space-y-3 shrink-0">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-[#E7ECF4] flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-[#648DFF]" />
            Graph Explorer
          </span>
          <div className="flex items-center gap-2">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 text-[11.5px] text-[#8995A8] hover:text-[#E7ECF4] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              aria-label="Close graph filters"
              className="xl:hidden p-1 text-[#8995A8] hover:text-[#E7ECF4]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search Nodes */}
        <div className="relative">
          <label htmlFor="graph-node-search" className="sr-only">
            Search graph nodes
          </label>
          <Search
            className="w-3.5 h-3.5 text-[#8995A8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="graph-node-search"
            type="text"
            value={filters.searchQuery}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, searchQuery: e.target.value }))
            }
            placeholder="Filter nodes by name or ID..."
            className="w-full h-8.5 pl-8 pr-3 rounded-lg bg-[#0D1117] border border-[#273244] text-[12.5px] text-[#E7ECF4] placeholder:text-[#6B778B] focus:border-[#648DFF]"
          />
        </div>

        {/* Global / Local Toggle */}
        <div
          role="group"
          aria-label="Graph scope mode"
          className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0D1117] border border-[#273244]"
        >
          <button
            type="button"
            onClick={() => handleModeChange('global')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap ${
              filters.mode === 'global'
                ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                : 'text-[#8995A8] hover:text-[#E7ECF4]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            Global Graph
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('local')}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-[12px] font-medium transition-colors whitespace-nowrap ${
              filters.mode === 'local'
                ? 'bg-[#171E29] text-[#E7ECF4] border border-[#273244]'
                : 'text-[#8995A8] hover:text-[#E7ECF4]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Local Graph
          </button>
        </div>

        <div className="flex items-center justify-between text-[11.5px] text-[#8995A8] font-mono tabular-nums pt-0.5">
          <span>
            {filtered.entities.length} / {entities.length} nodes
          </span>
          <span>
            {filtered.relationships.length} / {relationships.length} edges
          </span>
        </div>
      </div>

      {/* Scrollable Filters & Quick Entity List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Quick Node Jump List when searching */}
        {filters.searchQuery.trim().length > 0 && (
          <section>
            <div className="text-[11.5px] font-medium text-[#8995A8] mb-2">
              Matching Entities ({filtered.entities.length})
            </div>
            <div className="space-y-1">
              {filtered.entities.slice(0, 6).map((entity) => {
                const palette = getEntityPalette(entity.type);
                const isSel = selectedEntityId === entity.id;
                return (
                  <button
                    key={entity.id}
                    type="button"
                    onClick={() => {
                      onSelectEntity(entity.id);
                      onSelectEdge(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-[12px] transition-colors ${
                      isSel
                        ? 'bg-[#1F2A3B] text-[#E7ECF4]'
                        : 'text-[#C5D0E0] hover:bg-[#171E29]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: palette.hex }}
                      />
                      <span className="truncate">{entity.name}</span>
                    </span>
                    <span className="font-mono text-[10.5px] text-[#8995A8] shrink-0">
                      {entity.code}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Entity Types */}
        <section>
          <div className="text-[11.5px] font-medium text-[#8995A8] mb-2">
            Entity Type
          </div>
          <div className="space-y-1">
            {availableEntityTypes.map((type) => {
              const checked = filters.entityTypes.includes(type);
              const palette = getEntityPalette(type);
              const count = entities.filter((e) => e.type === type).length;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => toggleEntityType(type)}
                  aria-pressed={checked}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12.5px] transition-colors ${
                    checked
                      ? 'bg-[#171E29] text-[#E7ECF4] border border-[#648DFF]/50'
                      : 'text-[#A8B3C5] hover:bg-[#171E29]/60 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: palette.hex }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{ENTITY_TYPE_LABELS[type] ?? type}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#6B778B] tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Department / Unit Filter */}
        <section className="pt-4 border-t border-[#273244]">
          <div className="text-[11.5px] font-medium text-[#8995A8] mb-2">
            Unit / Domain
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {availableDepartments.map((dept) => {
              const active = filters.departments.includes(dept);
              return (
                <button
                  key={dept}
                  type="button"
                  onClick={() => toggleDepartment(dept)}
                  aria-pressed={active}
                  className={`px-2.5 py-1.5 rounded-md text-[12px] text-left transition-colors truncate ${
                    active
                      ? 'bg-[#648DFF]/15 text-[#E7ECF4] border border-[#648DFF]/60'
                      : 'bg-[#171E29]/60 text-[#8995A8] hover:text-[#E7ECF4] border border-[#273244]'
                  }`}
                >
                  {dept}
                </button>
              );
            })}
          </div>
        </section>

        {/* Relationship Type Filter */}
        <section className="pt-4 border-t border-[#273244]">
          <div className="text-[11.5px] font-medium text-[#8995A8] mb-2">
            Relationship Type
          </div>
          <div className="space-y-1">
            {availableRelTypes.map((rel) => {
              const active = filters.relationshipTypes.includes(rel);
              return (
                <button
                  key={rel}
                  type="button"
                  onClick={() => toggleRelType(rel)}
                  aria-pressed={active}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[12px] transition-colors ${
                    active
                      ? 'bg-[#171E29] text-[#E7ECF4] border border-[#648DFF]/50'
                      : 'text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29]/50 border border-transparent'
                  }`}
                >
                  <span className="truncate">
                    {RELATIONSHIP_TYPE_LABELS[rel] ?? rel}
                  </span>
                  {rel === 'CONTRADICTS' && (
                    <span className="text-[10.5px] text-[#F28289]">Assessment</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );

  if (entities.length === 0) {
    return (
      <div className="p-6 lg:p-8 max-w-4xl mx-auto">
        <div className="rounded-xl bg-[#121821] border border-[#273244] p-10 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#171E29] border border-[#273244] flex items-center justify-center mx-auto text-[#648DFF]">
            <Network className="w-6 h-6" />
          </div>
          <h2 className="text-[20px] font-semibold text-[#E7ECF4] mt-4">
            No Entities Indexed Yet
          </h2>
          <p className="text-[14px] text-[#8995A8] mt-2 max-w-md mx-auto leading-relaxed">
            This workspace does not yet contain knowledge graph nodes or documented relationships. Import or ingest source documents to build the graph.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-4rem)] flex overflow-hidden relative">
      {/* Desktop Left Filter Panel */}
      <div className="hidden xl:block w-[264px] shrink-0 h-full">
        {filterPanelBody}
      </div>

      {/* Mobile / Tablet Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-40 xl:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div className="relative w-[280px] max-w-[85vw] h-full z-10">
            {filterPanelBody}
          </div>
        </div>
      )}

      {/* Center Interactive Graph Viewport */}
      <div className="flex-1 min-w-0 h-full relative flex flex-col">
        {/* Compact Floating Toolbar for Tablet/Mobile Filters & Local Focus Indicator */}
        <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
          {filters.mode === 'local' && filters.localFocusEntityId && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#121821]/95 border border-[#648DFF]/50 text-[12px] text-[#E7ECF4]">
              <span>
                Local focus:{' '}
                <strong className="font-mono text-[#89ABFF]">
                  {filters.localFocusEntityId}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => handleModeChange('global')}
                className="text-[#8995A8] hover:text-[#E7ECF4]"
                aria-label="Exit local focus mode"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121821]/95 border border-[#273244] text-[12px] font-medium text-[#E7ECF4]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#648DFF]" />
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
        </div>

        <KnowledgeGraphCanvas
          entities={filtered.entities}
          relationships={filtered.relationships}
          selectedEntityId={selectedEntityId}
          selectedEdgeId={selectedEdgeId}
          focusNodeId={filters.localFocusEntityId}
          isLocalMode={filters.mode === 'local'}
          onSelectNode={(id) => {
            onSelectEntity(id);
            onSelectEdge(null);
          }}
          onDoubleClickNode={handleFocusLocal}
          onSelectEdge={(id) => {
            onSelectEdge(id);
            onSelectEntity(null);
          }}
          onClearSelection={() => {
            onSelectEntity(null);
            onSelectEdge(null);
          }}
        />
      </div>

      {/* Right Inspector Panel (Desktop Docked) */}
      <div className="hidden md:block w-[336px] shrink-0 h-full">
        <EntityInspector
          entities={inspectorEntities}
          relationships={filtered.relationships}
          selectedEntityId={selectedEntityId}
          selectedEdgeId={selectedEdgeId}
          isLocalMode={filters.mode === 'local'}
          onSelectEntity={(id) => {
            onSelectEntity(id);
            onSelectEdge(null);
          }}
          onFocusLocal={handleFocusLocal}
          onExitLocal={() => handleModeChange('global')}
          onOpenEvidence={onOpenEvidence}
        />
      </div>

      {/* Mobile Inspector Bottom Sheet when a node/edge is selected */}
      {(selectedEntityId || selectedEdgeId) && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-30 h-[55vh] border-t border-[#273244] shadow-2xl">
          <EntityInspector
            entities={inspectorEntities}
            relationships={filtered.relationships}
            selectedEntityId={selectedEntityId}
            selectedEdgeId={selectedEdgeId}
            isLocalMode={filters.mode === 'local'}
            onSelectEntity={(id) => {
              onSelectEntity(id);
              onSelectEdge(null);
            }}
            onFocusLocal={handleFocusLocal}
            onExitLocal={() => handleModeChange('global')}
            onOpenEvidence={onOpenEvidence}
            onClose={() => {
              onSelectEntity(null);
              onSelectEdge(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
