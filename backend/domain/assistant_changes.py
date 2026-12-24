"""Three ways to ask for changes that need no model: taking a task off a day, correcting the open
card, and splitting several changes in one message (user decision, 2026-12-23).

Everything here only reads the user's words. The gate still checks each change against current
records, and nothing is saved before Apply.
"""
from __future__ import annotations

from collections.abc import Sequence
from datetime import date
import re

from backend.domain.action_library import (
    _DEADLINE, _FROM_DAY, _GENERIC, _PLAN_PLACE, _POLITE, _SKIP, _TAKE_OFF, _VERBS, _WILL_NOT_DO, CANNOT, Pending, Slots, _answer, _clearing,
    _SECOND_CHANGE, _joined_tasks, asks_a_question, named_task, plan_time,
)
from backend.domain.request_words import _normal, _unquoted, clock_time, find_day, is_singular_reference, match_names, loose_matches, parse_day, parse_week
from backend.domain.tasks import Task

_UNPLAN = re.compile(_POLITE + r"(?:un-?\s?plan|un-?\s?schedule|deschedule)\s+(?P<task>.+?)(?:\s+(?:from|on|for)\s+(?P<where>.+))?$")


def day_removal(message: str, tasks: list[Task], today: date) -> Slots | str | None:
    """"Take essay off Friday", "skip essay today", "I won't do essay today". A refusal when it names two tasks."""
    said = _normal(message)
    if asks_a_question(message) or _clearing(said):
        return None
    dated = find_day(message, today, past=True) or parse_week(message, today)
    skipped = _SKIP.match(said) or (dated and _WILL_NOT_DO.match(said))
    found = None if skipped else _UNPLAN.match(said) or _TAKE_OFF.match(said) or _FROM_DAY.match(said)
    if not skipped and not found:
        return None
    where = "" if skipped or found is None else (found["where"] or "")
    placed = bool(where) and bool(_PLAN_PLACE.fullmatch(where) or parse_week(where, today) or parse_day(where, today, past=True))
    if where and not placed:
        return None  # "remove essay from History" is about a project.
    if _joined_tasks(message, tasks):
        return CANNOT["together"]
    title = named_task(message, tasks)
    words = title or (found["task"] if found else re.sub(_SKIP_WORDS, "", said))
    if skipped and dated and not title:
        words = " ".join(f" {words} ".replace(f" {_normal(dated[0] if isinstance(dated[0], str) else dated[2])} ", " ").split())
        words = re.sub(r"\s+(?:on|for)$", "", words)
    if not words or _GENERIC.fullmatch(words) or parse_day(words, today, past=True):
        return CANNOT["take_off"] if skipped or placed else None
    known = title or is_singular_reference(words) or match_names(tasks, words, lambda task: task.title)[0] or loose_matches(tasks, words, lambda task: task.title)
    if not known and not placed and not (found and found.re is _UNPLAN):
        return None  # "take a day off"
    day = where if where and not _PLAN_PLACE.fullmatch(where) else (dated[0] if skipped and dated and isinstance(dated[0], str) else None)
    return Slots(task=words[:200], date=day[:40] if day else None)


_SKIP_WORDS = (_POLITE + r"skip\s+|^(?:sorry\s+|today\s+)?(?:i|we)\s+(?:won\s?t|will not|can\s?t|cannot|(?:am\s+|m\s+)?not going to|don\s?t want to)\s+"
               r"(?:(?:do|finish|get to|work on|make|start)\s+)?")

# ---- "actually Sunday" while a card is open
_CORRECTING = re.compile(r"^(?:(?:no|nope|wait|oh|ok|okay|actually|sorry|well|hmm+|rather|oops|i\s+meant?|not\s+[^,]+,|but)[\s,.!–-]+)+", re.IGNORECASE)
_CALL_IT = re.compile(r"^(?:please\s+)?(?:(?:call|name|title|rename)\s+(?:it|that|this)(?:\s+to)?|(?:it|that)(?:'s| is| should be)\s+called)\s+(?P<title>\S.*)$", re.IGNORECASE)
_TIME_LEFT = re.compile(r"^(?:make|move|set|start|do|put|change|it|that|this|to|at|for|instead|please|then|the|time|is|be|should|@|[\s,.!])*$", re.IGNORECASE)


