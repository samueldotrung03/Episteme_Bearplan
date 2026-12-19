"""Manual cards, a due queue, and transactional local Py-FSRS review receipts."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime
import hashlib
import json
from math import isfinite
import sqlite3
from typing import Literal, TypeVar
from uuid import UUID, uuid4

from fsrs import Card, Rating, Scheduler
from pydantic import BaseModel, ValidationError

from backend.domain.calendar import ApplicationCalendar
from backend.domain.errors import InvalidInput
from backend.storage.db import Database, StorageError

FSRS_VERSION = "6.3.4"
QUEUE_LIMIT = 100
FRONT_LIMIT = 1000
BACK_LIMIT = 4000
ReviewRating = Literal["again", "hard", "good", "easy"]
RATINGS: dict[ReviewRating, Rating] = {
    "again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good, "easy": Rating.Easy,
}
_T = TypeVar("_T", bound=BaseModel)


class StudyConflict(InvalidInput):
    """The operation ID is reused or this card needs to be reloaded."""


class StudyNotFound(ValueError):
    """No study card matches the requested ID."""


class DueCard(BaseModel):
    id: str
    front: str
    due_at: str
    revision: int


class StudyCard(DueCard):
    back: str
    archived: bool
    created_at: str
    updated_at: str


class CardList(BaseModel):
    cards: list[StudyCard]


class DueQueue(BaseModel):
    cards: list[DueCard]
    total_due: int
    as_of: str


class StudyDueSummary(BaseModel):
    """Only the counts/timing needed by the Assistant; never card content."""

    today: str
    timezone: str
    as_of: str
    due_now: int
    due_later_today: int
    next_due_today: str | None


class CardAnswer(BaseModel):
    card_id: str
    revision: int
    back: str


class StudyReview(BaseModel):
    id: str
    card_id: str
    rating: ReviewRating
    reviewed_at: str
    previous_due_at: str
    next_due_at: str
    predicted_recall: float | None


class ReviewResult(BaseModel):
    card: StudyCard
    review: StudyReview


def _stamp(instant: datetime) -> str:
    if instant.tzinfo is None or instant.utcoffset() is None:
        raise ValueError("Study timestamps must include a time zone.")
    return instant.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


def due_summary(db: Database, *, now: datetime) -> StudyDueSummary:
    """Read Study timing only, without materializing any card or review."""
    as_of = _stamp(now)
    calendar = ApplicationCalendar.from_environment()
    midnight = _stamp(calendar.next_midnight(now))
    with db.read() as conn:
        conn.execute("BEGIN")
        due_now = conn.execute(
            "SELECT count(*) FROM study_cards WHERE archived = 0 AND due_at <= ?", (as_of,),
        ).fetchone()[0]
        later_count, first_later = conn.execute(
            "SELECT count(*), min(due_at) FROM study_cards "
            "WHERE archived = 0 AND due_at > ? AND due_at < ?", (as_of, midnight),
        ).fetchone()
    local = calendar.localize(now)
    return StudyDueSummary(
        today=local.date().isoformat(), timezone=calendar.label(now),
        as_of=local.isoformat(timespec="microseconds"),
        due_now=due_now, due_later_today=later_count,
        next_due_today=calendar.localize(datetime.fromisoformat(first_later)).isoformat(timespec="microseconds")
        if first_later else None,
    )


def _uuid(value: str, field: str) -> str:
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError) as exc:
        raise InvalidInput(field, "Use a valid identifier.") from exc


def _text(value: object, field: str, limit: int) -> str:
    if not isinstance(value, str):
        raise InvalidInput(field, "Enter text for this side of the card.")
    clean = value.strip()
    if not clean or len(clean) > limit:
        raise InvalidInput(field, f"Enter between 1 and {limit:,} characters.")
    try:
        clean.encode("utf-8", errors="strict")
    except UnicodeError as exc:
        raise InvalidInput(field, "Enter valid text.") from exc
    if "\x00" in clean:
        raise InvalidInput(field, "Enter valid text.")
    return clean


def _fingerprint(kind: str, values: dict) -> str:
    data = json.dumps([kind, values], sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def _card_row(conn: sqlite3.Connection, card_id: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM study_cards WHERE id = ?", (card_id,)).fetchone()
    if row is None:
        raise StudyNotFound("That study card could not be found.")
    return row


def _card_model(row: sqlite3.Row) -> StudyCard:
    return StudyCard(**dict(row))


def _check_revision(row: sqlite3.Row, revision: int) -> None:
    if isinstance(revision, bool) or not isinstance(revision, int) or revision < 1:
        raise InvalidInput("expected_revision", "Use the card revision from the app.")
    if row["revision"] != revision:
        raise StudyConflict("expected_revision", "This card changed. Refresh it before trying again.")


def _check_due(row: sqlite3.Row, now: str) -> None:
    if row["archived"]:
        raise StudyConflict("card_id", "This card is archived. Restore it before reviewing.")
    if row["due_at"] > now:
        raise StudyConflict("card_id", "This card is not due yet. Refresh your review queue.")


def _stored_result(
    conn: sqlite3.Connection, operation_id: str, fingerprint: str, response_type: type[_T],
) -> _T | None:
    existing = conn.execute(
        "SELECT fingerprint, response_json FROM study_operations WHERE id = ?", (operation_id,),
    ).fetchone()
    if existing is None:
        return None
    if existing["fingerprint"] != fingerprint:
        raise StudyConflict("operation_id", "This request ID was already used for a different study change.")
    try:
        return response_type.model_validate_json(existing["response_json"])
    except ValidationError as exc:
        raise StorageError("An already saved study receipt could not be read. No new review was recorded.") from exc


def _store_result(
    conn: sqlite3.Connection, operation_id: str, kind: str, card_id: str,
    fingerprint: str, result: BaseModel, now: str,
) -> None:
    conn.execute(
        "INSERT INTO study_operations (id, kind, card_id, fingerprint, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (operation_id, kind, card_id, fingerprint, result.model_dump_json(), now),
    )


class StudyService:
    def __init__(self, db: Database, clock: Callable[[], datetime] | None = None) -> None:
        self.db = db
        self.clock = clock or (lambda: datetime.now(UTC))
        # No random interval jitter: same starting state, time, and rating are reproducible.
        self.scheduler = Scheduler(desired_retention=0.9, enable_fuzzing=False)

    def _now(self) -> datetime:
        instant = self.clock()
        if instant.tzinfo is None or instant.utcoffset() is None:
            raise StorageError("No time zone is available for the study clock.")
        return instant.astimezone(UTC)

    def cards(self) -> CardList:
        with self.db.read() as conn:
            rows = conn.execute("SELECT * FROM study_cards ORDER BY archived, created_at DESC, id").fetchall()
        return CardList(cards=[_card_model(row) for row in rows])

    def queue(self) -> DueQueue:
        with self.db.read() as conn:
            conn.execute("BEGIN")
            now = _stamp(self._now())
            count = conn.execute(
                "SELECT count(*) FROM study_cards WHERE archived = 0 AND due_at <= ?", (now,),
            ).fetchone()[0]
            # Do not even query the answer for the due queue.
            rows = conn.execute(
                "SELECT id, front, due_at, revision FROM study_cards WHERE archived = 0 AND due_at <= ? "
                "ORDER BY due_at, created_at, id LIMIT ?", (now, QUEUE_LIMIT),
            ).fetchall()
        return DueQueue(cards=[DueCard(**dict(row)) for row in rows], total_due=count, as_of=now)

    def answer(self, card_id: str, revision: int) -> CardAnswer:
        with self.db.read() as conn:
            now = _stamp(self._now())
            row = _card_row(conn, _uuid(card_id, "card_id"))
            _check_revision(row, revision)
            _check_due(row, now)
            return CardAnswer(card_id=row["id"], revision=revision, back=row["back"])

    def create(self, front: str, back: str, operation_id: str) -> StudyCard:
        operation_id = _uuid(operation_id, "operation_id")
        front, back = _text(front, "front", FRONT_LIMIT), _text(back, "back", BACK_LIMIT)
        fingerprint = _fingerprint("create", {"front": front, "back": back})
        with self.db.write() as conn:
            previous = _stored_result(conn, operation_id, fingerprint, StudyCard)
            if previous is not None:
                return previous
            instant = self._now()
            now = _stamp(instant)
            card_id = str(uuid4())
            fsrs = Card(card_id=UUID(card_id).int, due=instant)
            conn.execute(
                "INSERT INTO study_cards (id, front, back, due_at, archived, revision, fsrs_state_json, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, 0, 1, ?, ?, ?)",
                (card_id, front, back, now, fsrs.to_json(), now, now),
            )
            result = _card_model(_card_row(conn, card_id))
            _store_result(conn, operation_id, "create", card_id, fingerprint, result, now)
            return result

    def edit(self, card_id: str, expected_revision: int, operation_id: str, *, fields: dict) -> StudyCard:
        card_id = _uuid(card_id, "card_id")
        operation_id = _uuid(operation_id, "operation_id")
        if not fields or set(fields) - {"front", "back", "archived"}:
            raise InvalidInput("card", "Provide text or an archive choice to change.")
        fields = dict(fields)
        if "front" in fields:
            fields["front"] = _text(fields["front"], "front", FRONT_LIMIT)
        if "back" in fields:
            fields["back"] = _text(fields["back"], "back", BACK_LIMIT)
        if "archived" in fields and not isinstance(fields["archived"], bool):
            raise InvalidInput("archived", "Choose whether to archive the card.")
        fingerprint = _fingerprint("edit", {"card_id": card_id, "expected_revision": expected_revision, **fields})
        with self.db.write() as conn:
            previous = _stored_result(conn, operation_id, fingerprint, StudyCard)
            if previous is not None:
                return previous
            row = _card_row(conn, card_id)
            _check_revision(row, expected_revision)
            now = _stamp(self._now())
            if any(row[field] != value for field, value in fields.items()):
                conn.execute(
                    "UPDATE study_cards SET front = ?, back = ?, archived = ?, revision = revision + 1, updated_at = ? WHERE id = ?",
                    (fields.get("front", row["front"]), fields.get("back", row["back"]),
                     fields.get("archived", row["archived"]), max(now, row["updated_at"]), card_id),
                )
                row = _card_row(conn, card_id)
            result = _card_model(row)
            _store_result(conn, operation_id, "edit", card_id, fingerprint, result, now)
            return result

    def review(self, card_id: str, expected_revision: int, operation_id: str, rating: ReviewRating) -> ReviewResult:
        card_id = _uuid(card_id, "card_id")
        operation_id = _uuid(operation_id, "operation_id")
        if rating not in RATINGS:
            raise InvalidInput("rating", "Choose Again, Hard, Good, or Easy.")
        fingerprint = _fingerprint("review", {
            "card_id": card_id, "expected_revision": expected_revision, "rating": rating,
        })
        with self.db.write() as conn:
            previous = _stored_result(conn, operation_id, fingerprint, ReviewResult)
            if previous is not None:
                return previous
            row = _card_row(conn, card_id)
            _check_revision(row, expected_revision)
            instant = self._now()
            now = _stamp(instant)
            _check_due(row, now)
            try:
                current = Card.from_json(row["fsrs_state_json"])
                if _stamp(current.due) != row["due_at"] or current.card_id != UUID(card_id).int:
                    raise ValueError("Mismatched schedule")
                if current.last_review is not None and current.last_review > instant:
                    raise ValueError("Clock reversed")
                recall = (self.scheduler.get_card_retrievability(current, current_datetime=instant)
                          if current.last_review is not None else None)
                if recall is not None and (not isfinite(recall) or not 0 <= recall <= 1):
                    raise ValueError("Invalid recall prediction")
                updated, fsrs_log = self.scheduler.review_card(current, RATINGS[rating], review_datetime=instant)
                next_due = _stamp(updated.due)
                if next_due <= now:
                    raise ValueError("Invalid next review date")
            except (ValueError, TypeError, KeyError, AttributeError, ArithmeticError, AssertionError) as exc:
                raise StorageError("This study card's saved schedule is invalid. No new review was recorded.") from exc
            conn.execute(
                "UPDATE study_cards SET due_at = ?, revision = revision + 1, fsrs_state_json = ?, updated_at = ? WHERE id = ?",
                (next_due, updated.to_json(), max(now, row["updated_at"]), card_id),
            )
            review = StudyReview(
                id=operation_id, card_id=card_id, rating=rating, reviewed_at=now,
                previous_due_at=row["due_at"], next_due_at=next_due, predicted_recall=recall,
            )
            result = ReviewResult(card=_card_model(_card_row(conn, card_id)), review=review)
            _store_result(conn, operation_id, "review", card_id, fingerprint, result, now)
            conn.execute(
                "INSERT INTO study_reviews (id, card_id, rating, reviewed_at, previous_due_at, next_due_at, "
                "predicted_recall, review_log_json, scheduler_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (operation_id, card_id, rating, now, row["due_at"], next_due, recall, fsrs_log.to_json(), FSRS_VERSION),
            )
            return result
