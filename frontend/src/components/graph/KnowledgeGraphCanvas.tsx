import React, { useEffect, useRef, useState } from 'react';
import cytoscape, { Core, ElementDefinition } from 'cytoscape';
import { Maximize2, Minus, Plus, RotateCcw } from 'lucide-react';
import { Entity, Relationship } from '../../types/memory';
import { getEntityPalette, SEMANTIC_PALETTES } from '../../utils/semantics';

interface KnowledgeGraphCanvasProps {
  entities: Entity[];
  relationships: Relationship[];
  selectedEntityId: string | null;
  selectedEdgeId: string | null;
  focusNodeId?: string | null;
  isLocalMode?: boolean;
  compact?: boolean;
  onSelectNode?: (entityId: string) => void;
  onDoubleClickNode?: (entityId: string) => void;
  onSelectEdge?: (relationshipId: string) => void;
  onClearSelection?: () => void;
}

function getNodeSize(type: Entity['type'], compact: boolean): number {
  const scale = compact ? 0.78 : 1;
  switch (type) {
    case 'decision':
    case 'recommendation':
    case 'incident':
      return Math.round(36 * scale);
    case 'finding':
    case 'risk':
    case 'assumption':
      return Math.round(32 * scale);
    case 'organization':
    case 'program':
    case 'commission':
    case 'organizational_unit':
    case 'department':
      return Math.round(30 * scale);
    default:
      return Math.round(28 * scale);
  }
}

