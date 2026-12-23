"""Study cards from chat, read from the user's own words without a model.

Finding a card shows its question only, so a search never spoils the answer. A quiz is
run by the page with the Study screen's own reveal and rating requests.
"""
from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
import re

from backend.domain.assistant_answers import _quote
from backend.domain.assistant_pages import Found, card_summary, proposal, ready
from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput
from backend.domain.request_words import _normal
from backend.domain.study import BACK_LIMIT, FRONT_LIMIT, StudyCard, StudyService, _text, due_summary
from backend.domain.tasks import Task
from backend.storage.db import Database

MAX_SHOWN = 10
_POLITE = re.compile(r"^(?:(?:please|ok|okay|hey|now|also|so|then|yes|(?:can|could|would|will) you|i want to|i'd like to|let's)[\s,]+)+", re.IGNORECASE)
_NOUN = r"(?:study|flash)[\s-]?cards?"
_CREATE = re.compile(rf"^(?:make|create|add|write|save|new)\s+(?:me\s+)?(?P<which>(?:(?:a|an|another|new|this|one)\s+)*)(?P<noun>{_NOUN}|card)\b(?P<rest>.*)$", re.IGNORECASE | re.DOTALL)
_BARE_CARD = re.compile(r"^\s*(?:$|[\n:,–—-]|(?:for|about|with|that\s+says|front|question|q\s*:|(?:in|to|for)\s+(?:my\s+)?study)\b)", re.IGNORECASE)
_LEAD = re.compile(r"^\s*(?:(?:in|to|for)\s+(?:my\s+)?study\b)?\s*[:,–—-]?\s*(?:(?:for|about|that\s+says)\s+)?", re.IGNORECASE)
_SIDES = (re.compile(r"^(?:front|question|q)\s*:\s*(?P<front>.+?)[\s,;/|]*\b(?:back|answer|a)\s*:\s*(?P<back>.+)$", re.IGNORECASE | re.DOTALL),
          re.compile(r"^(?:front|question)\s+(?P<front>.+?)[\s,;/|]*\b(?:back|answer)\s+(?P<back>.+)$", re.IGNORECASE | re.DOTALL),
          re.compile(r"^(?P<front>.+?)[\s,]+(?:with|and)\s+(?:the\s+)?answer\b(?:\s+is\b)?\s*:?\s*(?P<back>.+)$", re.IGNORECASE | re.DOTALL))
_SEPARATORS = ("->", "→", "=>", "::", " | ", " / ", " = ")
_HOW = "Give me both sides, like “make a card: QUESTION / ANSWER”."

_FIND = tuple(re.compile(pattern.replace("CARDS", r"(?:(?:study |flash ?)cards?|cards?)")) for pattern in (
    r"(?:find|show|list|search|look up|look for|see)(?: me)?(?: for)?(?: (?:my|the|all|any|our|a|of|saved))* CARDS(?: in study)?(?: (?:on|about|for|with|of|called|titled|mentioning|that mentions?) (?P<x>.+?))?",
    r"(?:do i have|have i got|are there|is there)(?: (?:any|a|some))? CARDS (?:on|about|for|with|of) (?P<x>.+?)",
    r"(?:what|which|how many) CARDS (?:do i have|have i got|are there|are saved)(?: in study)?(?: (?:on|about|for|with|of) (?P<x>.+?))?"))
_END = r"(?: (?:please|now|again|today|right now))*"
_QUIZ = tuple(re.compile(pattern.replace("CARDS", r"(?:(?:study |flash ?)cards?|cards)") + _END) for pattern in (
    r"(?:quiz|test|drill) me(?: on (?:(?:my|the|all) )*(?:due )?(?:CARDS|study|what s due))?",
    r"(?:review|practi[cs]e|go over|go through)(?: (?:my|the|all|due))* CARDS",
    r"(?:start|begin|do|run)(?: (?:a|my|the|some))? (?:study review|card review|flash ?card review|study quiz|card quiz)"))
_TOPIC = re.compile(r"(?:quiz|test|drill) me on (?P<x>.+)")


