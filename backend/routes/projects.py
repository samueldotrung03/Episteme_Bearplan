from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from backend.domain.projects import Project, create_project, edit_project, list_projects, set_default_project
from backend.domain.tasks import FinishPreview, FinishResult, ReopenResult, finish_preview
from backend.storage.db import Database

router = APIRouter(prefix="/api")


class ProjectCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    starting_view: str | None = None


class ProjectEditRequest(BaseModel):
    """Omit a field to leave it alone. Null is refused: neither field can be cleared."""

    model_config = ConfigDict(extra="forbid")

    name: str = ""
    starting_view: str = ""


class FinishRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preview_token: str


class EmptyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProjectList(BaseModel):
    projects: list[Project]


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/projects")
def get_projects(request: Request) -> ProjectList:
    return ProjectList(projects=list_projects(_db(request)))


@router.post("/projects", status_code=201)
def post_project(body: ProjectCreateRequest, request: Request) -> Project:
    return create_project(_db(request), body.name, body.starting_view)


@router.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectEditRequest, request: Request) -> Project:
    return edit_project(_db(request), project_id, **body.model_dump(exclude_unset=True))


@router.post("/projects/{project_id}/make-default")
def post_make_default(project_id: str, request: Request, body: EmptyRequest | None = None) -> ProjectList:
    return ProjectList(projects=set_default_project(_db(request), project_id))


@router.get("/projects/{project_id}/finish-preview")
def get_finish_preview(project_id: str, request: Request) -> FinishPreview:
    return finish_preview(_db(request), project_id)


@router.post("/projects/{project_id}/finish")
def post_finish(project_id: str, body: FinishRequest, request: Request) -> FinishResult:
    return request.app.state.timer.finish_project(project_id, body.preview_token)


@router.post("/projects/{project_id}/reopen")
def post_reopen(project_id: str, request: Request, body: EmptyRequest | None = None) -> ReopenResult:
    return request.app.state.timer.reopen_project(project_id)
