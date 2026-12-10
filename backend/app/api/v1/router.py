"""Version 1 API router aggregation."""

from fastapi import APIRouter

from app.api.v1.ask_memory import router as ask_memory_router
from app.api.v1.auth import router as auth_router
from app.api.v1.decisions import router as decisions_router
from app.api.v1.document_analysis import router as document_analysis_router
from app.api.v1.health import router as health_router
from app.api.v1.insights import router as insights_router
from app.api.v1.knowledge_map import router as knowledge_map_router
from app.api.v1.memory import router as memory_router
from app.api.v1.organization import router as organization_router
from app.api.v1.review_assistance import router as review_assistance_router
from app.api.v1.sources import router as sources_router
from app.api.v1.timeline import router as timeline_router
from app.api.v1.workspace import router as workspace_router

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, prefix="/auth", tags=["auth"])
api_router.include_router(organization_router, tags=["organization"])
api_router.include_router(workspace_router, tags=["workspace"])
api_router.include_router(sources_router, tags=["sources"])
api_router.include_router(document_analysis_router, tags=["document analysis"])
api_router.include_router(insights_router, tags=["insights"])
api_router.include_router(memory_router, tags=["memory"])
api_router.include_router(ask_memory_router, tags=["ask memory"])
api_router.include_router(decisions_router, tags=["decisions"])
api_router.include_router(knowledge_map_router, tags=["knowledge map"])
api_router.include_router(timeline_router, tags=["timeline"])
api_router.include_router(review_assistance_router, tags=["review assistance"])