def study_reply(db: Database, message: str, tasks: Sequence[Task]) -> Found | None:
    """A card to create, cards found, or a quiz; None when the message is about something else."""
    raw = _POLITE.sub("", message.replace("’", "'").strip()).strip()
    said = _normal(raw.replace("-", " "))
    if any(_normal(task.title.replace("-", " ")) in said and re.search(r"\b(?:cards?|flashcards?|quiz)\b", task.title, re.IGNORECASE) for task in tasks):
        return None  # The user has a task with this name.
    made = _CREATE.match(raw)
    if made and (made["noun"].casefold() != "card" or (made["which"].strip() and _BARE_CARD.match(made["rest"]))):
        return _create(made["rest"])
    if any(pattern.fullmatch(said) for pattern in _QUIZ):
        return _quiz(db)
    topic = _TOPIC.fullmatch(said)
    if topic:
        return _quiz(db, "I can't pick cards by topic yet, so this uses every card that is due.")
    for pattern in _FIND:
        found = pattern.fullmatch(said)
        if found:
            return _find(db, (found["x"] or "").strip())
    return None


def _create(rest: str) -> Found:
    sides = _sides(_LEAD.sub("", rest, count=1).strip())
    if sides is None:
        return Found(_HOW, "unsupported")
    try:
        front, back = _text(sides[0], "front", FRONT_LIMIT), _text(sides[1], "back", BACK_LIMIT)
    except InvalidInput as exc:
        return Found(f"I can't prepare that card: {exc.message}", "blocked")
    return ready(proposal("study_create", {"front": front, "back": back}, card_summary(front, back)))


def _sides(text: str) -> tuple[str, str] | None:
    """The question and answer when the message splits one way only."""
    for pattern in _SIDES:
        found = pattern.match(text)
        if found:
            return found["front"].strip(), found["back"].strip()
    if "\n" in text:
        front, back = text.split("\n", 1)
        return (front.strip(), back.strip()) if front.strip() and back.strip() else None
    for mark in _SEPARATORS:
        if mark in text:
            parts = [part.strip() for part in text.split(mark)]
            return (parts[0], parts[1]) if len(parts) == 2 and all(parts) else None
    return None


def _find(db: Database, words: str) -> Found:
    cards = [card for card in StudyService(db).cards().cards if not card.archived]
    if not cards:
        return _no_cards()
    wanted = words.split()
    found = [card for card in cards if all(word in _normal(f"{card.front} {card.back}") for word in wanted)]
    if not found:
        return Found(f"No study card mentions {_quote(words)}. You have {_cards(len(cards))}.", sources=_records([]))
    shown = found[:MAX_SHOWN]
    which = f" about {_quote(words)}" if words else ""
    more = f" Here are the newest {len(shown)}; Study has the rest." if len(found) > len(shown) else ""
    lines = "\n".join(f"• {_short(card.front)} — {_due(card)}" for card in shown)
    return Found(f"You have {_cards(len(found))}{which}.{more}\n{lines}\nAnswers stay hidden here. Say “quiz me” to practice the ones that are due.",
                 sources=_records(shown))


def _quiz(db: Database, note: str = "") -> Found:
    summary = due_summary(db, now=datetime.now(UTC))
    if summary.due_now:
        due = "1 card is due" if summary.due_now == 1 else f"{summary.due_now} cards are due"
        return Found(" ".join(part for part in (f"{due}.", note, "Try to recall the answer, then reveal it and rate yourself.") if part),
                     sources=[{"tool": "get_study_due_summary", "arguments": {}, "data": summary.model_dump()}], quiz=True)
    cards = [card for card in StudyService(db).cards().cards if not card.archived]
    if not cards:
        return _no_cards()
    following = min(cards, key=lambda card: card.due_at)
    return Found(f"No cards are due right now. The next one is {_due(following)}.", sources=_records([]))


def _no_cards() -> Found:
    return Found("You have no study cards yet. Say “make a card: QUESTION / ANSWER” to add one.", sources=_records([]))


def _cards(count: int) -> str:
    return f"{count} study card{'' if count == 1 else 's'}"


def _short(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= 160 else f"{text[:159]}…"


def _due(card: StudyCard) -> str:
    instant = datetime.fromisoformat(card.due_at.replace("Z", "+00:00"))
    if instant <= datetime.now(UTC):
        return "due now"
    day = application_today(instant)[0]
    return "due later today" if day == application_today()[0] else f"due {day:%a} {day}"


def _records(cards: list[StudyCard]) -> list[dict]:
    return [{"tool": "find_study_cards", "arguments": {}, "data": {
        "lines": [{"id": card.id, "title": _short(card.front), "detail": _due(card).capitalize()} for card in cards], "empty": "No cards."}}]
