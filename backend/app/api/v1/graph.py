"""Knowledge graph, entity detail, and neighborhood API routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_auth, raise_http_for_service_error
from app.core.database import get_db
from app.schemas.memory import EntityDetailResponse, GraphResponse
from app.services.auth_service import AuthContext
from app.services.memory_repository import (
    get_entity_detail,
    get_entity_neighborhood,
    get_graph,
)

router = APIRouter()


@router.get(
    "/graph",
    response_model=GraphResponse,
    summary="Get organizational knowledge graph",
)
def read_graph(
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> GraphResponse:
    """Return all entities and directional relationships for an authorized organization."""
    try:
        return get_graph(
            db,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get(
    "/graph/{entity_id}",
    response_model=EntityDetailResponse,
    summary="Get entity detail and connected records",
)
def read_entity_detail(
    entity_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> EntityDetailResponse:
    """Return focal entity details, connected entities, decisions, and documents."""
    try:
        return get_entity_detail(
            db,
            entity_id=entity_id,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)


@router.get(
    "/graph/{entity_id}/neighborhood",
    response_model=GraphResponse,
    summary="Get 1-hop local neighborhood around an entity",
)
def read_entity_neighborhood(
    entity_id: str,
    organization_id: str | None = Query(default=None, alias="organizationId"),
    organization_id_snake: str | None = Query(default=None, alias="organization_id"),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> GraphResponse:
    """Return focal entity, 1-hop connected entities, and connecting edges."""
    try:
        return get_entity_neighborhood(
            db,
            entity_id=entity_id,
            auth=auth,
            organization_id=organization_id or organization_id_snake,
        )
    except Exception as exc:
        raise_http_for_service_error(exc)
