"""Same-origin, local API for Inbox decisions, opportunities and resume context."""

from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr

from backend.domain.calendar import application_today
from backend.domain.inbox import (
    ENTRY_LIMIT, ID_LIMIT, MATERIALS_LIMIT, MAX_ENTRIES, MAX_PARTS, MIN_PARTS, NEXT_STEP_LIMIT,
    PROFILE_TEXT_LIMITS, TEXT_LIMIT, Action, DecisionResult, InboxItem, InboxList, OpportunityKind,
    ResumeContext, create_item, decide_item, get_resume, list_items, save_opportunity, save_resume,
)
from backend.storage.db import Database

router = APIRouter(prefix="/api/inbox")
ItemText = Annotated[StrictStr, Field(min_length=1, max_length=TEXT_LIMIT)]
Identifier = Annotated[StrictStr, Field(min_length=1, max_length=ID_LIMIT)]
Revision = Annotated[StrictInt, Field(ge=1)]
Entries = Annotated[
    list[Annotated[StrictStr, Field(min_length=1, max_length=ENTRY_LIMIT)]], Field(max_length=MAX_ENTRIES),
]


class CreateItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: StrictStr
    text: ItemText
    evidence_id: Identifier | None = None
    evidence_revision: Revision | None = None


class DecideItem(BaseModel):
    """Supply only the fields that the chosen action uses."""

    model_config = ConfigDict(extra="forbid")

    operation_id: StrictStr
    expected_revision: Revision
    action: Action
    text: ItemText | None = None
    parts: Annotated[list[ItemText], Field(min_length=MIN_PARTS, max_length=MAX_PARTS)] | None = None
    until: StrictStr | None = None
    evidence_revision: Revision | None = None
    title: StrictStr | None = None
    deadline: StrictStr | None = None
    estimate_minutes: StrictInt | None = None
    project_id: StrictStr | None = None
    planned_date: StrictStr | None = None
    task_id: Identifier | None = None
    task_revision: Revision | None = None


class SaveOpportunity(BaseModel):
    """A complete replacement: an omitted optional field is saved as empty."""

    model_config = ConfigDict(extra="forbid")

    operation_id: StrictStr
    expected_revision: Revision
    kind: OpportunityKind
    name: Annotated[StrictStr, Field(min_length=1, max_length=PROFILE_TEXT_LIMITS["name"])]
    stage: Annotated[StrictStr, Field(min_length=1, max_length=PROFILE_TEXT_LIMITS["stage"])]
    organization: Annotated[StrictStr, Field(max_length=PROFILE_TEXT_LIMITS["organization"])] = ""
    reference: Annotated[StrictStr, Field(max_length=PROFILE_TEXT_LIMITS["reference"])] = ""
    contact: Annotated[StrictStr, Field(max_length=PROFILE_TEXT_LIMITS["contact"])] = ""
    notes: Annotated[StrictStr, Field(max_length=PROFILE_TEXT_LIMITS["notes"])] = ""
    next_step: Annotated[StrictStr, Field(max_length=PROFILE_TEXT_LIMITS["next_step"])] = ""
    deadline: StrictStr | None = None
    interview_at: StrictStr | None = None
    requirements: Entries = []
    papers: Entries = []
    skills: Entries = []
    questions: Entries = []


class SaveResume(BaseModel):
    model_config = ConfigDict(extra="forbid")

    operation_id: StrictStr
    task_revision: Revision
    expected_revision: Annotated[StrictInt, Field(ge=0)]
    next_step: Annotated[StrictStr, Field(max_length=NEXT_STEP_LIMIT)]
    materials: Annotated[StrictStr, Field(max_length=MATERIALS_LIMIT)]


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/items")
def get_items(request: Request) -> InboxList:
    return list_items(_db(request), today=application_today()[0])


@router.post("/items")
def post_item(body: CreateItem, request: Request) -> InboxItem:
    return create_item(_db(request), **body.model_dump(), today=application_today()[0])


@router.post("/items/{item_id}/decide")
def post_decision(item_id: str, body: DecideItem, request: Request) -> DecisionResult:
    return decide_item(_db(request), item_id, **body.model_dump(), today=application_today()[0])


@router.post("/items/{item_id}/opportunity")
def post_opportunity(item_id: str, body: SaveOpportunity, request: Request) -> InboxItem:
    profile = body.model_dump(exclude={"operation_id", "expected_revision"})
    return save_opportunity(_db(request), item_id, body.operation_id, body.expected_revision, profile,
                            today=application_today()[0])


@router.get("/resume/{task_id}")
def read_resume(task_id: str, request: Request) -> ResumeContext:
    return get_resume(_db(request), task_id)


@router.post("/resume/{task_id}")
def post_resume(task_id: str, body: SaveResume, request: Request) -> ResumeContext:
    return save_resume(_db(request), task_id, **body.model_dump())
