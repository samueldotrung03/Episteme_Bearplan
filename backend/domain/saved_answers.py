"""Reusable written answers for job-application questions.

The BearPlans page and the paired extension both call these functions.
"""

from __future__ import annotations

import sqlite3
from uuid import uuid4

from pydantic import BaseModel, ConfigDict

from backend.domain.errors import AnswerNotFound, InvalidInput, PayloadTooLarge
from backend.domain.text import trim_invisible
from backend.storage.db import Database, utc_now

QUESTION_MAX = 1_000
ANSWER_MAX = 10_000


class SavedAnswer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    question: str
    answer: str
    created_at: str
    updated_at: str


def list_answers(db: Database) -> list[SavedAnswer]:
    """Newest edit first."""
    with db.read() as conn:
        rows = conn.execute(
            "SELECT * FROM saved_answers ORDER BY updated_at DESC, rowid DESC"
        ).fetchall()
    return [_row(row) for row in rows]


def create_answer(db: Database, question: str, answer: str) -> SavedAnswer:
    cleaned_question = _clean(question, "question", QUESTION_MAX, "Enter a question.")
    cleaned_answer = _clean(answer, "answer", ANSWER_MAX, "Enter an answer.")
    answer_id = str(uuid4())
    now = utc_now()
    with db.write() as conn:
        conn.execute(
            "INSERT INTO saved_answers (id, question, answer, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            (answer_id, cleaned_question, cleaned_answer, now, now),
        )
        row = conn.execute("SELECT * FROM saved_answers WHERE id = ?", (answer_id,)).fetchone()
    return _row(row)


def update_answer(
    db: Database, answer_id: str, *, question: str | None = None, answer: str | None = None,
) -> SavedAnswer:
    if question is None and answer is None:
        raise InvalidInput("question", "Enter a question or an answer to change.")
    cleaned_question = None if question is None else _clean(question, "question", QUESTION_MAX, "Enter a question.")
    cleaned_answer = None if answer is None else _clean(answer, "answer", ANSWER_MAX, "Enter an answer.")
    with db.write() as conn:
        row = conn.execute("SELECT * FROM saved_answers WHERE id = ?", (answer_id,)).fetchone()
        if row is None:
            raise AnswerNotFound()
        now = utc_now()
        conn.execute(
            "UPDATE saved_answers SET question = ?, answer = ?, updated_at = ? WHERE id = ?",
            (
                row["question"] if cleaned_question is None else cleaned_question,
                row["answer"] if cleaned_answer is None else cleaned_answer,
                now, answer_id,
            ),
        )
        stored = conn.execute("SELECT * FROM saved_answers WHERE id = ?", (answer_id,)).fetchone()
    return _row(stored)


def delete_answer(db: Database, answer_id: str) -> None:
    with db.write() as conn:
        cursor = conn.execute("DELETE FROM saved_answers WHERE id = ?", (answer_id,))
        if cursor.rowcount == 0:
            raise AnswerNotFound()


def _clean(value: object, field: str, limit: int, empty_message: str) -> str:
    if not isinstance(value, str):
        raise InvalidInput(field, f"{field.capitalize()} must be text.")
    cleaned = trim_invisible(value)
    try:
        cleaned.encode("utf-8")
    except UnicodeEncodeError:
        raise InvalidInput(field, "That text contains characters that cannot be saved.") from None
    if not cleaned:
        raise InvalidInput(field, empty_message)
    if len(cleaned) > limit:
        raise PayloadTooLarge(field, f"Keep the {field} to {limit} characters or fewer.")
    return cleaned


def _row(row: sqlite3.Row) -> SavedAnswer:
    return SavedAnswer(
        id=row["id"], question=row["question"], answer=row["answer"],
        created_at=row["created_at"], updated_at=row["updated_at"],
    )
