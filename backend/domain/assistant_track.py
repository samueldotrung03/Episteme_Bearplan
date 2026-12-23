"""What the Track page shows, answered from the user's own words without a model.

The countdown comes from the timer service. A task that is only picked on the page
is known to the page alone, so the browser sends its ID and it is looked up again here.
"""
from __future__ import annotations

from datetime import datetime
import re
from typing import Any

from backend.domain.assistant_answers import Direct, _quote, duration
from backend.domain.calendar import application_today
from backend.domain.request_words import _normal
from backend.domain.tasks import list_tasks
from backend.domain.timer import TimerService, TimerSession
from backend.storage.db import Database

_NOW = r"(?: (?:right now|now|currently|at the moment|rn|please))*"
_AM_I = r"(?: am i| are we| i m| i am)(?: currently| now| actively| still)*"
_TRACKING = r"(?:tracking|timing|working on|focusing on|focused on)"
_CLOCK = r"(?:the |my |a )?(?:timer|countdown)"
_CURRENT = tuple(re.compile(pattern + _NOW) for pattern in (
    rf"(?:what|which)(?: one| thing| (?:sub)?task)?{_AM_I} {_TRACKING}",
    rf"what{_AM_I} doing (?:right now|at the moment)",
    rf"(?:what|which)(?: one| (?:sub)?task)?(?: is| s) {_CLOCK} (?:on|for|running|running on|running for|tracking)",
    r"(?:what|which)(?: (?:sub)?task)?(?: is| s)(?: currently)? (?:running|active|being tracked|selected|picked)",
    r"(?:what(?: is| s) )(?:my |the )(?:current|active) (?:task|countdown|timer)",
    r"(?:am i|are we)(?: currently| still)? (?:tracking|timing)(?: anything| something| a task| any task)?",
    r"is (?:anything|something|a task|any task)(?: currently)? (?:running|being tracked|active)",
    r"(?:what|which)(?: task)?(?: is| s) (?:on|in) track(?:ing)?",
))
_PAGE = re.compile(r"\b(?:track|tracking|timer) (?:page|screen|tab|view)\b")
_ASKS = re.compile(r"(?:please )?(?:what|which|is|are|(?:can|do) you (?:see|know|tell)|tell me|show me|how much|how long)\b")
_NOT_ABOUT_NOW = re.compile(r"\b(?:should|can|could|do|did|does) i\b|\b(?:start|stop|pause|resume|finish|begin|open|add|put|move|mark|change|yesterday|week|last|next)\b")
_LAST = re.compile(
    rf"(?:what|which)(?: task| thing)? (?:did i|was i) (?:last (?:track|tracking|time|timing|work on)|(?:track|tracking|time|timing|work on) last)"
    r"|what(?: is| s| was) (?:the |my )?last (?:task|thing|one)(?: that)?(?: i)? (?:tracked|timed|worked on|focused on)"
    r"|(?:the )?last (?:task|thing) i (?:tracked|timed)")
_TREE = re.compile(r"(?:what|which)(?: kind of| type of)? tree(?: am i| are we| is| s)(?: currently)? (?:growing|being grown)" + _NOW)


def track_answer(db: Database, timer: TimerService | None, message: str, selected: str | None) -> Direct | None:
    """The answer to a question about the Track page, or None when it asks something else."""
    said = _normal(message)
    current = any(pattern.fullmatch(said) for pattern in _CURRENT) or bool(
        _PAGE.search(said) and _ASKS.match(said) and not _NOT_ABOUT_NOW.search(said))
    last, tree = bool(_LAST.fullmatch(said)), bool(_TREE.fullmatch(said))
    if timer is None or not (current or last or tree):
        return None
    view = timer.get()
    active, previous = view.active_session, view.last_session
    if tree:
        if active is None or active.tree is None:
            return Direct("No tree is growing, because no countdown is running.", _records(active), ())
        return Direct(f"A {active.tree.species.replace('_', ' ')} for {_quote(active.task_title)}. It is a {active.tree.stage} so far.",
                      _records(active), (active.task_id,))
    if last:
        if previous is None:
            return Direct("There are no saved countdowns yet.", _records(None), ())
        return Direct(f"The last task you tracked was {_named(previous)}, finished {_finished(previous)}.", _records(previous), (previous.task_id,))
    if active is not None:
        return Direct(_countdown(active), _records(active), (active.task_id,))
    picked = next((task for task in list_tasks(db) if task.id == selected and not task.completed and not task.subtask_count), None)
    if picked is not None:
        return Direct(f"{_quote(picked.title)} is picked on the Track page, but its countdown has not started. "
                      "Say “start it for 25 minutes” to begin.", _records(None, picked.title), (picked.id,))
    ended = f" The last task was {_named(previous)}, finished {_finished(previous)}." if previous else ""
    return Direct(f"Nothing is being tracked right now.{ended}", _records(previous), ())


def _countdown(session: TimerSession) -> str:
    name, left = _named(session), duration(round(session.remaining_seconds) * 1_000_000)
    length = f"{session.duration_minutes} min countdown"
    if session.state == "paused":
        return f"You're tracking {name}. It is paused with {left} left ({length})."
    if session.state == "needs_review":
        return (f"The Track page has {name}, but its countdown was interrupted and needs your review there. "
                f"{left} would be left if you resume it ({length}).")
    if session.remaining_seconds <= 0:
        return f"You're tracking {name}. Its {length} has reached zero; finish it in Track."
    return f"You're tracking {name}. {left} left ({length}, running)."


def _named(session: TimerSession) -> str:
    place = " / ".join(part for part in (session.project_name, session.parent_title) if part)
    return f"{_quote(session.task_title)}{f' ({place})' if place else ''}"


def _finished(session: TimerSession) -> str:
    if not session.finished_at:
        return "earlier"
    day = application_today(datetime.fromisoformat(session.finished_at.replace("Z", "+00:00")))[0]
    return "today" if day == application_today()[0] else f"on {day:%a} {day}"


def _records(session: TimerSession | None, picked: str | None = None) -> list[dict[str, Any]]:
    states = {"needs_review": "Needs review", "running": "Running", "paused": "Paused", "finished": "Finished"}
    lines = ([{"id": session.id, "title": session.task_title, "detail": f"{states[session.state]} · {session.duration_minutes} min countdown"}]
             if session else [{"id": "picked", "title": picked, "detail": "Picked on Track, not started"}] if picked else [])
    return [{"tool": "get_timer", "arguments": {}, "data": {"lines": lines, "empty": "No countdown."}}]
