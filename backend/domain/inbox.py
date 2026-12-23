"""Inbox items, opportunity profiles and resume context, saved with replayable receipts.

Every write is one transaction: the replay check comes first, then the current
state is validated, then the change and its receipt are stored together. Only the
create action writes a task. Source text is untrusted data and is never executed.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any, Literal, TypeVar, get_args
from urllib.parse import quote
from uuid import UUID, uuid4

from pydantic import BaseModel

from backend.domain.errors import InvalidInput
from backend.domain.planning import (
    Placement, WeekConflict, _create_placement_tx, _date, _has_table, _planned_date, _require_leaf,
)
from backend.domain.tasks import (
    Task, _clean_deadline, _clean_estimate, _clean_title, _create_task_tx, _require_task,
    require_deadline_not_past,
)
from backend.domain.text import clean_text
from backend.storage.db import Database, utc_now

TEXT_LIMIT = 2000
ID_LIMIT = 200
MIN_PARTS, MAX_PARTS = 2, 20
NEXT_STEP_LIMIT = 500
MATERIALS_LIMIT = 2000
PROFILE_TEXT_LIMITS = {
    "name": 200, "stage": 40, "organization": 200, "reference": 1000, "contact": 500,
    "notes": 2000, "next_step": NEXT_STEP_LIMIT,
}
PROFILE_LISTS = ("requirements", "papers", "skills", "questions")
ENTRY_LIMIT, MAX_ENTRIES = 300, 30

Action = Literal["edit", "split", "park", "dismiss", "defer", "reopen", "create", "link", "refresh", "save"]
OpportunityKind = Literal["internship", "research", "other"]
Status = Literal["open", "deferred", "parked", "dismissed", "linked", "split", "opportunity"]
SourceStatus = Literal["current", "changed", "stale", "unavailable"]

# Required and optional fields for each action; anything else supplied is refused.
_ACTION_FIELDS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "edit": (("text",), ()), "split": (("parts",), ()), "defer": (("until",), ()),
    "create": (("title",), ("deadline", "estimate_minutes", "project_id", "planned_date")),
    "link": (("task_id", "task_revision"), ()), "refresh": (("evidence_revision",), ()),
    "park": ((), ()), "dismiss": ((), ()), "reopen": ((), ()), "save": ((), ()),
}
_SET_ASIDE = ("deferred", "parked", "dismissed")
_T = TypeVar("_T", bound=BaseModel)


class Opportunity(BaseModel):
    kind: OpportunityKind
    name: str
    stage: str
    organization: str = ""
    reference: str = ""
    contact: str = ""
    notes: str = ""
    next_step: str = ""
    deadline: date | None = None  # None means the deadline is still unresolved.
    interview_at: datetime | None = None
    requirements: list[str] = []
    papers: list[str] = []
    skills: list[str] = []
    questions: list[str] = []


class MailSource(BaseModel):
    """The email a suggestion came from. `due` is the day its text gave, if any."""

    mailbox: Literal["personal", "berkeley"]
    subject: str
    sender: str
    received: date
    quote: str
    due: date | None
    link: str | None


class InboxItem(BaseModel):
    id: str
    parent_id: str | None
    original: str
    text: str
    status: Status
    until: date | None
    task_id: str | None
    evidence_id: str | None
    evidence_revision: int | None
    source_status: SourceStatus | None
    source_revision: int | None
    opportunity: Opportunity | None
    next_action: str | None
    revision: int
    created_at: datetime
    updated_at: datetime
    mail: MailSource | None = None  # Never part of a saved receipt.


class InboxList(BaseModel):
    items: list[InboxItem]


class DecisionResult(BaseModel):
    item: InboxItem
    parts: list[InboxItem] = []
    task: Task | None = None
    placement: Placement | None = None


class ResumeContext(BaseModel):
    task_id: str
    revision: int
    next_step: str
    materials: str


class InboxItemNotFound(InvalidInput):
    def __init__(self, item_id: object) -> None:
        super().__init__("item_id", f"No inbox item with id {item_id}.")


# --------------------------------------------------------------------------- validation


def _clean(value: object, field: str, limit: int, *, required: bool = True) -> str:
    return clean_text(value, field, max_length=limit, required=required,
                      empty_message="Enter some text.", long_message=f"Keep this to {limit} characters or fewer.")


def _clean_revision(value: object, field: str, minimum: int = 1) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise InvalidInput(field, "Use the revision from the app.")
    return value


def _clean_list(value: object, field: str, limit: int, most: int) -> list[str]:
    if not isinstance(value, list) or len(value) > most:
        raise InvalidInput(field, f"Give a list of {most} entries or fewer.")
    return [_clean(entry, field, limit) for entry in value]


def _clean_instant(value: object, field: str) -> str | None:
    if value is None:
        return None
    try:
        instant = value if isinstance(value, datetime) else datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise InvalidInput(field, "Use a date and time with its UTC offset.") from None
    if instant.utcoffset() is None:
        raise InvalidInput(field, "Include the UTC offset with this time.")
    if instant.utcoffset() % timedelta(minutes=1):
        raise InvalidInput(field, "Use a UTC offset in whole minutes.")
    return instant.isoformat()


def _clean_profile(profile: dict[str, Any]) -> dict[str, Any]:
    unknown = set(profile) - set(Opportunity.model_fields)
    if unknown:
        raise InvalidInput(sorted(unknown)[0], "This is not an opportunity field.")
    if profile.get("kind") not in get_args(OpportunityKind):
        raise InvalidInput("kind", "Choose internship, research or other.")
    cleaned: dict[str, Any] = {"kind": profile["kind"]}
    for field, limit in PROFILE_TEXT_LIMITS.items():
        cleaned[field] = _clean(profile.get(field, ""), field, limit, required=field in ("name", "stage"))
    cleaned["deadline"] = _clean_deadline(profile.get("deadline"))
    cleaned["interview_at"] = _clean_instant(profile.get("interview_at"), "interview_at")
    for field in PROFILE_LISTS:
        cleaned[field] = _clean_list(profile.get(field, []), field, ENTRY_LIMIT, MAX_ENTRIES)
    return cleaned


def _clean_decision(action: object, fields: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(action, str) or action not in _ACTION_FIELDS:
        raise InvalidInput("action", "Choose an available inbox action.")
    required, optional = _ACTION_FIELDS[action]
    values = {name: value for name, value in fields.items() if value is not None}
    for name in sorted(values):
        if name not in required + optional:
            raise InvalidInput(name, f"This field is not used by {action}.")
    for name in required:
        if name not in values:
            raise InvalidInput(name, f"This field is needed to {action} an item.")
    if action == "edit":
        return {"text": _clean(values["text"], "text", TEXT_LIMIT)}
    if action == "split":
        parts = _clean_list(values["parts"], "parts", TEXT_LIMIT, MAX_PARTS)
        if len(parts) < MIN_PARTS:
            raise InvalidInput("parts", f"Split an item into at least {MIN_PARTS} parts.")
        return {"parts": parts}
    if action == "defer":
        return {"until": _date(values["until"], "until").isoformat()}
    if action == "create":
        project, planned = values.get("project_id"), values.get("planned_date")
        return {
            "title": _clean_title(values["title"]), "deadline": _clean_deadline(values.get("deadline")),
            "estimate_minutes": _clean_estimate(values.get("estimate_minutes")),
            "project_id": _clean(project, "project_id", ID_LIMIT) if project is not None else None,
            "planned_date": _planned_date(planned) if planned is not None else None,
        }
    if action == "link":
        return {"task_id": _clean(values["task_id"], "task_id", ID_LIMIT),
                "task_revision": _clean_revision(values["task_revision"], "task_revision")}
    if action == "refresh":
        return {"evidence_revision": _clean_revision(values["evidence_revision"], "evidence_revision")}
    return {}


# --------------------------------------------------------------------------- receipts


def _run(
    db: Database, operation_id: object, kind: str, target: str | None, values: dict[str, Any],
    result_type: type[_T], change: Callable[[sqlite3.Connection], _T],
) -> _T:
    """Apply one change with its receipt, or return the receipt already saved for it."""
    try:
        if not isinstance(operation_id, str) or str(UUID(operation_id)) != operation_id:
            raise ValueError
    except ValueError:
        raise InvalidInput("operation_id", "Use a valid unique operation ID and keep it when retrying.") from None
    data = json.dumps([kind, target, values], sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    fingerprint = hashlib.sha256(data.encode("utf-8")).hexdigest()
    with db.write() as conn:
        prior = conn.execute(
            "SELECT fingerprint, receipt FROM inbox_operations WHERE operation_id = ?", (operation_id,),
        ).fetchone()
        if prior:
            if prior["fingerprint"] != fingerprint:
                raise WeekConflict("operation_id", "This save was already used for a different change. Nothing was changed.")
            return result_type.model_validate_json(prior["receipt"])
        result = change(conn)
        conn.execute(
            "INSERT INTO inbox_operations (operation_id, fingerprint, receipt, created_at) VALUES (?, ?, ?, ?)",
            (operation_id, fingerprint, result.model_dump_json(), utc_now()),
        )
        return result


# --------------------------------------------------------------------------- reading


def _evidence(conn: sqlite3.Connection, evidence_id: str) -> dict[str, Any] | None:
    """Current source evidence, or None when it is missing, revoked or cancelled."""
    if not _has_table(conn, "intake_evidence"):
        return None
    from backend.domain import intake

    return intake.evidence(conn, evidence_id)


def _require_evidence(conn: sqlite3.Connection, evidence_id: str, revision: int) -> None:
    source = _evidence(conn, evidence_id)
    if source is None:
        raise WeekConflict("evidence_id", "This source is no longer available. Refresh the Inbox; nothing was changed.")
    if source["revision"] != revision:
        raise WeekConflict("evidence_revision", "This source changed. Review it again; nothing was changed.")


def _require_unchanged_source(conn: sqlite3.Connection, row: sqlite3.Row) -> None:
    """An expired source does not block the item, but a changed one needs another review."""
    source = _evidence(conn, row["evidence_id"]) if row["evidence_id"] else None
    if source is not None and source["revision"] != row["evidence_revision"]:
        raise WeekConflict("evidence_revision", "This source changed. Refresh it before splitting this item or choosing a task; nothing was changed.")


def _require_item(conn: sqlite3.Connection, item_id: str, expected_revision: int) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM inbox_items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        raise InboxItemNotFound(item_id)
    if row["revision"] != expected_revision:
        raise WeekConflict("expected_revision", "This item changed. Refresh it and try again; nothing was changed.")
    return row


def _active_status(row: sqlite3.Row) -> str:
    return "opportunity" if row["profile"] else "open"


def _status(row: sqlite3.Row, today: date) -> str:
    """A deferred item is active again from its chosen date; the row itself is not rewritten."""
    if row["status"] == "deferred" and date.fromisoformat(row["until_date"]) <= today:
        return _active_status(row)
    return row["status"]


def _item(conn: sqlite3.Connection, row: sqlite3.Row, today: date) -> InboxItem:
    source = _evidence(conn, row["evidence_id"]) if row["evidence_id"] else None
    source_status = None
    if row["evidence_id"]:
        if source is None:
            source_status = "unavailable"
        elif source["revision"] != row["evidence_revision"]:
            source_status = "changed"
        else:
            source_status = "stale" if source["stale"] else "current"
    profile = json.loads(row["profile"]) if row["profile"] else None
    next_action = profile["next_step"] if profile else ""
    if not next_action and row["task_id"]:
        resume = conn.execute("SELECT next_step FROM task_resume WHERE task_id = ?", (row["task_id"],)).fetchone()
        next_action = resume["next_step"] if resume else ""
    return InboxItem(
        id=row["id"], parent_id=row["parent_id"], original=row["original"], text=row["text"],
        status=_status(row, today), until=row["until_date"], task_id=row["task_id"],
        evidence_id=row["evidence_id"], evidence_revision=row["evidence_revision"],
        source_status=source_status, source_revision=source["revision"] if source else None,
        opportunity=profile, next_action=next_action or None, revision=row["revision"],
        created_at=row["created_at"], updated_at=row["updated_at"],
    )


def _mail_sources(conn: sqlite3.Connection, item_id: str | None = None) -> dict[str, MailSource]:
    if not _has_table(conn, "mail_suggestions"):
        return {}
    rows = conn.execute(
        "SELECT s.*, m.address FROM mail_suggestions s LEFT JOIN mail_mailboxes m ON m.mailbox = s.mailbox"
        " WHERE ? IS NULL OR s.item_id = ?", (item_id, item_id))
    return {row["item_id"]: MailSource(
        mailbox=row["mailbox"], subject=row["subject"], sender=row["sender"], received=row["received_day"],
        quote=row["quote"], due=row["due_date"],
        # The address tells Gmail which signed-in account to open; it goes only to Google.
        link=f"https://mail.google.com/mail/?authuser={quote(row['address'])}#all/{quote(row['message_id'])}" if row["address"] else None,
    ) for row in rows}


def list_items(db: Database, *, today: date) -> InboxList:
    """Every item, newest first, including archived decisions; split parts keep their order."""
    with db.read() as conn:
        conn.execute("BEGIN")
        rows = conn.execute("SELECT * FROM inbox_items ORDER BY created_at DESC, rowid").fetchall()
        mail = _mail_sources(conn)
        return InboxList(items=[_item(conn, row, today).model_copy(update={"mail": mail.get(row["id"])}) for row in rows])


# --------------------------------------------------------------------------- writing


def _insert(
    conn: sqlite3.Connection, text: str, today: date, *, now: str, parent_id: str | None = None,
    evidence_id: str | None = None, evidence_revision: int | None = None,
) -> InboxItem:
    item_id = str(uuid4())
    conn.execute(
        "INSERT INTO inbox_items (id, parent_id, original, text, status, evidence_id, evidence_revision,"
        " revision, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', ?, ?, 1, ?, ?)",
        (item_id, parent_id, text, text, evidence_id, evidence_revision, now, now),
    )
    return _item(conn, _require_item(conn, item_id, 1), today)


def _update(conn: sqlite3.Connection, row: sqlite3.Row, today: date, **changes: object) -> InboxItem:
    """Save a decision. The status is active and undated unless the changes say otherwise."""
    revision = row["revision"] + 1
    values = {"status": _active_status(row), "until_date": None, **changes,
              "revision": revision, "updated_at": utc_now()}
    assignments = ", ".join(f"{column} = ?" for column in values)
    conn.execute(f"UPDATE inbox_items SET {assignments} WHERE id = ?", (*values.values(), row["id"]))
    return _item(conn, _require_item(conn, row["id"], revision), today)


def create_item(
    db: Database, operation_id: str, text: str, *, evidence_id: str | None = None,
    evidence_revision: int | None = None, today: date,
) -> InboxItem:
    """Save reviewed text as an open item; each source can have only one."""
    if (evidence_id is None) != (evidence_revision is None):
        missing = "evidence_id" if evidence_id is None else "evidence_revision"
        raise InvalidInput(missing, "Supply the source and its reviewed revision together.")
    values: dict[str, Any] = {"text": _clean(text, "text", TEXT_LIMIT), "evidence_id": None, "evidence_revision": None}
    if evidence_id is not None:
        values["evidence_id"] = _clean(evidence_id, "evidence_id", ID_LIMIT)
        values["evidence_revision"] = _clean_revision(evidence_revision, "evidence_revision")

    def change(conn: sqlite3.Connection) -> InboxItem:
        if values["evidence_id"] is not None:
            if conn.execute("SELECT 1 FROM inbox_items WHERE evidence_id = ?", (values["evidence_id"],)).fetchone():
                raise WeekConflict("evidence_id", "This source is already in the Inbox. Nothing was changed.")
            _require_evidence(conn, values["evidence_id"], values["evidence_revision"])
        return _insert(conn, values["text"], today, now=utc_now(),
                       evidence_id=values["evidence_id"], evidence_revision=values["evidence_revision"])

    return _run(db, operation_id, "item", None, values, InboxItem, change)


def _require_available(row: sqlite3.Row, action: str, today: date) -> None:
    status = _status(row, today)
    # Removing the linked task leaves a link to nothing; the item can then be reopened.
    unlinked = status == "linked" and row["task_id"] is None
    if status in ("linked", "split") and not unlinked:
        raise InvalidInput("action", "This item already has a final decision.")
    if action == "save" and not row["profile"]:
        raise InvalidInput("action", "Add an opportunity profile before saving this item as an opportunity.")
    if action == "reopen" and row["status"] not in _SET_ASIDE and not unlinked:
        raise InvalidInput("action", "This item is already open.")
    if unlinked and action != "reopen":
        raise InvalidInput("action", "The linked task was removed. Reopen this item first.")
    if status in _SET_ASIDE and action not in ("park", "dismiss", "defer", "reopen", "save"):
        raise InvalidInput("action", "Reopen this item first.")
    if action == "split" and row["profile"]:
        raise InvalidInput("action", "An opportunity cannot be split.")
    if action in ("split", "create", "link") and row["task_id"]:
        raise InvalidInput("action", "This item already has a linked task.")


def decide_item(
    db: Database, item_id: str, operation_id: str, expected_revision: int, action: str,
    *, today: date, **fields: Any,
) -> DecisionResult:
    """Apply one explicit decision to an item. Only create writes a task."""
    values = _clean_decision(action, fields)
    expected = _clean_revision(expected_revision, "expected_revision")

    result = _run(db, operation_id, f"decide:{action}", item_id, {**values, "expected_revision": expected},
                  DecisionResult, lambda conn: _decide(conn, item_id, expected, action, values, today))
    with db.read() as conn:
        result.item.mail = _mail_sources(conn, item_id).get(item_id)
    return result


class _Preview(Exception):
    def __init__(self, result: DecisionResult) -> None:
        self.result = result


def preview_decision(db: Database, item_id: str, expected_revision: int, action: str, *, today: date, **fields: Any) -> DecisionResult:
    """Check a decision exactly as saving it would, then roll everything back."""
    values = _clean_decision(action, fields)
    try:
        with db.write() as conn:
            raise _Preview(_decide(conn, item_id, _clean_revision(expected_revision, "expected_revision"), action, values, today))
    except _Preview as preview:
        return preview.result


def _decide(
    conn: sqlite3.Connection, item_id: str, expected: int, action: str, values: dict[str, Any], today: date,
) -> DecisionResult:
    row = _require_item(conn, item_id, expected)
    _require_available(row, action, today)
    if action == "edit":
        return DecisionResult(item=_update(conn, row, today, text=values["text"]))
    if action == "split":
        _require_unchanged_source(conn, row)
        now = utc_now()
        parts = [_insert(conn, part, today, now=now, parent_id=item_id) for part in values["parts"]]
        return DecisionResult(item=_update(conn, row, today, status="split"), parts=parts)
    if action in ("park", "dismiss"):
        status = "parked" if action == "park" else "dismissed"
        return DecisionResult(item=_update(conn, row, today, status=status))
    if action == "defer":
        if date.fromisoformat(values["until"]) <= today:
            raise InvalidInput("until", "Choose a date after today.")
        return DecisionResult(item=_update(conn, row, today, status="deferred", until_date=values["until"]))
    if action == "refresh":
        if row["evidence_id"] is None:
            raise InvalidInput("action", "This item has no source to refresh.")
        _require_evidence(conn, row["evidence_id"], values["evidence_revision"])
        return DecisionResult(item=_update(conn, row, today, evidence_revision=values["evidence_revision"]))
    if action in ("create", "link"):
        return _attach_task(conn, row, action, values, today)
    if action == "save":
        profile = json.loads(row["profile"])
        if profile["stage"] == "declined":
            profile["stage"] = "saved"
        return DecisionResult(item=_update(conn, row, today, profile=json.dumps(profile, ensure_ascii=False)))
    return DecisionResult(item=_update(conn, row, today))  # reopen


def _attach_task(
    conn: sqlite3.Connection, row: sqlite3.Row, action: str, values: dict[str, Any], today: date,
) -> DecisionResult:
    _require_unchanged_source(conn, row)
    task = placement = None
    if action == "create":
        require_deadline_not_past(values["deadline"], today)
        task = _create_task_tx(conn, values["title"], project_id=values["project_id"],
                               deadline=values["deadline"], estimate_minutes=values["estimate_minutes"])
        if values["planned_date"] is not None:
            placement = _create_placement_tx(conn, task.id, values["planned_date"])
        task_id = task.id
    else:
        task_id = values["task_id"]
        _require_task_revision(conn, task_id, values["task_revision"])
    # An opportunity keeps its own stage after a prep task is attached.
    status = "opportunity" if row["profile"] else "linked"
    return DecisionResult(item=_update(conn, row, today, status=status, task_id=task_id), task=task, placement=placement)


def _require_task_revision(conn: sqlite3.Connection, task_id: str, revision: int) -> None:
    if _require_task(conn, task_id)["revision"] != revision:
        raise WeekConflict("task_revision", "This task changed. Refresh it and try again; nothing was changed.")


def save_opportunity(
    db: Database, item_id: str, operation_id: str, expected_revision: int, profile: dict[str, Any], *, today: date,
) -> InboxItem:
    """Replace the whole opportunity profile. This contacts no one and creates no task."""
    values = _clean_profile(profile)
    expected = _clean_revision(expected_revision, "expected_revision")

    def change(conn: sqlite3.Connection) -> InboxItem:
        row = _require_item(conn, item_id, expected)
        _require_available(row, "opportunity", today)
        if not row["profile"] and values["stage"] != "saved":
            raise InvalidInput("stage", "A new opportunity starts at saved. Change its stage afterwards.")
        return _update(conn, row, today, status="opportunity", profile=json.dumps(values, ensure_ascii=False))

    return _run(db, operation_id, "opportunity", item_id, {"profile": values, "expected_revision": expected},
                InboxItem, change)


# --------------------------------------------------------------------------- resume context


def _resume(conn: sqlite3.Connection, task_id: str) -> ResumeContext:
    row = conn.execute("SELECT * FROM task_resume WHERE task_id = ?", (task_id,)).fetchone()
    return ResumeContext(**dict(row)) if row else ResumeContext(task_id=task_id, revision=0, next_step="", materials="")


def get_resume(db: Database, task_id: str) -> ResumeContext:
    with db.read() as conn:
        conn.execute("BEGIN")
        _require_leaf(conn, task_id)
        return _resume(conn, task_id)


def save_resume(
    db: Database, task_id: str, operation_id: str, task_revision: int, expected_revision: int,
    next_step: str, materials: str,
) -> ResumeContext:
    """Replace a leaf task's resume context without touching the task or its timers.

    Clearing both fields keeps an empty row, so an older revision can never match again.
    """
    values = {
        "task_revision": _clean_revision(task_revision, "task_revision"),
        "expected_revision": _clean_revision(expected_revision, "expected_revision", 0),
        "next_step": _clean(next_step, "next_step", NEXT_STEP_LIMIT, required=False),
        "materials": _clean(materials, "materials", MATERIALS_LIMIT, required=False),
    }

    def change(conn: sqlite3.Connection) -> ResumeContext:
        _require_leaf(conn, task_id)
        _require_task_revision(conn, task_id, values["task_revision"])
        current = _resume(conn, task_id)
        if current.revision != values["expected_revision"]:
            raise WeekConflict("expected_revision", "This resume note changed. Refresh it and try again; nothing was changed.")
        saved = ResumeContext(task_id=task_id, revision=current.revision + 1,
                              next_step=values["next_step"], materials=values["materials"])
        conn.execute(
            "INSERT INTO task_resume (task_id, next_step, materials, revision) VALUES (?, ?, ?, ?)"
            " ON CONFLICT (task_id) DO UPDATE SET next_step = excluded.next_step,"
            " materials = excluded.materials, revision = excluded.revision",
            (task_id, saved.next_step, saved.materials, saved.revision),
        )
        return saved

    return _run(db, operation_id, "resume", task_id, values, ResumeContext, change)
