"""Durable intents for Google creates. No provider call occurs in a transaction.

An unresolved intent represents uncertainty, including a process crash before
the request was sent.
"""
from __future__ import annotations

import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal
from uuid import uuid4

from backend.storage.db import Database, utc_now


class PendingCreate(RuntimeError):
    """A prior create has an uncertain remote outcome or the account changed."""


class LocalItemGone(RuntimeError):
    """The item was removed in BearPlans before its create began, so nothing was sent."""


@dataclass(frozen=True)
class CreateIntent:
    operation_id: str
    account_key: str
    resource_kind: str
    local_id: str
    parent_id: str


def pending_for(db: Database, account_key: str) -> CreateIntent | None:
    with db.read() as conn:
        row = conn.execute("SELECT * FROM google_create_intents WHERE account_key = ?", (account_key,)).fetchone()
    return CreateIntent(*(row[k] for k in ("operation_id", "account_key", "resource_kind", "local_id", "parent_id"))) if row else None


def begin(db: Database, account_key: str, resource_kind: str, local_id: str, parent_id: str = "",
          must_exist_in: Literal["tasks", "projects"] | None = None) -> CreateIntent:
    """Save one intent only if the currently adopted account still matches and the task or project still exists."""
    intent = CreateIntent(str(uuid4()), account_key, resource_kind, local_id, parent_id)
    with db.write() as conn:
        owner = conn.execute("SELECT account_key FROM google_sync WHERE id = 1").fetchone()
        if not owner or owner["account_key"] != account_key:
            raise PendingCreate("Google account changed before the create could start.")
        if conn.execute("SELECT 1 FROM google_create_intents WHERE account_key = ?", (account_key,)).fetchone():
            raise PendingCreate("A previous Google create needs review before syncing this account.")
        if must_exist_in is not None and not conn.execute(f"SELECT 1 FROM {must_exist_in} WHERE id = ?", (local_id,)).fetchone():
            raise LocalItemGone()
        conn.execute("INSERT INTO google_create_intents VALUES (?, ?, ?, ?, ?, ?)",
                     (intent.operation_id, account_key, resource_kind, local_id, parent_id, utc_now()))
    return intent


def publish(db: Database, intent: CreateIntent, save_mapping: Callable[[sqlite3.Connection], None]) -> None:
    """Atomically save the mapping and remove the exact intent, or retain both old states."""
    with db.write() as conn:
        owner = conn.execute("SELECT account_key FROM google_sync WHERE id = 1").fetchone()
        row = conn.execute("SELECT * FROM google_create_intents WHERE operation_id = ?", (intent.operation_id,)).fetchone()
        if (not owner or owner["account_key"] != intent.account_key or not row
                or any(row[k] != getattr(intent, k) for k in ("account_key", "resource_kind", "local_id", "parent_id"))):
            raise PendingCreate("Google account or create intent changed; review is required.")
        save_mapping(conn)
        conn.execute("DELETE FROM google_create_intents WHERE operation_id = ?", (intent.operation_id,))


def review_key(intent: CreateIntent) -> str:
    """Bind a confirmation to one account and one particular unresolved operation."""
    import hashlib
    return hashlib.sha256(f"bearplans-create-review:{intent.account_key}:{intent.operation_id}".encode()).hexdigest()[:32]


def resolve_reviewed(db: Database, account_key: str, reviewed_key: str) -> None:
    """Forget one reviewed intent locally; this never inspects or modifies Google.

    Caller must freshly verify the provider account and hold its operation lock.
    An explicit user review must explain that a subsequent create can duplicate.
    """
    with db.write() as conn:
        owner = conn.execute("SELECT account_key FROM google_sync WHERE id = 1").fetchone()
        row = conn.execute("SELECT * FROM google_create_intents WHERE account_key = ?", (account_key,)).fetchone()
        if not owner or owner["account_key"] != account_key or not row:
            raise PendingCreate("The Google account or pending create changed. Refresh and review again.")
        intent = CreateIntent(*(row[k] for k in ("operation_id", "account_key", "resource_kind", "local_id", "parent_id")))
        if review_key(intent) != reviewed_key:
            raise PendingCreate("The pending Google create changed. Refresh and review again.")
        conn.execute("DELETE FROM google_create_intents WHERE operation_id = ?", (intent.operation_id,))


def require_clear(db: Database, account_key: str) -> None:
    with db.read() as conn:
        owner = conn.execute("SELECT account_key FROM google_sync WHERE id = 1").fetchone()
        if not owner or owner["account_key"] != account_key:
            raise PendingCreate("Google account changed before syncing. Verify the account and try again.")
        pending = conn.execute("SELECT 1 FROM google_create_intents WHERE account_key = ?", (account_key,)).fetchone()
    if pending:
        raise PendingCreate("A Google item may have been created without confirmation. Open Google to review before syncing again.")


def returned_id(value: object, maximum: int) -> str:
    if not isinstance(value, dict) or not isinstance(value.get("id"), str) or not value["id"].strip() or not 1 <= len(value["id"]) <= maximum:
        raise PendingCreate("Google did not return a usable item ID. Open Google to review before syncing again.")
    return value["id"]
