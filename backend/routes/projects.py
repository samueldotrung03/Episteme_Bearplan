from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from backend.domain.projects import Project, create_project, list_projects, rename_project, set_default_project
from backend.domain.tasks import FinishPreview, FinishResult, ReopenResult, finish_preview
from backend.storage.db import Database

router = APIRouter(prefix="/api")


class ProjectNameRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str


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
def post_project(body: ProjectNameRequest, request: Request) -> Project:
    return create_project(_db(request), body.name)


@router.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectNameRequest, request: Request) -> Project:
    return rename_project(_db(request), project_id, body.name)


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
