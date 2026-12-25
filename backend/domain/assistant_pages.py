"""Inbox and Study changes prepared in chat, applied through those pages' own services.

Nothing here writes until the user chooses Apply. Each service already keeps a receipt
per operation ID, so a retried Apply returns the first result and cannot save twice; the
chat's own receipt table is not used and these changes have no Undo button.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, ValidationError

from backend.domain.errors import InvalidInput
from backend.storage.db import Database, utc_now

MAX_FOCUS = 10
Decision = Literal["create", "defer", "dismiss", "park", "reopen"]
DECISIONS: dict[str, Decision] = {"inbox_task": "create", "inbox_defer": "defer", "inbox_dismiss": "dismiss",
                                  "inbox_park": "park", "inbox_reopen": "reopen"}
PAGE_KINDS = ("inbox_save", *DECISIONS, "study_create")


class Focus(BaseModel):
    """The Inbox items or the project the last reply was about, so "it" or "the second one" can name one."""
    model_config = ConfigDict(extra="forbid", strict=True)
    area: Literal["inbox", "projects"]
    ids: list[str] = Field(min_length=1, max_length=MAX_FOCUS)


@dataclass(frozen=True)
class Found:
    """What a page's recogniser made of a message."""
    answer: str
    kind: Literal["answer", "proposal", "blocked", "unsupported"] = "answer"
    proposal: dict[str, Any] | None = None
    focus: Focus | None = None
    sources: list[dict[str, Any]] = field(default_factory=list)
    quiz: bool = False


class _Arguments(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class _Save(_Arguments):
    text: str = Field(min_length=1, max_length=2000)


class _Item(_Arguments):
    item_id: str = Field(min_length=1, max_length=100)


class _Defer(_Item):
    until: str = Field(min_length=10, max_length=10)


class _Task(_Item):
    title: str = Field(min_length=1, max_length=200)
    project_id: str | None = Field(default=None, max_length=100)
    deadline: str | None = Field(default=None, max_length=10)
    planned_date: str | None = Field(default=None, max_length=10)


class _Card(_Arguments):
    front: str = Field(min_length=1, max_length=1000)
    back: str = Field(min_length=1, max_length=4000)


_MODELS: dict[str, type[_Arguments]] = {"inbox_save": _Save, "inbox_task": _Task, "inbox_defer": _Defer, "study_create": _Card}


class _Expected(BaseModel):
    model_config = ConfigDict(extra="ignore", strict=True)
    items: dict[str, StrictInt] = Field(default_factory=dict, max_length=1)


class _Proposal(BaseModel):
    model_config = ConfigDict(extra="ignore", strict=True)
    kind: Literal["inbox_save", "inbox_task", "inbox_defer", "inbox_dismiss", "inbox_park", "inbox_reopen", "study_create"]
    arguments: dict[str, Any]
    expected: _Expected


def proposal(kind: str, arguments: dict[str, Any], summary: str, *, items: dict[str, int] | None = None) -> dict[str, Any]:
    return {"kind": kind, "arguments": arguments, "summary": summary, "undoable": False, "preview": {},
            "expected": {"tasks": {}, "session_id": None, "session_revision": None, "items": items or {}}}


def ready(prepared: dict[str, Any], focus: Focus | None = None) -> Found:
    return Found(f"Ready to apply: {prepared['summary']}. Review it, then choose Apply. Nothing has changed yet.",
                 "proposal", prepared, focus)


def is_page_proposal(raw: object) -> bool:
    return isinstance(raw, dict) and isinstance(raw.get("kind"), str) and raw["kind"] in PAGE_KINDS


def apply_page_action(db: Database, raw: object, key: str) -> dict[str, Any]:
    """Apply a reviewed Inbox or Study card once, through the page's own checks and receipt."""
    from backend.domain.calendar import application_today
    from backend.domain.inbox import create_item, decide_item
    from backend.domain.study import StudyService

    try:
        parsed = _Proposal.model_validate(raw)
        arguments = _MODELS.get(parsed.kind, _Item).model_validate(parsed.arguments).model_dump(exclude_none=True)
        str(arguments).encode()
    except (ValidationError, UnicodeEncodeError):
        raise InvalidInput("proposal", "This proposal is malformed. Ask the assistant again; nothing was changed.") from None
    kind = parsed.kind
    result: dict[str, Any] = {}
    if kind == "study_create":
        card = StudyService(db).create(arguments["front"], arguments["back"], key)
        summary = card_summary(card.front, card.back)
    elif kind == "inbox_save":
        item = create_item(db, key, arguments["text"], today=application_today()[0])
        summary = save_summary(item.original)
        result["focus"] = {"area": "inbox", "ids": [item.id]}
    else:
        item_id = arguments.pop("item_id")
        if set(parsed.expected.items) != {item_id}:
            raise InvalidInput("expected", "This proposal lacks its reviewed Inbox item. Ask again; nothing was changed.")
        decided = decide_item(db, item_id, key, parsed.expected.items[item_id], DECISIONS[kind], today=application_today()[0], **arguments)
        summary = decision_summary(kind, decided.item.text, arguments, task_place(db, arguments.get("project_id")))
        result["focus"] = {"area": "inbox", "ids": [item_id]}
        if decided.task is not None:
            result["task"] = decided.task.model_dump(mode="json")
    return {"operation_id": key, "kind": kind, "summary": summary, "applied_at": utc_now(), "undoable": False, "replayed": False, **result}


def save_summary(text: str) -> str:
    return f'Save to Inbox: "{text}"'


def card_summary(front: str, back: str) -> str:
    return f'Create study card "{front}" with the answer "{back}"'


def decision_summary(kind: str, text: str, arguments: dict[str, Any], place: str = "") -> str:
    name = f'"{text if len(text) <= 120 else text[:119] + "…"}"'
    if kind == "inbox_defer":
        return f"Bring {name} back to the Inbox on {_day(arguments['until'])}"
    if kind == "inbox_dismiss":
        return f"Dismiss {name} from the Inbox"
    if kind == "inbox_park":
        return f"Park {name} in the Inbox"
    if kind == "inbox_reopen":
        return f"Put {name} back in the open Inbox"
    titled = "" if arguments["title"] == text else f' called "{arguments["title"]}"'
    planned = f", planned {_day(arguments['planned_date'])}" if arguments.get("planned_date") else ""
    due = f", due {_day(arguments['deadline'])}" if arguments.get("deadline") else ""
    return f"Make Inbox item {name} a task{titled}{place}{planned}{due}"


def task_place(db: Database, project_id: str | None) -> str:
    from backend.domain.projects import list_projects

    name = next((project.name for project in list_projects(db) if project.id == project_id), None)
    return f" in {name}" if name else ""


def _day(value: str) -> str:
    return f"{date.fromisoformat(value):%a} {value}"
