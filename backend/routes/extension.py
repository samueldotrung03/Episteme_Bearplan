"""Extension pairing for the BearPlans page, and the routes the extension calls.

Pairing stays on the same-origin page. The other routes accept a Chrome
extension origin or a missing Origin, and always require the pairing token.
The middleware enforces that.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from backend.domain.errors import InvalidInput, PayloadTooLarge
from backend.domain.extension_pairing import clear_token, issue_token, pairing_view
from backend.domain.job_draft import draft_answer, model_availability
from backend.domain.job_fields import plan_fill
from backend.domain.profile import Profile, get_profile, profile_filled
from backend.domain.saved_answers import SavedAnswer, create_answer, list_answers
from backend.storage.db import Database

router = APIRouter(prefix="/api/extension")

JOB_DESCRIPTION_MAX = 20_000
FIELDS_MAX = 200
INSTRUCTION_MAX = 2_000
HISTORY_MAX = 10
HISTORY_CONTENT_MAX = 8_000
FIELD_ID_MAX = 200
LABEL_MAX = 1_000
SHORT_MAX = 500
OPTION_MAX = 80
OPTION_LENGTH = 500
URL_MAX = 2_000
TITLE_MAX = 500
HOST_MAX = 253

FieldType = Literal["text", "textarea", "email", "tel", "url", "number", "date", "select", "radio", "checkbox", "file"]
SiteName = Literal["greenhouse", "lever", "generic"]


class PageField(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field_id: str
    label: str = ""
    type: FieldType
    required: bool = False
    options: list[str] = Field(default_factory=list)
    name: str = ""
    autocomplete: str = ""
    placeholder: str = ""
    max_length: int | None = None


class PageInfo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = ""
    title: str = ""
    host: str = ""
    site: SiteName


class FillPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page: PageInfo
    job_description: str = ""
    fields: list[PageField]


class HistoryTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str


class DraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page: PageInfo
    job_description: str = ""
    field: PageField
    instruction: str | None = None
    history: list[HistoryTurn] = Field(default_factory=list)


class AnswerCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str
    answer: str


def _db(request: Request) -> Database:
    return request.app.state.db


@router.get("/pairing")
def read_pairing() -> dict:
    return pairing_view()


@router.post("/pairing")
def post_pairing() -> dict:
    return issue_token()


@router.delete("/pairing", status_code=204)
def delete_pairing() -> Response:
    clear_token()
    return Response(status_code=204)


@router.get("/status")
async def extension_status(request: Request) -> dict:
    available, model = await model_availability(request.app.state.assistant.provider)
    profile = get_profile(_db(request))
    return {
        "ok": True, "app": "BearPlans", "ai_available": available, "model": model,
        "profile_filled": profile_filled(profile),
    }


@router.get("/profile")
def extension_profile(request: Request) -> Profile:
    return get_profile(_db(request))


@router.post("/fill-plan")
def fill_plan(body: FillPlanRequest, request: Request) -> dict:
    _check_page(body.page)
    _check_job(body.job_description)
    _check_fields(body.fields)
    profile = get_profile(_db(request)).model_dump()
    answers = [item.model_dump() for item in list_answers(_db(request))]
    fields = [field.model_dump() for field in body.fields]
    return {"fields": plan_fill(profile, answers, fields)}


@router.post("/draft")
async def draft(body: DraftRequest, request: Request) -> dict:
    _check_page(body.page)
    _check_job(body.job_description)
    _check_field(body.field)
    if body.instruction is not None and len(body.instruction) > INSTRUCTION_MAX:
        raise PayloadTooLarge("instruction", f"Keep the instruction to {INSTRUCTION_MAX} characters or fewer.")
    if len(body.history) > HISTORY_MAX:
        raise PayloadTooLarge("history", f"Send at most {HISTORY_MAX} earlier messages.")
    for turn in body.history:
        if len(turn.content) > HISTORY_CONTENT_MAX:
            raise PayloadTooLarge("history", f"Keep each message to {HISTORY_CONTENT_MAX} characters or fewer.")
    return await draft_answer(
        _db(request), request.app.state.assistant.provider,
        page=body.page.model_dump(), job_description=body.job_description, field=body.field.model_dump(),
        instruction=body.instruction, history=[turn.model_dump() for turn in body.history],
    )


@router.post("/answers", status_code=201)
def extension_answer(body: AnswerCreate, request: Request) -> SavedAnswer:
    return create_answer(_db(request), body.question, body.answer)


def _check_job(job_description: str) -> None:
    if len(job_description) > JOB_DESCRIPTION_MAX:
        raise PayloadTooLarge("job_description", f"Keep the job description to {JOB_DESCRIPTION_MAX} characters or fewer.")


def _check_fields(fields: list[PageField]) -> None:
    if len(fields) > FIELDS_MAX:
        raise InvalidInput("fields", f"Send at most {FIELDS_MAX} fields.")
    for field in fields:
        _check_field(field)


def _check_field(field: PageField) -> None:
    if not field.field_id.strip() or len(field.field_id) > FIELD_ID_MAX:
        raise InvalidInput("field_id", f"Each field needs an id of {FIELD_ID_MAX} characters or fewer.")
    if len(field.label) > LABEL_MAX:
        raise InvalidInput("label", f"Keep each label to {LABEL_MAX} characters or fewer.")
    for name, value in (("name", field.name), ("autocomplete", field.autocomplete), ("placeholder", field.placeholder)):
        if value is not None and len(value) > SHORT_MAX:
            raise InvalidInput(name, f"Keep {name} to {SHORT_MAX} characters or fewer.")
    if field.max_length is not None and field.max_length < 0:
        raise InvalidInput("max_length", "Use a maximum length of zero or more.")
    if len(field.options) > OPTION_MAX:
        raise InvalidInput("options", f"Send at most {OPTION_MAX} choices for a field.")
    if any(len(option) > OPTION_LENGTH for option in field.options):
        raise InvalidInput("options", f"Keep each choice to {OPTION_LENGTH} characters or fewer.")


def _check_page(page: PageInfo) -> None:
    if len(page.url) > URL_MAX:
        raise InvalidInput("url", f"Keep the page url to {URL_MAX} characters or fewer.")
    if len(page.title) > TITLE_MAX:
        raise InvalidInput("title", f"Keep the page title to {TITLE_MAX} characters or fewer.")
    if len(page.host) > HOST_MAX:
        raise InvalidInput("host", f"Keep the page host to {HOST_MAX} characters or fewer.")
