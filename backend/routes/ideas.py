"""Local API for a project's loose ideas. The rules live in backend/domain/ideas.py."""

from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, StrictBool, StrictInt, StrictStr

from backend.domain.calendar import application_today
from backend.domain.ideas import (
    Idea, IdeaIncomplete, IdeaNotFound, create_idea, delete_idea, finish_idea, list_ideas, update_idea,
)
from backend.domain.tasks import Task
from backend.storage.db import Database


class IdeasRoute(APIRoute):
    """An unknown idea is a 404, and an incomplete one lists what is missing; other rejected input is the usual 422."""

    def get_route_handler(self):
        handler = super().get_route_handler()

        async def handle(request: Request):
            try:
                return await handler(request)
            except IdeaNotFound as exc:
                return JSONResponse({"error": {"code": "not_found", "message": exc.message}}, status_code=404)
            except IdeaIncomplete as exc:
                return JSONResponse(
                    {"error": {"code": "invalid_input", "field": exc.field, "message": exc.message, "missing": exc.missing}},
                    status_code=422)

        return handle


router = APIRouter(prefix="/api", route_class=IdeasRoute)


class IdeaCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: StrictStr


class IdeaDetailsRequest(BaseModel):
    """Only the fields actually sent are changed; an explicit null clears one."""

    model_config = ConfigDict(extra="forbid")

    top_level: StrictBool | None = None
    parent_id: StrictStr | None = None
    deadline: StrictStr | None = None
    # Strict so that true does not quietly become an estimate of one minute.
    estimate_minutes: StrictInt | None = None

    def supplied(self) -> dict[str, Any]:
        return {name: getattr(self, name) for name in self.model_fields_set}


class IdeaUpdateRequest(IdeaDetailsRequest):
    title: StrictStr | None = None


class IdeaList(BaseModel):
    ideas: list[Idea]


class FinishedIdea(BaseModel):
    task: Task


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/projects/{project_id}/ideas")
def get_ideas(project_id: str, request: Request) -> IdeaList:
    return IdeaList(ideas=list_ideas(_db(request), project_id))


@router.post("/projects/{project_id}/ideas", status_code=201)
def post_idea(project_id: str, body: IdeaCreateRequest, request: Request) -> Idea:
    return create_idea(_db(request), project_id, body.title)


@router.patch("/ideas/{idea_id}")
def patch_idea(idea_id: str, body: IdeaUpdateRequest, request: Request) -> Idea:
    return update_idea(_db(request), idea_id, body.supplied(), today=application_today()[0])


@router.delete("/ideas/{idea_id}", status_code=204)
def remove_idea(idea_id: str, request: Request) -> None:
    delete_idea(_db(request), idea_id)


@router.post("/ideas/{idea_id}/finish")
def post_idea_finish(idea_id: str, request: Request, body: IdeaDetailsRequest | None = None) -> FinishedIdea:
    fields = body.supplied() if body is not None else {}
    return FinishedIdea(task=finish_idea(_db(request), idea_id, application_today()[0], fields))
