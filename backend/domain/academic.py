"""Manually supplied course evidence, reviewed facts and independent practice.

Sources yield proposals; only an explicit review makes one a course fact. Nothing here
creates tasks, placements or deadlines, or touches study cards, coins, streaks or timers.
"""
from __future__ import annotations

from collections.abc import Callable
from datetime import date
from fractions import Fraction
import hashlib
import json
import sqlite3
from typing import Annotated, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError

from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput, PayloadTooLarge
from backend.storage.db import Database, utc_now

PAGE_TEXT_LIMIT = 30_000
SOURCE_PAGE_LIMIT = 100
SOURCE_TEXT_LIMIT = 1_000_000

Key = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Grade = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
Percent = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
Kind = Literal["class", "assessment", "grading", "reading", "office_hours", "cutoff"]
Decision = Literal["accepted", "dismissed"]


class AcademicConflict(InvalidInput):
    """The operation ID is reused, or the saved record needs to be reloaded."""


class AcademicNotFound(InvalidInput):
    """No course, source page, proposal or question has that id."""


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Page(Model):
    page: int = Field(ge=1, le=100_000)
    text: str = Field(max_length=PAGE_TEXT_LIMIT)
    readable: bool = True


class Reference(Model):
    source_id: str = Field(max_length=64)
    page: int = Field(ge=1, le=100_000)


class Fact(Model):
    fact_key: Key
    kind: Kind
    value: dict
    source_refs: list[Reference] = Field(min_length=1, max_length=20)


class Assessment(Model):
    title: Title
    deadline: str | None = None  # None: the source gives no date
    weight: Percent | None = None  # its own share of the course grade
    group: Key | None = None  # or a member of a weighted group in the grading policy
    prep_minutes: int | None = Field(default=None, ge=0, le=100_000)
    uncertainty: str = Field(default="User estimate; not a guarantee of readiness.", max_length=2000)


class Group(Model):
    """Equally counted items sharing one weight, such as ten quizzes worth 20%."""

    name: Key
    weight: Percent
    items: int | None = Field(default=None, ge=1, le=200)  # None: total not stated
    drop_lowest: int = Field(default=0, ge=0, le=200)


class Grading(Model):
    curve: Literal["none", "unknown"]
    exceptions: Literal["none", "unknown", "described"]
    exception_details: str = Field(default="", max_length=4000)
    groups: list[Group] = Field(default_factory=list, max_length=50)
    cutoffs: dict[Grade, Percent] = Field(default_factory=dict, max_length=30)


class Detail(Model):
    """A class, reading, office-hours or official cutoff entry."""

    title: Title
    details: str = Field(default="", max_length=4000)
    date: str | None = None


_VALUES: dict[str, type[Model]] = {"assessment": Assessment, "grading": Grading}


