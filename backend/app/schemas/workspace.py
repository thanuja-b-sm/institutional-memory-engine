"""Workspace administration contracts."""

from typing import Annotated, Literal

from pydantic import StringConstraints

from app.schemas.base import CamelModel

ManagedRole = Literal["member", "viewer"]


class WorkspaceName(CamelModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]


class MemberRole(CamelModel):
    role: ManagedRole


class MemberAssignment(MemberRole):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=320)]


class WorkspaceMember(CamelModel):
    id: str
    name: str
    email: str
    role: Literal["owner", "admin", "member", "viewer"]


class WorkspaceMembers(CamelModel):
    members: list[WorkspaceMember]
