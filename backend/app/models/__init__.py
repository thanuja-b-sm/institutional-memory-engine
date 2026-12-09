"""ORM model registry exporting all SQLAlchemy models and Base metadata."""

from app.models.ask_memory import AskApproval
from app.models.association import (
    AvailabilityStatus,
    EventEntity,
    EvidenceClassification,
    EvidenceRole,
    InsightEvidence,
    RelationshipEvidence,
)
from app.models.auth import (
    VALID_MEMBERSHIP_ROLES,
    LoginRateLimit,
    MembershipRole,
    OrganizationMembership,
    User,
    UserSession,
)
from app.models.base import Base
from app.models.decision import Decision, DecisionArchiveEvent, DecisionCitation, DecisionReview, DecisionVersion, Incident
from app.models.document_analysis import DocumentAnalysis
from app.models.entity import Entity
from app.models.event import Event
from app.models.knowledge_map import (
    EDGE_REVIEW_STATUSES,
    EPISTEMIC_CATEGORIES,
    HYPOTHESIS_STATUSES,
    KNOWLEDGE_NODE_KINDS,
    KNOWLEDGE_RELATIONSHIP_TYPES,
    IncidentAnalysis,
    IncidentReassessment,
    KnowledgeEdge,
    KnowledgeEdgeEvidence,
    KnowledgeReviewEvent,
)
from app.models.memory_insight import InsightSeverity, InsightStatus, MemoryInsight
from app.models.organization import Organization
from app.models.passage_embedding import PassageEmbedding
from app.models.relationship import EvidenceStatus, Relationship, ReviewStatus
from app.models.review_assistance import ReviewAssistance
from app.models.source import EvidenceArtifact, ExtractionRevision, Source, SourceChunk, SourceStatus
from app.models.timeline import (
    DATE_PRECISIONS,
    DEPENDENCY_TYPES,
    RESPONSIBILITY_ROLES,
    TIMELINE_ITEM_KINDS,
    TIMELINE_PRIORITIES,
    TIMELINE_REVIEW_STATES,
    TIMELINE_STATUSES,
    Initiative,
    TimelineAssignment,
    TimelineDependency,
    TimelineHistory,
    TimelineItem,
)

__all__ = [
    "AskApproval",
    "AvailabilityStatus",
    "Base",
    "DATE_PRECISIONS",
    "DEPENDENCY_TYPES",
    "Decision",
    "DecisionArchiveEvent",
    "DecisionCitation",
    "DecisionReview",
    "DecisionVersion",
    "DocumentAnalysis",
    "Entity",
    "Incident",
    "Event",
    "EventEntity",
    "EvidenceArtifact",
    "ExtractionRevision",
    "EvidenceClassification",
    "EvidenceRole",
    "EvidenceStatus",
    "HYPOTHESIS_STATUSES",
    "IncidentAnalysis",
    "IncidentReassessment",
    "Initiative",
    "InsightEvidence",
    "InsightSeverity",
    "InsightStatus",
    "KNOWLEDGE_NODE_KINDS",
    "KNOWLEDGE_RELATIONSHIP_TYPES",
    "KnowledgeEdge",
    "KnowledgeEdgeEvidence",
    "KnowledgeReviewEvent",
    "LoginRateLimit",
    "MembershipRole",
    "MemoryInsight",
    "Organization",
    "OrganizationMembership",
    "PassageEmbedding",
    "RESPONSIBILITY_ROLES",
    "Relationship",
    "RelationshipEvidence",
    "ReviewAssistance",
    "ReviewStatus",
    "Source",
    "SourceChunk",
    "SourceStatus",
    "TIMELINE_ITEM_KINDS",
    "TIMELINE_PRIORITIES",
    "TIMELINE_REVIEW_STATES",
    "TIMELINE_STATUSES",
    "TimelineAssignment",
    "TimelineDependency",
    "TimelineHistory",
    "TimelineItem",
    "User",
    "UserSession",
    "VALID_MEMBERSHIP_ROLES",
]