def corrected(draft: Pending, message: str, today: date) -> Pending | None:
    """The open card with the one detail this message replaces, or None when it says anything else."""
    if message.rstrip().endswith("?") and not re.match(r"\W*(?:(?:how|what)\s+about|can\s+(?:you|we)\s+(?:make|do))\b", message, re.IGNORECASE):
        return None
    text = _CORRECTING.sub("", message.strip()).strip(" .!?\"“”").replace("’", "'")
    text = re.sub(r"^can\s+(?:you|we)\s+", "", text, flags=re.IGNORECASE)
    slots, intent = draft.slots, draft.intent
    if not text:
        return None
    change: dict[str, object] = {}
    due = bool(_DEADLINE.search(_normal(text)) or re.match(r"(?:by|before|until)\b", text, re.IGNORECASE))
    if due and intent in ("assign_task_date", "remove_from_day"):
        return None  # A deadline is not a detail of this card.
    named = _CALL_IT.match(text)
    if named and _SECOND_CHANGE.search(_unquoted(text)[named.start("title"):]):
        return None
    if named and (intent == "create_task" or intent == "update_task" and slots.title):
        change["title"] = named["title"].strip("\"“”")[:200]
    elif intent in ("create_task", "assign_task_date") and not due and (clock := plan_time(text) or (text if re.search(r"[ap]m\b|:", text, re.IGNORECASE) and clock_time(text) else None)):
        read = clock_time(clock)
        rest = re.sub(rf"(?:\b(?:at|to)\s+|@\s*)?{re.escape(clock)}", " ", text, count=1, flags=re.IGNORECASE).strip()
        day = None if _TIME_LEFT.fullmatch(rest) else _answer(rest, draft, today).get("day")
        if read is None or not (day or _TIME_LEFT.fullmatch(rest)) or not (day or slots.date):
            return None
        change = {"start_time": read[0], **({"date": day} if day else {})}
    else:
        answer = _answer(text, draft, today)
        if "day" in answer:
            if intent == "create_task":
                change["deadline" if due or slots.deadline and not slots.date else "date"] = answer["day"]
            elif intent in ("assign_task_date", "remove_from_day"):
                change["date"] = answer["day"]
            elif intent == "update_task" and slots.deadline:
                change["deadline"] = answer["day"]
        elif intent == "start_timer" and ("minutes" in answer or "number" in answer):
            change["duration_minutes"] = answer.get("minutes") or answer["number"]
        elif "minutes" in answer and intent in ("create_task", "update_task") and slots.estimate_minutes:
            change["estimate_minutes"] = answer["minutes"]
    if not change:
        return None
    # The task on the card is exact, so the words that first named it are no longer needed.
    return Pending(intent=intent, slots=Slots.model_validate({**slots.model_dump(), "day_words": None, "among": None, **(
        {"task": None} if slots.task_id else {}), **change}))


# ---- several changes in one message
_NEXT = r"(?:(?:and|then|also|plus|please|after\s+that)\b[\s,]*)*"
_BREAK = re.compile(rf"\s*(?:[;\n]+\s*{_NEXT}|,\s*{_NEXT}|[.!]\s+{_NEXT}|\b(?:and|then|plus)\b[\s,]*{_NEXT}|&\s*)(?=(?P<verb>(?:i\s+(?:finished|completed|did)|{_VERBS})\b)|[\ue000-\uf8ff])",
                    re.IGNORECASE)
_SAME_TASK = (
    (re.compile(rf"^((?:set|change|move|push|extend|clear|remove)\s+)(?:the\s+)?(deadline|due\s+date|estimate|notes?)\b(?!\s+(?:of|for|on|from)\b)", re.IGNORECASE), r"\1its \2"),
    (re.compile(r"^((?:move|push|plan|schedule|reschedule|bring|put)\s+)(?=(?:to|for|on|back|forward)\b)", re.IGNORECASE), r"\1it "),
    (re.compile(r"^(add\s+(?:a\s+|the\s+)?notes?)(?=\s*:|\s+saying\b)", re.IGNORECASE), r"\1 to it"),
    (re.compile(r"^(mark|start|finish|complete)(?=\s+(?:as\s+)?(?:done|complete[d]?|finished|for\s+\d+)\b|$)", re.IGNORECASE), r"\1 it"),
)
_AS_WELL = re.compile(r"\s*(?:too|also|as\s+well)?[\s.!]*", re.IGNORECASE)


