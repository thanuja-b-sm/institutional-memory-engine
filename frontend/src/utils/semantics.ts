import { EntityType, RelationshipType, SemanticGroup } from '../types/memory';

export interface SemanticPalette {
  group: SemanticGroup;
  label: string;
  hex: string;
  bgTint: string;
  borderTint: string;
  textClass: string;
  dotClass: string;
}

export const SEMANTIC_PALETTES: Record<SemanticGroup, SemanticPalette> = {
  people: {
    group: 'people',
    label: 'People & Departments',
    hex: '#648DFF',
    bgTint: 'rgba(100, 141, 255, 0.12)',
    borderTint: 'rgba(100, 141, 255, 0.35)',
    textClass: 'text-[#89ABFF]',
    dotClass: 'bg-[#648DFF]',
  },
  evidence: {
    group: 'evidence',
    label: 'Evidence & Verified Records',
    hex: '#2EC4A6',
    bgTint: 'rgba(46, 196, 166, 0.12)',
    borderTint: 'rgba(46, 196, 166, 0.35)',
    textClass: 'text-[#4CD6BA]',
    dotClass: 'bg-[#2EC4A6]',
  },
  decision: {
    group: 'decision',
    label: 'Decisions',
    hex: '#9A83F5',
    bgTint: 'rgba(154, 131, 245, 0.14)',
    borderTint: 'rgba(154, 131, 245, 0.4)',
    textClass: 'text-[#B3A1F8]',
    dotClass: 'bg-[#9A83F5]',
  },
  event: {
    group: 'event',
    label: 'Events, Operations & Assumptions',
    hex: '#E5A93C',
    bgTint: 'rgba(229, 169, 60, 0.12)',
    borderTint: 'rgba(229, 169, 60, 0.35)',
    textClass: 'text-[#F0BD5E]',
    dotClass: 'bg-[#E5A93C]',
  },
  risk: {
    group: 'risk',
    label: 'Risks & Conflicts',
    hex: '#E55B64',
    bgTint: 'rgba(229, 91, 100, 0.14)',
    borderTint: 'rgba(229, 91, 100, 0.4)',
    textClass: 'text-[#F28289]',
    dotClass: 'bg-[#E55B64]',
  },
};

export function getSemanticGroupForEntityType(type: EntityType): SemanticGroup {
  switch (type) {
    case 'person':
    case 'department':
      return 'people';
    case 'document':
    case 'record':
      return 'evidence';
    case 'decision':
      return 'decision';
    case 'risk':
      return 'risk';
    case 'event':
    case 'assumption':
    case 'order':
    case 'supplier':
    case 'process':
    default:
      return 'event';
  }
}

export function getEntityPalette(type: EntityType): SemanticPalette {
  return SEMANTIC_PALETTES[getSemanticGroupForEntityType(type)];
}

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  person: 'Person',
  department: 'Department',
  supplier: 'Supplier',
  order: 'Order & Delivery',
  decision: 'Decision',
  document: 'Document',
  record: 'Verified Record',
  event: 'Event',
  assumption: 'Assumption',
  process: 'Process',
  risk: 'Risk / Conflict',
};

export const RELATIONSHIP_TYPE_LABELS: Record<RelationshipType, string> = {
  BELONGS_TO: 'Belongs To',
  MANAGES: 'Manages',
  AUTHORED_BY: 'Authored By',
  TRIGGERED: 'Triggered',
  DEPENDS_ON: 'Depends On',
  BASED_ON: 'Based On',
  DOCUMENTED_IN: 'Documented In',
  CONTRADICTS: 'Contradicts',
  IMPACTS: 'Impacts',
  SELECTED: 'Selected',
  SUPPLIED_BY: 'Supplied By',
  APPROVED_BY: 'Approved By',
  EXECUTES: 'Executes',
};

export const ALL_DEPARTMENTS = [
  'Sales',
  'Procurement',
  'Inventory',
  'Finance',
  'Logistics',
  'Management',
] as const;

export const ALL_ENTITY_TYPES: EntityType[] = [
  'person',
  'department',
  'decision',
  'document',
  'record',
  'order',
  'supplier',
  'assumption',
  'event',
  'process',
  'risk',
];

export const ALL_RELATIONSHIP_TYPES: RelationshipType[] = [
  'TRIGGERED',
  'BASED_ON',
  'SELECTED',
  'DOCUMENTED_IN',
  'CONTRADICTS',
  'IMPACTS',
  'DEPENDS_ON',
  'APPROVED_BY',
  'SUPPLIED_BY',
  'MANAGES',
  'BELONGS_TO',
  'AUTHORED_BY',
  'EXECUTES',
];