def _json(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _text(value: object, field: str, limit: int = 4000) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise InvalidInput(field, f"Provide {field} between 1 and {limit} characters.")
    return value.strip()


def _parse(model: type[Model], value: object, field: str) -> dict:
    try:
        return model.model_validate(value).model_dump()
    except ValidationError as exc:
        first = exc.errors()[0]
        where = ".".join([field, *(str(part) for part in first["loc"])])
        raise InvalidInput(where, f"{where}: {first['msg']}") from exc


def _date(value: object, field: str) -> str:
    try:
        if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
            raise ValueError
    except ValueError as exc:
        raise InvalidInput(field, "Use a date written YYYY-MM-DD.") from exc
    return value


def _check_value(kind: str, value: dict) -> None:
    if kind == "assessment":
        if value["deadline"] is not None:
            _date(value["deadline"], "deadline")
        if value["weight"] is not None and value["group"] is not None:
            raise InvalidInput("weight", "Give an assessment its own weight or a weighted group, not both.")
    elif kind == "grading":
        names = [group["name"] for group in value["groups"]]
        if len(set(names)) != len(names):
            raise InvalidInput("groups", "Group names must be unique.")
        if any(group["items"] is not None and group["drop_lowest"] >= group["items"] for group in value["groups"]):
            raise InvalidInput("groups", "A group must keep at least one item after drops.")
        if len(set(value["cutoffs"].values())) != len(value["cutoffs"]):
            raise InvalidInput("cutoffs", "Each grade needs its own cutoff.")
        if (value["exceptions"] == "described") != bool(value["exception_details"].strip()):
            raise InvalidInput("exception_details", "Describe the exceptions exactly when they are marked described.")
    elif value["date"] is not None:
        _date(value["date"], "date")


def _course(conn: sqlite3.Connection, course_id: str, revision: int | None = None) -> dict:
    row = conn.execute("SELECT * FROM academic_courses WHERE id = ?", (course_id,)).fetchone()
    if row is None:
        raise AcademicNotFound("course_id", "That course could not be found.")
    if revision is not None and row["revision"] != revision:
        raise AcademicConflict("expected_revision", "The course changed. Reload and review again.")
    return dict(row)


def _question(conn: sqlite3.Connection, question_id: str, revision: int | None = None) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM academic_questions WHERE id = ?", (question_id,)).fetchone()
    if row is None:
        raise AcademicNotFound("question_id", "That question could not be found.")
    if revision is not None and row["revision"] != revision:
        raise AcademicConflict("expected_revision", "The question changed. Reload and review again.")
    return row


def _revision(value: object) -> int:
    if type(value) is not int or value < 1:
        raise InvalidInput("expected_revision", "Provide the revision you reviewed.")
    return value


def _refs(refs: object) -> list[dict]:
    """Validated references in one canonical order, so a reimport compares equal."""
    if not isinstance(refs, list) or not 1 <= len(refs) <= 20:
        raise InvalidInput("source_refs", "Provide between 1 and 20 page references.")
    parsed = [_parse(Reference, ref, "source_refs") for ref in refs]
    return [{"source_id": source, "page": page}
            for source, page in sorted({(ref["source_id"], ref["page"]) for ref in parsed})]


def _readable_pages(conn: sqlite3.Connection, course_id: str) -> dict[tuple[str, int], bool]:
    rows = conn.execute("SELECT id, pages_json FROM academic_sources WHERE course_id = ?", (course_id,))
    return {(row["id"], page["page"]): page["readable"] for row in rows for page in json.loads(row["pages_json"])}


def _check_refs(conn: sqlite3.Connection, course_id: str, refs: list[dict], *, readable: bool) -> None:
    pages = _readable_pages(conn, course_id)
    for ref in refs:
        found = pages.get((ref["source_id"], ref["page"]))
        if found is None:
            raise InvalidInput("source_refs", "Each reference must name a supplied page in this course.")
        if readable and not found:
            raise InvalidInput("source_refs", "An unreadable page is not evidence. Import a corrected version first.")


def _operation(db: Database, key: object, request: list, mutate: Callable[[sqlite3.Connection], dict]) -> dict:
    """Run one change and its receipt in one transaction; an exact retry returns the receipt."""
    try:
        operation_id = str(UUID(key))
    except (ValueError, TypeError, AttributeError) as exc:
        raise InvalidInput("operation_id", "Use a valid identifier.") from exc
    try:
        encoded = json.dumps(request, sort_keys=True, allow_nan=False, ensure_ascii=False).encode()
    except (ValueError, TypeError) as exc:  # includes text that is not valid Unicode
        raise InvalidInput("request", "Use valid text and finite numbers.") from exc
    fingerprint = hashlib.sha256(encoded).hexdigest()
    with db.write() as conn:
        old = conn.execute("SELECT fingerprint, response_json FROM academic_operations WHERE id = ?", (operation_id,)).fetchone()
        if old:
            if old["fingerprint"] != fingerprint:
                raise AcademicConflict("operation_id", "This request ID was already used for a different academic change.")
            return json.loads(old["response_json"])
        result = mutate(conn)
        conn.execute("INSERT INTO academic_operations (id, fingerprint, response_json, created_at) VALUES (?, ?, ?, ?)",
                     (operation_id, fingerprint, _json(result), utc_now()))
        return result


def list_courses(db: Database) -> list[dict]:
    with db.read() as conn:
        return [dict(row) for row in conn.execute("SELECT * FROM academic_courses ORDER BY rowid")]


def create_course(db: Database, name: str, operation_id: str) -> dict:
    name = _text(name, "name", 300)

    def apply(conn):
        result = {"id": str(uuid4()), "name": name, "revision": 1, "created_at": utc_now()}
        conn.execute("INSERT INTO academic_courses (id, name, revision, created_at) VALUES (:id, :name, :revision, :created_at)", result)
        return result
    return _operation(db, operation_id, ["create_course", name], apply)


def _source(row: sqlite3.Row) -> dict:
    """A source without its page text; read that one page at a time."""
    pages = [{"page": page["page"], "readable": page["readable"]} for page in json.loads(row["pages_json"])]
    return {"id": row["id"], "course_id": row["course_id"], "reference": row["reference"],
            "version": row["version"], "pages": pages, "created_at": row["created_at"]}


def add_source(db: Database, course_id: str, reference: str, version: str, pages: list, operation_id: str) -> dict:
    reference, version = _text(reference, "reference"), _text(version, "version", 200)
    if not isinstance(pages, list) or not 1 <= len(pages) <= SOURCE_PAGE_LIMIT:
        raise InvalidInput("pages", f"Select between 1 and {SOURCE_PAGE_LIMIT} pages.")
    pages = sorted((_parse(Page, page, "pages") for page in pages), key=lambda page: page["page"])
    if len({page["page"] for page in pages}) != len(pages):
        raise InvalidInput("pages", "Page numbers must be unique.")
    if sum(len(page["text"]) for page in pages) > SOURCE_TEXT_LIMIT:
        raise PayloadTooLarge("pages", f"Select pages totalling at most {SOURCE_TEXT_LIMIT} characters.")
    for page in pages:
        page["readable"] = page["readable"] and bool(page["text"].strip())

    def apply(conn):
        _course(conn, course_id)
        find = "SELECT * FROM academic_sources WHERE course_id = ? AND reference = ? AND version = ?"
        old = conn.execute(find, (course_id, reference, version)).fetchone()
        if old is None:
            conn.execute("INSERT INTO academic_sources (id, course_id, reference, version, pages_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                         (str(uuid4()), course_id, reference, version, _json(pages), utc_now()))
            old = conn.execute(find, (course_id, reference, version)).fetchone()
        elif old["pages_json"] != _json(pages):
            raise AcademicConflict("version", "This source version has different pages. Import it as a new version.")
        return _source(old)
    return _operation(db, operation_id, ["source", course_id, reference, version, pages], apply)


def source_page(db: Database, course_id: str, source_id: str, page: int) -> dict:
    with db.read() as conn:
        row = conn.execute("SELECT * FROM academic_sources WHERE id = ? AND course_id = ?", (source_id, course_id)).fetchone()
    found = next((item for item in json.loads(row["pages_json"]) if item["page"] == page), None) if row else None
    if found is None:
        raise AcademicNotFound("page", "That source page could not be found.")
    return {"source_id": source_id, "reference": row["reference"], "version": row["version"], **found}


def propose_fact(db: Database, course_id: str, fact: dict, operation_id: str) -> dict:
    fact = _parse(Fact, fact, "fact")
    kind = fact["kind"]
    fact["value"] = _parse(_VALUES.get(kind, Detail), fact["value"], "value")
    fact["source_refs"] = _refs(fact["source_refs"])

    def apply(conn):
        _course(conn, course_id)
        _check_value(kind, fact["value"])
        # An unreadable page may be cited while pending; the view marks it and acceptance refuses it.
        _check_refs(conn, course_id, fact["source_refs"], readable=False)
        args = (course_id, fact["fact_key"], kind, _json(fact["value"]), _json(fact["source_refs"]))
        old = conn.execute("SELECT id, status FROM academic_proposals WHERE course_id = ? AND fact_key = ? AND kind = ?"
                           " AND value_json = ? AND refs_json = ?", args).fetchone()
        if old:
            return dict(old)
        proposal_id = str(uuid4())
        conn.execute("INSERT INTO academic_proposals (id, course_id, fact_key, kind, value_json, refs_json, status, created_at)"
                     " VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)", (proposal_id, *args, utc_now()))
        return {"id": proposal_id, "status": "pending"}
    return _operation(db, operation_id, ["propose", course_id, fact], apply)


def review_fact(db: Database, course_id: str, proposal_id: str, expected_revision: int, decision: Decision,
                operation_id: str, replaces_proposal_id: str | None = None) -> dict:
    """Accept or dismiss. Replacing a saved fact must name the proposal it replaces."""
    if decision not in ("accepted", "dismissed"):
        raise InvalidInput("decision", "Accept or dismiss the reviewed evidence.")
    expected_revision = _revision(expected_revision)

    def apply(conn):
        course = _course(conn, course_id, expected_revision)
        row = conn.execute("SELECT * FROM academic_proposals WHERE id = ? AND course_id = ?", (proposal_id, course_id)).fetchone()
        if row is None:
            raise AcademicNotFound("proposal_id", "That proposal could not be found.")
        current = conn.execute("SELECT p.id, p.kind FROM academic_facts f JOIN academic_proposals p ON p.id = f.proposal_id"
                               " WHERE f.course_id = ? AND f.fact_key = ?", (course_id, row["fact_key"])).fetchone()
        current_id = current["id"] if current else None
        # A dismissed or superseded proposal may be accepted later: a correction can itself be wrong.
        if current_id == proposal_id or (decision == "dismissed" and row["status"] != "pending"):
            raise AcademicConflict("proposal_id", "This proposal was already reviewed.")
        if decision == "accepted":
            if current and current["kind"] != row["kind"]:
                raise AcademicConflict("kind", "A correction must keep the saved fact's kind.")
            if replaces_proposal_id != current_id:
                raise AcademicConflict("replaces_proposal_id", "Confirm which saved fact this replaces. It was not changed.")
            _check_refs(conn, course_id, json.loads(row["refs_json"]), readable=True)
            conn.execute("INSERT INTO academic_facts (course_id, fact_key, proposal_id) VALUES (?, ?, ?)"
                         " ON CONFLICT (course_id, fact_key) DO UPDATE SET proposal_id = excluded.proposal_id",
                         (course_id, row["fact_key"], proposal_id))
        conn.execute("UPDATE academic_proposals SET status = ? WHERE id = ?", (decision, proposal_id))
        conn.execute("UPDATE academic_courses SET revision = revision + 1 WHERE id = ?", (course_id,))
        return {"proposal_id": proposal_id, "status": decision, "course_revision": course["revision"] + 1}
    return _operation(db, operation_id, ["review", course_id, proposal_id, expected_revision, decision, replaces_proposal_id], apply)


def _course_view(conn: sqlite3.Connection, course_id: str) -> dict:
    course = _course(conn, course_id)
    readable = _readable_pages(conn, course_id)
    sources = [_source(row) for row in conn.execute("SELECT * FROM academic_sources WHERE course_id = ? ORDER BY rowid", (course_id,))]
    current = {row["proposal_id"] for row in conn.execute("SELECT proposal_id FROM academic_facts WHERE course_id = ?", (course_id,))}
    proposals, live = [], {}
    for row in conn.execute("SELECT * FROM academic_proposals WHERE course_id = ? ORDER BY rowid", (course_id,)):
        refs = [{**ref, "readable": readable[ref["source_id"], ref["page"]]} for ref in json.loads(row["refs_json"])]
        proposal = {"id": row["id"], "fact_key": row["fact_key"], "kind": row["kind"], "value": json.loads(row["value_json"]),
                    "source_refs": refs, "status": row["status"], "current": row["id"] in current}
        proposals.append(proposal)
        if proposal["current"] or proposal["status"] == "pending":
            live.setdefault(row["fact_key"], []).append(proposal)
    for proposal in proposals:
        others = live.get(proposal["fact_key"], [])
        proposal["conflict"] = proposal in others and any(
            (other["kind"], other["value"]) != (proposal["kind"], proposal["value"]) for other in others)
    return {**course, "sources": sources, "proposals": proposals, "facts": [item for item in proposals if item["current"]]}


def course_view(db: Database, course_id: str) -> dict:
    with db.read() as conn:
        conn.execute("BEGIN")
        return _course_view(conn, course_id)


def propose_question(db: Database, course_id: str, topic: str, prompt: str, answer: str, source_refs: list, operation_id: str) -> dict:
    topic, prompt, answer = _text(topic, "topic", 300), _text(prompt, "prompt"), _text(answer, "answer", 10_000)
    refs = _refs(source_refs)

    def apply(conn):
        _course(conn, course_id)
        _check_refs(conn, course_id, refs, readable=True)
        args = (course_id, topic, prompt, answer, _json(refs))
        find = "SELECT * FROM academic_questions WHERE course_id = ? AND topic = ? AND prompt = ? AND answer = ? AND refs_json = ?"
        row = conn.execute(find, args).fetchone()
        if row is None:
            conn.execute("INSERT INTO academic_questions (id, course_id, topic, prompt, answer, refs_json, status, revision, created_at)"
                         " VALUES (?, ?, ?, ?, ?, ?, 'pending', 1, ?)", (str(uuid4()), *args, utc_now()))
            row = conn.execute(find, args).fetchone()
        return _question_view(row)
    return _operation(db, operation_id, ["question", course_id, topic, prompt, answer, refs], apply)


def _question_view(row: sqlite3.Row) -> dict:
    """A question without its answer, which only question_answer returns."""
    return {"id": row["id"], "topic": row["topic"], "prompt": row["prompt"], "status": row["status"],
            "revision": row["revision"], "source_refs": json.loads(row["refs_json"])}


def review_question(db: Database, question_id: str, expected_revision: int, decision: Decision, operation_id: str) -> dict:
    if decision not in ("accepted", "dismissed"):
        raise InvalidInput("decision", "Accept or dismiss the question.")
    expected_revision = _revision(expected_revision)

    def apply(conn):
        row = _question(conn, question_id, expected_revision)
        if row["status"] == "accepted" or row["status"] == decision:
            raise AcademicConflict("question_id", "This question was already reviewed.")
        conn.execute("UPDATE academic_questions SET status = ?, revision = revision + 1 WHERE id = ?", (decision, question_id))
        return {"id": question_id, "revision": expected_revision + 1, "status": decision}
    return _operation(db, operation_id, ["review_question", question_id, expected_revision, decision], apply)


def question_answer(db: Database, question_id: str) -> dict:
    with db.read() as conn:
        return {"question_id": question_id, "answer": _question(conn, question_id)["answer"]}


def record_attempt(db: Database, question_id: str, expected_revision: int, response: str, correct: bool,
                   reflection: str, operation_id: str) -> dict:
    response, expected_revision = _text(response, "response", 10_000), _revision(expected_revision)
    if type(correct) is not bool:
        raise InvalidInput("correct", "State whether you judged the attempt correct.")
    if not isinstance(reflection, str) or len(reflection) > 4000:
        raise InvalidInput("reflection", "Use at most 4000 characters.")

    def apply(conn):
        if _question(conn, question_id, expected_revision)["status"] != "accepted":
            raise AcademicConflict("question_id", "Accept this question before recording an attempt.")
        attempt_id, now = str(uuid4()), utc_now()
        conn.execute("INSERT INTO academic_attempts (id, question_id, response, correct, reflection, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                     (attempt_id, question_id, response, int(correct), reflection, now))
        return {"id": attempt_id, "question_id": question_id, "correct": correct, "self_assessed": True, "created_at": now}
    return _operation(db, operation_id, ["attempt", question_id, expected_revision, response, correct, reflection], apply)


def practice_history(db: Database, course_id: str) -> dict:
    with db.read() as conn:
        conn.execute("BEGIN")
        _course(conn, course_id)
        questions = [_question_view(row) for row in conn.execute("SELECT * FROM academic_questions WHERE course_id = ? ORDER BY rowid", (course_id,))]
        attempts = [{**dict(row), "correct": bool(row["correct"])} for row in conn.execute(
            "SELECT a.* FROM academic_attempts a JOIN academic_questions q ON q.id = a.question_id WHERE q.course_id = ? ORDER BY a.rowid", (course_id,))]
    latest = {attempt["question_id"]: attempt["correct"] for attempt in attempts}
    missed = dict.fromkeys(attempt["question_id"] for attempt in attempts if not attempt["correct"])
    return {"questions": questions, "attempts": attempts,
            "mistakes": [{"question_id": question_id, "latest_correct": latest[question_id]} for question_id in missed]}


def academic_needs(conn: sqlite3.Connection, day: str) -> list[dict]:
    """Dated, accepted assessments and their preparation estimates, read in the caller's transaction."""
    _date(day, "day")
    disputed: dict[tuple[str, str], set] = {}
    for row in conn.execute("SELECT course_id, fact_key, value_json FROM academic_proposals WHERE kind = 'assessment' AND status = 'pending'"):
        disputed.setdefault((row["course_id"], row["fact_key"]), set()).add(json.loads(row["value_json"])["deadline"])
    result = []
    for row in conn.execute("SELECT p.*, c.revision FROM academic_facts f JOIN academic_courses c ON c.id = f.course_id"
                            " JOIN academic_proposals p ON p.id = f.proposal_id WHERE p.kind = 'assessment' ORDER BY p.course_id, p.fact_key"):
        value = json.loads(row["value_json"])
        deadline = value["deadline"]
        if deadline is None:
            continue
        result.append({
            "course_id": row["course_id"], "course_revision": row["revision"], "assessment_key": row["fact_key"],
            "title": value["title"], "deadline": deadline, "overdue": deadline < day,
            "deadline_disputed": bool(disputed.get((row["course_id"], row["fact_key"]), set()) - {deadline}),
            "estimated_minutes": value["prep_minutes"], "uncertainty": value["uncertainty"],
            "source_refs": json.loads(row["refs_json"]), "kind": "exam_preparation", "scheduled": False,
        })
    return result


def preparation_demand(db: Database, course_id: str | None = None, *, day: str | None = None) -> list[dict]:
    day = application_today()[0].isoformat() if day is None else day
    with db.read() as conn:
        conn.execute("BEGIN")
        if course_id is not None:
            _course(conn, course_id)
        return [need for need in academic_needs(conn, day) if course_id is None or need["course_id"] == course_id]


def _exact(value: float) -> Fraction:
    """The decimal the user wrote, so 89.9 + 0.1 reaches a 90 cutoff."""
    return Fraction(str(value))


def _grade_terms(proposal: dict) -> tuple:
    value = proposal["value"]
    return proposal["kind"], value if proposal["kind"] == "grading" else (value.get("weight"), value.get("group"))


def grade_scenario(db: Database, course_id: str, scores: dict) -> dict:
    """What supplied scores would come to under accepted rules, or what is still unknown."""
    view = course_view(db, course_id)
    assessments = {fact["fact_key"]: fact for fact in view["facts"] if fact["kind"] == "assessment"}
    policies = [fact for fact in view["facts"] if fact["kind"] == "grading"]
    if not isinstance(scores, dict) or not set(scores) <= set(assessments):
        raise InvalidInput("scores", "Give scores only for this course's accepted assessments.")
    if any(type(score) not in (int, float) or not 0 <= score <= 100 for score in scores.values()):
        raise InvalidInput("scores", "Give each score as a percentage from 0 to 100.")

    unknown = []
    if not assessments:
        unknown.append("No assessment has been accepted.")
    if len(policies) != 1:
        unknown.append(f"Exactly one accepted grading policy is needed; there are {len(policies)}.")
    policy = policies[0]["value"] if len(policies) == 1 else None
    if policy and policy["curve"] != "none":
        unknown.append("The curve is unknown.")
    if policy and policy["exceptions"] != "none":
        unknown.append(f"Grading exceptions are not calculated: {policy['exception_details'] or 'unknown'}")
    facts = {fact["fact_key"]: fact for fact in view["facts"]}
    for proposal in view["proposals"]:
        if proposal["status"] != "pending":
            continue
        saved = policies[0] if policy and proposal["kind"] == "grading" else facts.get(proposal["fact_key"])
        if saved and saved["kind"] in ("assessment", "grading") and _grade_terms(saved) != _grade_terms(proposal):
            unknown.append(f"{proposal['fact_key']}: contradictory grading evidence is waiting for review.")

    groups = {group["name"]: group for group in policy["groups"]} if policy else {}
    members: dict[str, list[str]] = {name: [] for name in groups}
    singles, weights = [], Fraction(0)
    for key, fact in assessments.items():
        weight, group = fact["value"]["weight"], fact["value"]["group"]
        if group is not None:
            if group in groups:
                members[group].append(key)
            elif policy:
                unknown.append(f"{key}: group {group} is not in the grading policy.")
        elif weight is None:
            unknown.append(f"{key}: the weight is unknown.")
        else:
            singles.append(key)
            weights += _exact(weight)
        if key not in scores:
            unknown.append(f"{key}: no score was supplied.")
    for name, group in groups.items():
        weights += _exact(group["weight"])
        if group["items"] is None:
            unknown.append(f"{name}: the number of items is unknown.")
        elif group["items"] != len(members[name]):
            unknown.append(f"{name}: {len(members[name])} of {group['items']} items are accepted.")
    if weights != 100:
        unknown.append(f"Known weights add up to {float(weights):g}%, not 100%.")

    result = {
        "scenario": True, "official": False, "percentage": None, "grade": None, "dropped": [], "unknown": unknown,
        "course_revision": view["revision"],
        "source_refs": [ref for fact in [*assessments.values(), *policies] for ref in fact["source_refs"]],
        "note": "Hypothetical result from supplied scores; not an official grade.",
    }
    if unknown:
        return result
    exact = {key: _exact(score) for key, score in scores.items()}
    total = sum((exact[key] * _exact(assessments[key]["value"]["weight"]) for key in singles), Fraction(0))
    for name, group in groups.items():
        ranked = sorted(members[name], key=lambda key: (exact[key], key))
        kept = ranked[group["drop_lowest"]:]
        result["dropped"] += ranked[:group["drop_lowest"]]
        total += sum(exact[key] for key in kept) / len(kept) * _exact(group["weight"])
    total /= 100
    result["percentage"] = float(total)
    reached = [(_exact(cutoff), label) for label, cutoff in policy["cutoffs"].items() if total >= _exact(cutoff)]
    if reached:
        result["grade"] = max(reached)[1]
    else:
        unknown.append("No accepted letter-grade cutoff covers this percentage.")
    return result
