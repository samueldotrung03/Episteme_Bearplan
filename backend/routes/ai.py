"""ChatGPT and Claude: what the connector may call, and the user's own controls.

The middleware in backend/app.py keeps these apart: the connector token opens only the two
/connector routes, and is refused everywhere else.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, StrictInt, StrictStr

from backend.domain.ai_connector import ConnectorView, connect, connector_view, disconnect
from backend.domain.ai_proposals import AddResult, Proposal, Undoable, add, dismiss, list_undoable, list_waiting, submit, undo
from backend.domain.calendar import application_today
from backend.domain.projects import list_projects
from backend.storage.db import Database

router = APIRouter(prefix="/api/ai")


class ProjectNames(BaseModel):
    today: str
    projects: list[str]


class SubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    client: Any = None
    project: Any = None
    tasks: Any = None  # Checked by the domain, which names the task that needs fixing.


class Submitted(BaseModel):
    id: str
    status: str
    repeated: bool


class ProposalList(BaseModel):
    proposals: list[Proposal]
    undoable: list[Undoable]


class PressRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: StrictStr


class AddRequest(PressRequest):
    selected: list[StrictInt]
    project_id: StrictStr | None = None


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/connector/projects")
def get_project_names(request: Request) -> ProjectNames:
    names = [project.name for project in list_projects(_db(request)) if project.completed_at is None]
    return ProjectNames(today=application_today()[0].isoformat(), projects=names)


@router.post("/connector/proposals")
def post_proposal(body: SubmitRequest, request: Request) -> Submitted:
    proposal, repeated = submit(_db(request), body.client, body.project, body.tasks, today=application_today()[0])
    return Submitted(id=proposal.id, status=proposal.status, repeated=repeated)


@router.get("/connection")
def get_connection(request: Request) -> ConnectorView:
    return connector_view(_db(request).path.parent)


@router.post("/connection")
def post_connection(request: Request) -> ConnectorView:
    return connect(_db(request).path.parent)


@router.delete("/connection", status_code=204)
def delete_connection() -> Response:
    disconnect()
    return Response(status_code=204)


@router.get("/proposals")
def get_proposals(request: Request) -> ProposalList:
    return ProposalList(proposals=list_waiting(_db(request)), undoable=list_undoable(_db(request)))


@router.post("/proposals/{proposal_id}/add")
def post_add(proposal_id: str, body: AddRequest, request: Request) -> AddResult:
    return add(_db(request), proposal_id, body.operation_id, body.selected, project_id=body.project_id, today=application_today()[0])


@router.post("/proposals/{proposal_id}/dismiss")
def post_dismiss(proposal_id: str, body: PressRequest, request: Request) -> Proposal:
    return dismiss(_db(request), proposal_id, body.operation_id)


@router.post("/proposals/{proposal_id}/undo")
def post_undo(proposal_id: str, body: PressRequest, request: Request) -> Proposal:
    return undo(_db(request), proposal_id, body.operation_id)