_FIELD_AFTER = re.compile(r"(?:['’]s)?\s+(?:deadline|due\s+date|estimate|notes?)\b", re.IGNORECASE)
# Words that make the whole message something other than a request, although a later part reads like one.
_NOT_ASKED = re.compile(r"^(?:(?:so|ok|okay|well|hey|but|and|maybe)\s+)*(?:if|when|once|after|unless|until|before|should|would|suppose|imagine|what\s+if"
                        r"|(?:i|we)\s+(?:would|d|might|may|could|should|was|were|had)\b"
                        r"|(?:(?:my|our|the|his|her|their)\s+(?:\w+\s+){1,2}?|(?:he|she|they)\s+)(?:said|says|told|asked|asks|wants?|wanted|suggested|thinks?)\b)\b")


def is_requested(message: str, tasks: Sequence[Task]) -> bool:
    """False for "should I finish X and move Y", "if I finish X, move Y" and "my prof said finish X and move Y"."""
    said = _unquoted(message)
    for title in sorted((task.title for task in tasks if _normal(task.title)), key=len, reverse=True):
        said = re.sub(rf"(?<![\w]){re.escape(title)}(?![\w])", "X", said, flags=re.IGNORECASE)
    return not (asks_a_question(message) or _NOT_ASKED.match(_normal(said)) or re.search(r"\b(?:if|unless|in case)\b", said, re.IGNORECASE))


def split_changes(message: str, tasks: Sequence[Task]) -> list[str]:
    """Each change as a message of its own; fewer than two when the words do not divide cleanly.

    "move essay to friday and lab report to sunday" repeats the verb; "move essay and lab report to friday"
    also repeats the day. Titles and quoted words are never divided.
    """
    masked = message
    titles = sorted({task.title for task in tasks if _normal(task.title)}, key=len, reverse=True)
    for title in titles:
        if not _GENERIC.fullmatch(_normal(title)):
            masked = re.sub(rf"(?<![\w]){re.escape(title)}(?![\w])", lambda found: "\ue000" * len(found[0]), masked, flags=re.IGNORECASE)
    unquoted = _unquoted(masked)  # After the titles, since a title may hold quotation marks.
    if len(unquoted) == len(masked):
        masked = unquoted
    pieces, at = [], 0
    for found in _BREAK.finditer(masked):
        if found.start() > at:
            pieces.append((at, found.start()))
        at = found.end()
    pieces.append((at, len(message)))
    parts: list[tuple[str, str, str]] = []  # Words before the title, the title, words after it.
    for start, end in pieces:
        run = re.search("\ue000+", masked[start:end])
        if run is None:
            parts.append((message[start:end], "", ""))
            continue
        parts.append((message[start:start + run.start()], message[start + run.start():start + run.end()], message[start + run.end():end]))
    changes: list[str] = []
    for index, (before, title, after) in enumerate(parts):
        if title and not before.strip() and index:
            before = next((earlier[0] for earlier in reversed(parts[:index]) if earlier[0].strip() and earlier[1]), "")
        if title and index and not parts[index][0].strip() and not _FIELD_AFTER.match(after) and not _AS_WELL.fullmatch(after):
            # "set essay deadline to jan 5 and lab report to jan 6" is about two deadlines.
            field = next((found for earlier in reversed(parts[:index]) if earlier[1] and (found := _FIELD_AFTER.match(earlier[2]))), None)
            after = f"{field[0]}{after}" if field else after
        if title and _AS_WELL.fullmatch(after):
            beside = [part for part in parts[index + 1:]]
            follow = []
            for part in beside:  # Only titles joined to this one share its ending.
                if part[0].strip() or not part[1]:
                    break
                follow.append(part[2])
            back = parts[index - 1][2] if index and not parts[index][0].strip() else ""
            after = next((tail for tail in follow if not _AS_WELL.fullmatch(tail)), back)
        change = " ".join(f"{before}{title}{after}".split()).strip(" ,;.!")
        if index and not title:
            for words, pointed in _SAME_TASK:  # "rename it to X and set the deadline to friday" is still about it.
                change = words.sub(pointed, change, count=1)
        changes.append(change)
    return [change for change in changes if change]
