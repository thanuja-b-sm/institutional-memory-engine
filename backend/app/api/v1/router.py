"""Version 1 API router aggregation."""

from fastapi import APIRouter

from app.api.v1.auth import router as auth_router
from app.api.v1.graph import router as graph_router
from app.api.v1.health import router as health_router
from app.api.v1.insights import router as insights_router
from app.api.v1.memory import router as memory_router
from app.api.v1.organization import router as organization_router
from app.api.v1.overview import router as overview_router
from app.api.v1.sources import router as sources_router
from app.api.v1.timeline import router as timeline_router

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, prefix="/auth", tags=["auth"])
api_router.include_router(organization_router, tags=["organization"])
api_router.include_router(overview_router, tags=["overview"])
api_router.include_router(graph_router, tags=["graph"])
api_router.include_router(sources_router, tags=["sources"])
api_router.include_router(timeline_router, tags=["timeline"])
api_router.include_router(insights_router, tags=["insights"])
api_router.include_router(memory_router, tags=["memory"])
