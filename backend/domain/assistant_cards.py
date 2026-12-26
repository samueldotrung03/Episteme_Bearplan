"""Goal cards: plans waiting for the user's Apply, kept in memory only.

A new task's row names no saved record, so saving the same rows twice would
create the tasks twice. The card is therefore kept here, and is used once.
"""
from __future__ import annotations

import threading
import time
from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from uuid import uuid4

CARD_MINUTES = 30  # a card older than this is refused
MAX_CARDS = 100  # the oldest cards make room for new ones
CARD_KINDS = frozenset({"assign_task_date", "create_task"})  # all a goal card may hold


@dataclass
class Card:
    id: str
    rows: list[dict[str, Any]]
    kinds: frozenset[str]
    today: date
    notes: dict[str, Any]
    created: float
    operation_id: str | None = None  # set once, when the card is applied
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False, compare=False)  # held while applying


class CardStore:
    def __init__(self, clock: Callable[[], float] = time.time) -> None:  # monotonic time stops while a Mac sleeps
        self._clock = clock
        self._lock = threading.Lock()
        self._cards: dict[str, Card] = {}

    def put(self, rows: list[dict], *, kinds: frozenset[str], today: date, notes: dict) -> str:
        other = (set(kinds) | {row.get("kind") for row in rows}) - CARD_KINDS
        if other:
            raise ValueError(f"A goal card cannot hold these kinds: {sorted(map(str, other))}")
        card = Card(str(uuid4()), deepcopy(rows), frozenset(kinds), today, deepcopy(notes), self._clock())
        with self._lock:
            kept = [item for item in self._cards.values() if not self._expired(item)]
            self._cards = {item.id: item for item in [*kept[-(MAX_CARDS - 1):], card]}
        return card.id

    def get(self, card_id: str) -> Card | None:
        with self._lock:
            card = self._cards.get(card_id)
            return None if card is None or self._expired(card) else card

    def discard(self, card_id: str) -> bool:
        """Cancel an open card; True if it was open. An applied card stays, so a retried Apply still gets its receipt."""
        card = self.get(card_id)
        if card is None:
            return False
        # Wait for a running Apply before deciding. Apply also takes the card's lock first, then the store's.
        with card.lock, self._lock:
            if card.operation_id is not None or self._cards.get(card_id) is not card:
                return False
            del self._cards[card_id]
            return True

    def _expired(self, card: Card) -> bool:
        # A clock that went backwards cannot tell the card's age, so the card counts as expired.
        return card.operation_id is None and not 0 <= self._clock() - card.created <= CARD_MINUTES * 60