export function KnowledgeGraphCanvas({
  entities,
  relationships,
  selectedEntityId,
  selectedEdgeId,
  focusNodeId,
  isLocalMode = false,
  compact = false,
  onSelectNode,
  onDoubleClickNode,
  onSelectEdge,
  onClearSelection,
}: KnowledgeGraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  // Store latest callbacks in refs so Cytoscape listeners never stale-close or force remount
  const callbacksRef = useRef({
    onSelectNode,
    onDoubleClickNode,
    onSelectEdge,
    onClearSelection,
  });
  callbacksRef.current = {
    onSelectNode,
    onDoubleClickNode,
    onSelectEdge,
    onClearSelection,
  };

  useEffect(() => {
    if (!containerRef.current) return;

    const elements: ElementDefinition[] = [
      ...entities.map((entity) => {
        const palette = getEntityPalette(entity.type);
        const size = getNodeSize(entity.type, compact);
        return {
          data: {
            id: entity.id,
            label: compact ? entity.code : entity.name,
            code: entity.code,
            type: entity.type,
            department: entity.department,
            color: palette.hex,
            size,
          },
          position: entity.layoutHint
            ? { x: entity.layoutHint.x, y: entity.layoutHint.y }
            : undefined,
        };
      }),
      ...relationships.map((rel) => ({
        data: {
          id: rel.id,
          source: rel.sourceId,
          target: rel.targetId,
          label: rel.label,
          relType: rel.type,
          isConflict: rel.type === 'CONTRADICTS',
        },
      })),
    ];

    const hasAllHints =
      !isLocalMode && entities.every((e) => Boolean(e.layoutHint));

    const layoutConfig = isLocalMode
      ? {
          name: 'concentric',
          fit: true,
          padding: compact ? 26 : 56,
          minNodeSpacing: compact ? 45 : 70,
          concentric: (node: { id: () => string }) =>
            node.id() === focusNodeId ? 10 : 5,
          levelWidth: () => 2,
          animate: false,
        }
      : hasAllHints
      ? {
          name: 'preset',
          fit: true,
          padding: compact ? 22 : 48,
        }
      : {
          name: 'cose',
          fit: true,
          padding: compact ? 24 : 50,
          idealEdgeLength: () => 120,
          nodeRepulsion: () => 8500,
          animate: false,
        };

    const cy = cytoscape({
      container: containerRef.current,
      elements,
      layout: layoutConfig,
      minZoom: 0.35,
      maxZoom: 2.4,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': '#171E29',
            'border-width': 2.2,
            'border-color': 'data(color)',
            width: 'data(size)',
            height: 'data(size)',
            label: 'data(label)',
            color: '#DCE4F0',
            'font-family': 'DM Sans, sans-serif',
            'font-size': compact ? 10 : 11.5,
            'font-weight': 500,
            'text-valign': 'bottom',
            'text-halign': 'center',
            'text-margin-y': 7,
            'text-background-color': '#0D1117',
            'text-background-opacity': 0.85,
            'text-background-padding': '3px',
            'text-background-shape': 'roundrectangle',
            'text-max-width': compact ? '84px' : '125px',
            'text-wrap': 'ellipsis',
            'overlay-opacity': 0,
            'transition-property': 'opacity, border-width, background-color',
            'transition-duration': 150,
          },
        },
        {
          selector: 'node[type = "decision"]',
          style: {
            shape: 'diamond',
          },
        },
        {
          selector: 'node[type = "risk"]',
          style: {
            shape: 'hexagon',
          },
        },
        {
          selector: 'node[type = "document"], node[type = "record"]',
          style: {
            shape: 'round-rectangle',
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.4,
            'line-color': '#2E3B50',
            'target-arrow-color': '#3E4F6B',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 0.8,
            'curve-style': 'bezier',
            label: compact ? '' : 'data(label)',
            color: '#79869C',
            'font-family': 'DM Sans, sans-serif',
            'font-size': 9.5,
            'text-rotation': 'autorotate',
            'text-background-color': '#0D1117',
            'text-background-opacity': 0.85,
            'text-background-padding': '2px',
            'text-opacity': 0,
            'overlay-opacity': 0,
            'transition-property': 'opacity, line-color, width',
            'transition-duration': 150,
          },
        },
        {
          selector: 'edge[?isConflict]',
          style: {
            'line-color': '#E55B64',
            'target-arrow-color': '#E55B64',
            'line-style': 'dashed',
            width: 2.2,
            'text-opacity': compact ? 0 : 0.95,
            color: '#F28289',
          },
        },
        {
          selector: '.dimmed',
          style: {
            opacity: 0.18,
          },
        },
        {
          selector: '.highlighted-node',
          style: {
            'border-width': 3.2,
            'background-color': '#1F2A3B',
            color: '#FFFFFF',
            'z-index': 20,
          },
        },
        {
          selector: '.highlighted-edge',
          style: {
            'line-color': '#648DFF',
            'target-arrow-color': '#648DFF',
            width: 2.4,
            'text-opacity': compact ? 0 : 1,
            color: '#C7D6F5',
            'z-index': 15,
          },
        },
        {
          selector: 'node.selected-item',
          style: {
            'border-width': 3.5,
            'background-color': '#233148',
            color: '#FFFFFF',
            'font-weight': 600,
            'z-index': 30,
          },
        },
        {
          selector: 'edge.selected-item',
          style: {
            'line-color': '#9A83F5',
            'target-arrow-color': '#9A83F5',
            width: 2.8,
            'text-opacity': 1,
            color: '#E7ECF4',
            'z-index': 25,
          },
        },
      ],
    });

    cyRef.current = cy;

    // Hover highlights direct neighborhood
    cy.on('mouseover', 'node', (evt) => {
      const node = evt.target;
      const neighborhood = node.closedNeighborhood();
      cy.elements().not(neighborhood).addClass('dimmed');
      neighborhood.nodes().addClass('highlighted-node');
      neighborhood.edges().addClass('highlighted-edge');
      setHoveredLabel(`${node.data('label')} (${node.data('code')})`);
      if (containerRef.current) containerRef.current.style.cursor = 'pointer';
    });

    cy.on('mouseout', 'node', () => {
      cy.elements().removeClass('dimmed highlighted-node highlighted-edge');
      setHoveredLabel(null);
      if (containerRef.current) containerRef.current.style.cursor = 'grab';
    });

    cy.on('mouseover', 'edge', (evt) => {
      const edge = evt.target;
      edge.addClass('highlighted-edge');
      edge.connectedNodes().addClass('highlighted-node');
      setHoveredLabel(`Relationship: ${edge.data('label')}`);
      if (containerRef.current) containerRef.current.style.cursor = 'pointer';
    });

    cy.on('mouseout', 'edge', () => {
      cy.elements().removeClass('highlighted-node highlighted-edge');
      setHoveredLabel(null);
      if (containerRef.current) containerRef.current.style.cursor = 'grab';
    });

    cy.on('tap', 'node', (evt) => {
      const id = evt.target.id();
      callbacksRef.current.onSelectNode?.(id);
    });

    cy.on('dbltap', 'node', (evt) => {
      const id = evt.target.id();
      callbacksRef.current.onDoubleClickNode?.(id);
    });

    cy.on('tap', 'edge', (evt) => {
      const id = evt.target.id();
      callbacksRef.current.onSelectEdge?.(id);
    });

    cy.on('tap', (evt) => {
      if (evt.target === cy) {
        callbacksRef.current.onClearSelection?.();
      }
    });

    const handleResize = () => {
      cy.resize();
      cy.fit(undefined, compact ? 24 : 44);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      cy.destroy();
      cyRef.current = null;
    };
  }, [entities, relationships, isLocalMode, focusNodeId, compact]);

  // Reflect selection state without tearing down Cytoscape instance
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;

    cy.elements().removeClass('selected-item');

    if (selectedEntityId) {
      const node = cy.getElementById(selectedEntityId);
      if (node.nonempty()) {
        node.addClass('selected-item');
      }
    }

    if (selectedEdgeId) {
      const edge = cy.getElementById(selectedEdgeId);
      if (edge.nonempty()) {
        edge.addClass('selected-item');
      }
    }
  }, [selectedEntityId, selectedEdgeId, entities, relationships]);

  const handleZoomIn = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({
      level: Math.min(cy.zoom() * 1.25, 2.4),
      renderedPosition: {
        x: (containerRef.current?.clientWidth ?? 600) / 2,
        y: (containerRef.current?.clientHeight ?? 400) / 2,
      },
    });
  };

  const handleZoomOut = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({
      level: Math.max(cy.zoom() * 0.8, 0.35),
      renderedPosition: {
        x: (containerRef.current?.clientWidth ?? 600) / 2,
        y: (containerRef.current?.clientHeight ?? 400) / 2,
      },
    });
  };

  const handleFit = () => {
    cyRef.current?.fit(undefined, compact ? 24 : 48);
  };

  const handleReset = () => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass('dimmed highlighted-node highlighted-edge');
    cy.fit(undefined, compact ? 24 : 48);
    onClearSelection?.();
  };

  return (
    <div
      data-testid={compact ? 'graph-preview-canvas' : 'knowledge-graph-canvas'}
      data-node-count={entities.length}
      data-edge-count={relationships.length}
      className="relative w-full h-full bg-[#0D1117] overflow-hidden select-none"
      style={{
        backgroundImage:
          'radial-gradient(rgba(137, 149, 168, 0.14) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
      }}
    >
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive organizational knowledge graph"
      />

      {/* Empty state if filters yield zero nodes */}
      {entities.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#0D1117]/90">
          <p className="text-[14px] font-medium text-[#E7ECF4]">
            No graph entities match the active filters
          </p>
          <p className="text-[12.5px] text-[#8995A8] mt-1 max-w-sm">
            Adjust your entity type, department, or relationship filters to restore visible memory connections.
          </p>
        </div>
      )}

      {/* Hover Status Hint */}
      {!compact && hoveredLabel && (
        <div className="absolute top-3 left-3 pointer-events-none px-3 py-1.5 rounded-md bg-[#121821]/95 border border-[#273244] text-[12px] text-[#E7ECF4]">
          {hoveredLabel}
        </div>
      )}

      {/* Graph Controls */}
      {!compact && (
        <div className="absolute bottom-4 right-4 flex items-center gap-1 p-1 rounded-lg bg-[#121821]/95 border border-[#273244]">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Zoom in graph"
            title="Zoom in"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29] transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Zoom out graph"
            title="Zoom out"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29] transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <div className="w-px h-4 bg-[#273244] mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={handleFit}
            aria-label="Fit graph to view"
            title="Fit to screen"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29] transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label="Reset graph view"
            title="Reset graph"
            className="w-8 h-8 rounded-md flex items-center justify-center text-[#8995A8] hover:text-[#E7ECF4] hover:bg-[#171E29] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Semantic Color Legend */}
      {!compact && (
        <div className="hidden md:flex absolute bottom-4 left-4 items-center gap-4 px-3.5 py-2 rounded-lg bg-[#121821]/95 border border-[#273244] text-[11.5px] text-[#8995A8]">
          {Object.values(SEMANTIC_PALETTES).map((p) => (
            <div key={p.group} className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: p.hex }}
                aria-hidden="true"
              />
              <span>
                {p.group === 'people'
                  ? 'People / Depts'
                  : p.group === 'evidence'
                  ? 'Evidence'
                  : p.group === 'decision'
                  ? 'Decisions'
                  : p.group === 'event'
                  ? 'Ops / Assumptions'
                  : 'Risks / Conflicts'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
