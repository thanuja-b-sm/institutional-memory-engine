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
from app.models.memory_insight import InsightSeverity, InsightStatus, MemoryInsight
from app.models.organization import Organization
from app.models.passage_embedding import PassageEmbedding
from app.models.relationship import EvidenceStatus, Relationship, ReviewStatus
from app.models.review_assistance import ReviewAssistance
from app.models.source import EvidenceArtifact, ExtractionRevision, Source, SourceChunk, SourceStatus

__all__ = [
    "AskApproval",
    "AvailabilityStatus",
    "Base",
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
    "InsightEvidence",
    "InsightSeverity",
    "InsightStatus",
    "LoginRateLimit",
    "MembershipRole",
    "MemoryInsight",
    "Organization",
    "OrganizationMembership",
    "PassageEmbedding",
    "Relationship",
    "RelationshipEvidence",
    "ReviewAssistance",
    "ReviewStatus",
    "Source",
    "SourceChunk",
    "SourceStatus",
    "User",
    "UserSession",
    "VALID_MEMBERSHIP_ROLES",
]
