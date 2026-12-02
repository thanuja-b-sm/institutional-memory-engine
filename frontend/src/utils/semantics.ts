import {
  EntityType,
  EvidenceClassification,
  RelationshipType,
  SemanticGroup,
} from '../types/memory';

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
    label: 'Organisations & Units',
    hex: '#648DFF',
    bgTint: 'rgba(100, 141, 255, 0.12)',
    borderTint: 'rgba(100, 141, 255, 0.35)',
    textClass: 'text-[#89ABFF]',
    dotClass: 'bg-[#648DFF]',
  },
  evidence: {
    group: 'evidence',
    label: 'Implementations & Records',
    hex: '#2EC4A6',
    bgTint: 'rgba(46, 196, 166, 0.12)',
    borderTint: 'rgba(46, 196, 166, 0.35)',
    textClass: 'text-[#4CD6BA]',
    dotClass: 'bg-[#2EC4A6]',
  },
  decision: {
    group: 'decision',
    label: 'Decisions & Recommendations',
    hex: '#9A83F5',
    bgTint: 'rgba(154, 131, 245, 0.14)',
    borderTint: 'rgba(154, 131, 245, 0.4)',
    textClass: 'text-[#B3A1F8]',
    dotClass: 'bg-[#9A83F5]',
  },
  event: {
    group: 'event',
    label: 'Missions, Systems & Events',
    hex: '#E5A93C',
    bgTint: 'rgba(229, 169, 60, 0.12)',
    borderTint: 'rgba(229, 169, 60, 0.35)',
    textClass: 'text-[#F0BD5E]',
    dotClass: 'bg-[#E5A93C]',
  },
  risk: {
    group: 'risk',
    label: 'Findings, Incidents & Risks',
    hex: '#E55B64',
    bgTint: 'rgba(229, 91, 100, 0.14)',
    borderTint: 'rgba(229, 91, 100, 0.4)',
    textClass: 'text-[#F28289]',
    dotClass: 'bg-[#E55B64]',
  },
};

export function getSemanticGroupForEntityType(type: EntityType): SemanticGroup {
  switch (type) {
    case 'organization':
    case 'program':
    case 'commission':
    case 'organizational_unit':
    case 'person':
    case 'department':
      return 'people';
    case 'implementation':
    case 'document':
    case 'record':
      return 'evidence';
    case 'decision':
    case 'recommendation':
      return 'decision';
    case 'finding':
    case 'incident':
    case 'risk':
      return 'risk';
    case 'mission':
    case 'technical_component':
    case 'event':
    case 'assumption':
    case 'process':
    default:
      return 'event';
  }
}

export function getEntityPalette(type: EntityType): SemanticPalette {
  return SEMANTIC_PALETTES[getSemanticGroupForEntityType(type)];
}

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  organization: 'Organisation',
  program: 'Programme',
  commission: 'Investigation Board',
  organizational_unit: 'Organisational Unit',
  mission: 'Mission',
  incident: 'Incident',
  technical_component: 'Technical Component',
  decision: 'Launch Decision',
  finding: 'Investigation Finding',
  recommendation: 'Formal Recommendation',
  implementation: 'Documented Implementation',
  document: 'Document',
  record: 'Verified Record',
  risk: 'Risk / Conflict',
  person: 'Person / Role',
  department: 'Department',
  event: 'Event',
  assumption: 'Assumption',
  process: 'Process',
};

export const RELATIONSHIP_TYPE_LABELS: Record<RelationshipType, string> = {
  BELONGS_TO: 'Belongs To',
  MANAGES: 'Manages',
  AUTHORED_BY: 'Issued / Authored',
  TRIGGERED: 'Triggered / Caused',
  DEPENDS_ON: 'Depends On',
  BASED_ON: 'Based On',
  DOCUMENTED_IN: 'Documented In',
  CONTRADICTS: 'Challenges / Diverges From',
  IMPACTS: 'Impacts',
  SELECTED: 'Selected',
  APPROVED_BY: 'Approved By',
  EXECUTES: 'Executed',
};

export const EVIDENCE_CLASSIFICATION_LABELS: Record<EvidenceClassification, string> = {
  documented_fact: 'Documented Fact',
  investigation_finding: 'Investigation Finding',
  formal_recommendation: 'Formal Recommendation',
  documented_implementation: 'Documented Implementation',
  analyst_synthesis: 'Analyst Synthesis',
  unknown: 'Unclassified',
};
