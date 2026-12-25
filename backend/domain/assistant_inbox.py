"""Inbox questions and changes read from the user's own words, without a model.

Returns None for anything it does not recognise, so tasks keep their usual path: the
default project is also called Inbox, and "add a task X in Inbox" means that project.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
import re
from typing import Any

from backend.domain.ai_proposals import waiting_count
from backend.domain.assistant_answers import _quote
from backend.domain.assistant_pages import DECISIONS, MAX_FOCUS, Focus, Found, decision_summary, proposal, ready, save_summary, task_place
from backend.domain.errors import InvalidInput
from backend.domain.inbox import InboxItem, list_items, preview_decision
from backend.domain.projects import list_projects, without_finished_namesakes
from backend.domain.request_words import _normal, find_day, match_names, parse_day
from backend.domain.tasks import Task
from backend.storage.db import Database

_ACTIVE = ("open", "opportunity")
_SET_ASIDE = ("deferred", "parked", "dismissed")
_POLITE = re.compile(r"^(?:(?:please|ok|okay|hey|and|now|also|so|then|yes|just|actually|(?:can|could|would|will) you|i want to|i'd like to|let's)[\s,]+)+", re.IGNORECASE)
_BOX = r"(?:(?:my|the)\s+)?inbox(?:\s+(?:page|list))?"
_LIST = re.compile(
    r"(?:(?:what|whats)(?: s| is| are| do i have)?(?: there| new| still| left| waiting| sitting)* (?:in|on) BOX"
    r"|(?:show|open|list|check|read|see)(?: me)?(?: everything in| what s in| all(?: of)?)? BOX(?: items| notes)?"
    r"|how many (?:items|things|notes)(?: are| do i have)?(?: there)?(?: left)? in BOX"
    r"|(?:is|are) there (?:anything|something|any items|any notes)(?: new| left)? in BOX"
    r"|(?:do i have |have i got )?(?:anything|any items|any notes)(?: new| left)? in BOX"
    r"|(?:my )?inbox)(?: (?:please|today|now|right now))*".replace("BOX", _BOX.replace(r"\s+", " ")))

_SAVE = r"(?:save|add|put|send|capture|jot(?:\s+down)?|drop|note(?:\s+down)?|write(?:\s+down)?|log|store|stick|throw|keep)"
_NOTHING = r"(?:this|that|it|these|something|(?:a|an|one)\s+(?:new\s+)?(?:note|item|thing)|(?:this|that)\s+(?:note|item|thing|one))"
_SAVE_TEXT_LAST = re.compile(rf"^{_SAVE}\s+(?:{_NOTHING}\s+)?(?:in|to|into|on)\s+{_BOX}\s*(?:[:,–—-]|\b(?:saying|that\s+says)\b)?\s*(?P<text>.*)$", re.IGNORECASE | re.DOTALL)
_SAVE_TEXT_FIRST = re.compile(rf"^(?P<verb>{_SAVE})\s+(?P<text>.+?)\s+(?P<to>in|to|into|on)\s+(?P<own>(?:my|the)\s+)?inbox(?:\s+(?:page|list))?(?:[\s,]+(?:please|thanks))?\s*[.!?]*$", re.IGNORECASE | re.DOTALL)
_SAVE_HEAD = re.compile(r"^(?:new\s+)?inbox(?:\s+(?:item|note))?\s*:\s*(?P<text>.+)$", re.IGNORECASE | re.DOTALL)

_MAKE = (re.compile(r"^(?:make|turn|convert|change)\s+(?P<x>.+?)\s+(?:in\s?to\s+)?(?:a|an|my)\s+(?:new\s+)?task\b(?P<tail>.*)$", re.IGNORECASE | re.DOTALL),
         re.compile(r"^(?:make|create|add)\s+(?:a|an)\s+(?:new\s+)?task\s+(?:from|out\s+of)\s+(?P<x>.+)$", re.IGNORECASE | re.DOTALL),
         re.compile(r"^add\s+(?P<x>.+?)\s+as\s+(?:a|an)\s+(?:new\s+)?task\b(?P<tail>.*)$", re.IGNORECASE | re.DOTALL))
_BACK = (re.compile(r"^(?:bring|show)\s+(?:me\s+)?(?P<x>.+?)\s+(?:back|again)(?:\s+up)?\b(?P<tail>.*)$", re.IGNORECASE),
         re.compile(r"^bring\s+back\s+(?P<x>.+)$", re.IGNORECASE))
_LATER = re.compile(r"^(?:snooze|defer|hide|remind\s+me\s+(?:about|of))\s+(?P<x>.+)$", re.IGNORECASE)
_RETURN = re.compile(rf"^(?:put|send|move)\s+(?P<x>.+?)\s+back(?:\s+(?:in|to|into)\s+(?:the\s+open\s+)?{_BOX})?$", re.IGNORECASE)
_SIMPLE = ((re.compile(r"^(?:dismiss|discard)\s+(?P<x>.+)$", re.IGNORECASE), "inbox_dismiss", True),
           (re.compile(r"^park\s+(?P<x>.+)$", re.IGNORECASE), "inbox_park", True),
           (re.compile(r"^set\s+(?P<x>.+?)\s+aside$", re.IGNORECASE), "inbox_park", False),
           (re.compile(r"^(?:reopen|restore|un-?dismiss|un-?park)\s+(?P<x>.+)$", re.IGNORECASE), "inbox_reopen", False),
           (re.compile(r"^(?:remove|delete|clear|archive|get\s+rid\s+of)\s+(?P<x>.+)$", re.IGNORECASE), "inbox_dismiss", False))
_FROM_BOX = re.compile(rf"\s+(?:from|in|on|of|out\s+of)\s+{_BOX}(?=\s|$)|^{_BOX}\s+(?:item\s+)?(?=\S)", re.IGNORECASE)
_IT = re.compile(r"(?:it|this|that|(?:this|that|the)(?: inbox)?(?: same)? (?:one|item|note|thing))")
_ORDINALS = {word: number for number, word in enumerate(
    ("first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"), 1)}
_NUMBER = re.compile(rf"(?:(?:the )?(?:item|number|note|no)? ?#? ?(?P<digits>\d{{1,2}})|(?:the )?(?P<word>last|{'|'.join(_ORDINALS)})(?: one| item| note| thing)?)")
_SEVERAL = re.compile(r"(?:(?:them |these |those )?all(?: .*)?|everything(?: .*)?|(?:my |the )?inbox|them|these|those|both(?: .*)?|#?\d+(?:(?: and| or)? #?\d+)+)")
_LINK = r"(?:on|until|till|to|for|by|at|in)"


@dataclass(frozen=True)
class _Box:
    items: list[InboxItem]
    focus: list[InboxItem]
    tasks: Sequence[Task]
    today: date


def inbox_reply(db: Database, message: str, focus: Focus | None, tasks: Sequence[Task], today: date) -> Found | None:
    """An answer or a card for an Inbox message; None when it is about something else."""
    said = _POLITE.sub("", message.replace("’", "'").strip()).strip()
    if _LIST.fullmatch(_normal(said)):
        return _listed(list_items(db, today=today).items, waiting_count(db))
    bare = re.sub(r"[\s,]*(?:\bplease|\bthanks)?[\s.!?]*$", "", said, flags=re.IGNORECASE)
    returned = _RETURN.match(bare)
    if returned is None or not re.search(r"\binbox\b", bare, re.IGNORECASE):
        saved = _save(said)
        if saved is not None:
            return saved
    mentioned = bool(re.search(r"\binbox\b", bare, re.IGNORECASE))
    asked = _FROM_BOX.sub("", bare).strip() if mentioned else bare
    change = _change(asked, returned if returned else None, today)
    if change is None:
        return None
    kind, words, tail, own = change
    items = list_items(db, today=today).items
    by_id = {item.id: item for item in items}
    box = _Box(items, [by_id[item_id] for item_id in focus.ids if item_id in by_id] if focus else [], tasks, today)
    return _prepare(db, box, kind, words, tail, own=own or mentioned, message=asked)


def _listed(items: list[InboxItem], lists: int) -> Found:
    active = [item for item in items if item.status in _ACTIVE]
    aside = sum(item.status in _SET_ASIDE for item in items)
    more = f" {_items(aside)} {'is' if aside == 1 else 'are'} set aside." if aside else ""
    if lists:
        more += f" {lists} {'list' if lists == 1 else 'lists'} from ChatGPT or Claude {'is' if lists == 1 else 'are'} waiting there for you to add or dismiss."
    shown = active[:MAX_FOCUS]
    if not shown:
        nothing = "Your Inbox has no open notes." if lists else "There is nothing open in your Inbox."
        return Found(f"{nothing}{more} Say “save … to my inbox” to add a note.", sources=_records([]))
    first = "" if len(active) == len(shown) else f" Here are the newest {len(shown)}."
    return Found(f"Your Inbox has {_items(len(active))}.{first}{more}\n{_numbered(shown)}\n"
                 "Say “make 1 a task”, “bring 1 back Friday” or “dismiss 1”.",
                 focus=_focus(shown), sources=_records(shown))


def _save(said: str) -> Found | None:
    found = _SAVE_HEAD.match(said) or _SAVE_TEXT_LAST.match(said)
    if found is None:
        found = _SAVE_TEXT_FIRST.match(said)
        if found is None or re.match(r"(?:(?:a|an|the|my|new|another)\s+)*(?:sub)?tasks?\b", found["text"], re.IGNORECASE):
            return None
        if found["to"].casefold() in ("in", "on") and not found["own"]:
            return None  # "add milk in Inbox" names the project.
    text = _unwrapped(found["text"])
    if not text or re.fullmatch(_NOTHING, text, re.IGNORECASE):
        return Found("What should I save? Say it in one message, such as “save call the library to my inbox”.", "unsupported")
    return ready(proposal("inbox_save", {"text": text}, save_summary(text)))


def _change(said: str, returned: re.Match | None, today: date) -> tuple[str, str, str, bool] | None:
    """The change, the words for its item, any words after it, and whether only the Inbox uses this wording."""
    if returned:
        return "inbox_reopen", _FROM_BOX.sub("", returned["x"]), "", False
    for number, pattern in enumerate(_MAKE):
        found = pattern.match(said)
        if found and _normal(found["x"]) not in ("me", "us", "sure"):
            return "inbox_task", found["x"], "" if number == 1 else found["tail"], False
    for pattern in _BACK:
        found = pattern.match(said)
        if found:
            tail = found.groupdict().get("tail")
            words, day = (found["x"], tail) if tail is not None else _split_day(found["x"], today)
            return "inbox_defer", words, day or "", False
    found = _LATER.match(said)
    if found:
        words, day = _split_day(found["x"], today)
        return "inbox_defer", words, day or "?", False
    for pattern, kind, own in _SIMPLE:
        found = pattern.match(said)
        if found:
            return kind, found["x"], "", own
    return None


def _split_day(words: str, today: date) -> tuple[str, str]:
    """"it until friday" as the item's words and the day's words."""
    found = find_day(words, today)
    if found is not None:
        at = words.casefold().rfind(found[0].casefold())
        if at > 0:
            return re.sub(rf"(?:\s+{_LINK})+\s*$", "", words[:at], flags=re.IGNORECASE).strip(), words[at:]
    linked = re.match(r"^(?P<x>.+?)\s+(?:until|till|for(?=\s+(?:a|\d+)\s+(?:day|week)))\s+(?P<day>.+)$", words, re.IGNORECASE)
    return (linked["x"], linked["day"]) if linked else (words, "")


def _prepare(db: Database, box: _Box, kind: str, words: str, tail: str, *, own: bool, message: str) -> Found | None:
    item = _which(box, kind, words, own)
    if item is None or isinstance(item, Found):
        return item
    values: dict[str, Any] = {}
    if kind == "inbox_defer":
        if not tail.strip() and item.status in _SET_ASIDE:
            kind = "inbox_reopen"
        else:
            day = _day(tail, box.today)
            if day is None:
                return Found(f"Which day should {_quote(item.text)} come back? Say “bring it back Friday”.", "unsupported", focus=_focus([item]))
            values = {"until": day.isoformat()}
    if kind == "inbox_task":
        read = _task_details(db, tail, box.today)
        if isinstance(read, str):
            return Found(read, "unsupported", focus=_focus([item]))
        title = read.pop("title", None) or " ".join(item.text.split())
        if len(title) > 200:
            return Found("That note is too long for a task title. Say “make it a task called …” with a shorter title.", "unsupported", focus=_focus([item]))
        values = {"title": title, **read}
    try:
        preview_decision(db, item.id, item.revision, DECISIONS[kind], today=box.today, **values)
    except InvalidInput as exc:
        return Found(f"I can't prepare that change: {exc.message}", "blocked", focus=_focus([item]))
    summary = decision_summary(kind, item.text, values, task_place(db, values.get("project_id")))
    return ready(proposal(kind, {"item_id": item.id, **values}, summary, items={item.id: item.revision}), _focus([item]))


def _which(box: _Box, kind: str, words: str, own: bool) -> InboxItem | Found | None:
    """The one item the words mean, a question about it, or None when they may mean something else."""
    said = _normal(words.replace("#", " # ").replace("# ", "#"))
    if (box.focus or own) and _SEVERAL.fullmatch(said):
        shown = box.focus or [item for item in box.items if item.status in _ACTIVE][:MAX_FOCUS]
        return Found("I can change one Inbox item at a time. Say it with one number, such as “dismiss 1”." + (f"\n{_numbered(shown)}" if shown else ""),
                     "unsupported", focus=_focus(shown) if shown else None)
    number = _NUMBER.fullmatch(said)
    if number and (box.focus or own):
        if not box.focus:
            return Found("Ask “what's in my inbox?” first, then use the numbers it shows.", "unsupported")
        place = len(box.focus) if number["word"] == "last" else int(number["digits"] or _ORDINALS[number["word"]])
        if 1 <= place <= len(box.focus):
            return box.focus[place - 1]
        return Found(f"There is no item {place} in the list above. Nothing was changed.", "unsupported", focus=_focus(box.focus))
    if _IT.fullmatch(said):
        if len(box.focus) == 1:
            return box.focus[0]
        if box.focus:
            return Found(f"Which one? Use its number.\n{_numbered(box.focus)}", "unsupported", focus=_focus(box.focus))
        return Found("Which Inbox item? Ask “what's in my inbox?” to see them.", "unsupported") if own else None
    wanted = re.sub(r"^(?:the|my|that|this)\s+(?=\S)|\s+(?:item|note)$", "", words.strip(), flags=re.IGNORECASE)
    if not own and kind != "inbox_task" and match_names(list(box.tasks), wanted, lambda task: task.title)[0]:
        return None  # The same words can change a task, and one has this name.
    active, aside = ([item for item in box.items if item.status in group] for group in (_ACTIVE, _SET_ASIDE))
    groups = (aside, active) if kind == "inbox_reopen" else (active, aside)
    close: list[InboxItem] = []
    for group in groups:
        for name in dict.fromkeys((words.strip(), wanted)):
            found, certain = match_names(group, name, lambda item: item.text)
            if found and certain:
                if len(found) == 1:
                    return found[0]
                shown = found[:MAX_FOCUS]
                return Found(f"More than one Inbox item matches {_quote(wanted)}. Say it again with a number, such as “dismiss 1”.\n{_numbered(shown)}",
                             "unsupported", focus=_focus(shown))
            close = close or found
    if not own:
        return None
    shown = close[:MAX_FOCUS]
    if shown:
        return Found(f"There is no Inbox item called {_quote(wanted)}. The closest:\n{_numbered(shown)}\nSay it again with a number.", "unsupported", focus=_focus(shown))
    return Found(f"There is no Inbox item called {_quote(wanted)}. Ask “what's in my inbox?” to see them.", "unsupported")


def _task_details(db: Database, tail: str, today: date) -> dict[str, Any] | str:
    """Title, project and days stated after "a task"; a sentence for the user when any word is left over."""
    details: dict[str, Any] = {}
    rest = f" {tail.strip()}"
    due = re.search(r"\s(?:and\s+)?(?:is\s+)?due\s+(?P<day>.+?)(?=\s+(?:for|planned|and\s+plan|plan|in|called|named)\b|$)", rest, re.IGNORECASE)
    if due:
        day = _day(due["day"], today)
        if day is None:
            return f"I couldn't read the due day {_quote(due['day'])}. Use a day such as Friday or 2026-12-30."
        details["deadline"] = day.isoformat()
        rest = rest[:due.start()] + rest[due.end():]
    planned = re.search(r"\s(?:and\s+)?(?:(?:planned|plan(?:\s+it)?|scheduled?(?:\s+it)?)\s+)?(?:for|on)\s+(?P<day>.+)$", rest, re.IGNORECASE)
    alone = parse_day(rest, today) if rest.strip() else None
    if planned and (day := _day(planned["day"], today)):
        details["planned_date"] = day.isoformat()
        rest = rest[:planned.start()]
    elif alone:
        details["planned_date"], rest = alone.isoformat(), ""
    projects = without_finished_namesakes(list_projects(db))
    for place in re.finditer(r"\s(?:in|under)\s+(?:the\s+)?(?P<name>.+?)(?:\s+project)?$", rest, re.IGNORECASE):
        found, certain = match_names(projects, place["name"], lambda project: project.name)
        if len(found) == 1 and certain:
            details["project_id"], rest = found[0].id, rest[:place.start()]
    called = re.fullmatch(r"\s+(?:called|named|titled)\s+(?P<title>.+)", rest, re.IGNORECASE | re.DOTALL)
    if called:
        details["title"], rest = _unwrapped(called["title"]), ""
    if rest.strip():
        return f"I couldn't use {_quote(rest.strip())}. Say it like “make it a task called Essay plan due Friday”. Nothing was changed."
    return details


def _day(words: str, today: date) -> date | None:
    return parse_day(re.sub(rf"^(?:\s*{_LINK}\b)+", "", words, flags=re.IGNORECASE).strip(), today)


def _unwrapped(text: str) -> str:
    text = text.strip()
    pairs = {'"': '"', "“": "”", "'": "'", "‘": "'"}
    if len(text) > 2 and pairs.get(text[0]) == text[-1] and text[0] not in text[1:-1]:
        text = text[1:-1].strip()
    return text


def _items(count: int) -> str:
    return f"{count} item{'' if count == 1 else 's'}"


def _numbered(items: list[InboxItem]) -> str:
    return "\n".join(f"{number}. {_short(item.text)}" for number, item in enumerate(items, 1))


def _short(text: str) -> str:
    text = " ".join(text.split())
    return text if len(text) <= 160 else f"{text[:159]}…"


def _focus(items: list[InboxItem]) -> Focus:
    return Focus(area="inbox", ids=[item.id for item in items])


def _records(items: list[InboxItem]) -> list[dict[str, Any]]:
    lines = [{"id": item.id, "title": _short(item.text), "detail": "Opportunity" if item.status == "opportunity" else "Open"} for item in items]
    return [{"tool": "list_inbox", "arguments": {}, "data": {"lines": lines, "empty": "Nothing open."}}]
