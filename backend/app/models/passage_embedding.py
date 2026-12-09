"""Derived vector windows for immutable source passages."""

from pgvector.sqlalchemy import Vector
from sqlalchemy import CheckConstraint, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class PassageEmbedding(Base):
    __tablename__ = "passage_embeddings"
    __table_args__ = (
        CheckConstraint("window_index >= 0 AND start_offset >= 0 AND end_offset > start_offset", name="valid_window"),
    )

    passage_id: Mapped[int] = mapped_column(ForeignKey("source_chunks.id", ondelete="CASCADE"), primary_key=True)
    profile: Mapped[str] = mapped_column(String(96), primary_key=True)
    window_index: Mapped[int] = mapped_column(Integer, primary_key=True)
    start_offset: Mapped[int] = mapped_column(Integer)
    end_offset: Mapped[int] = mapped_column(Integer)
    embedding: Mapped[list[float]] = mapped_column(Vector(384))
