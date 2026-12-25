"""Action library and sufficiency gate for assistant change requests.

The router agent only classifies a request and copies details the user stated.
This module decides, without a model, which tool an intent uses, what that tool
needs, and whether the gathered details are sufficient. Names are resolved to
exact records here; anything missing or ambiguous becomes a question or a choice
for the user, never a guess. Only a sufficient request reaches propose_action,
and only the user's Apply changes data.
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt

from backend.domain.assistant_actions import open_planned_days, propose_action
from backend.domain.errors import InvalidInput
from backend.domain.planning import list_placements
from backend.domain.projects import list_projects, without_finished_namesakes
# Day and name helpers are re-exported: other modules and tests import them from here.
from backend.domain.request_words import (  # noqa: F401
    STAND_IN, _MONTHS, _WEEKDAY_NAMES, _WEEKDAYS, _day_phrases, _day_words, _normal, _unquoted, day_question, find_day, find_time, has_stand_in, clock_time, clock_words, stated_time,
    is_pronoun, is_singular_reference, loose_matches, match_names, ordinal_choice, parse_day, parse_minutes, parse_shift, parse_week, resolve_day_reply, weekday_conflict,
    _COUNTS,
)
from backend.domain.tasks import MAX_TASK_LEVELS, NOTES_MAX_LENGTH, Task, list_tasks
from backend.domain.timer import TimerService
from backend.storage.db import Database

ActionIntent = Literal["create_task", "update_task", "assign_task_date", "complete_task",
                       "start_timer", "pause_timer", "resume_timer", "finish_timer", "carry_over_week", "remove_from_day"]
MAX_CLARIFICATION_ROUNDS = 4
MAX_CHOICES = 8


@dataclass(frozen=True)
class ActionSpec:
    tool: str
    description: str
    required: tuple[str, ...]
    optional: tuple[str, ...] = ()


# The library: each change intent, the one tool it may use and the information it needs.
LIBRARY: dict[str, ActionSpec] = {
    # date is the optional planned day, saved with the task as one change (A-02).
    "create_task": ActionSpec("create_task", "Create a task or subtask, optionally planned on a day", ("title",),
                              ("project", "parent", "date", "deadline", "estimate_minutes", "notes")),
    "update_task": ActionSpec("update_task", "Edit a task's title, notes, deadline or estimate", ("task", "change"),
                              ("title", "notes", "deadline", "estimate_minutes", "clear")),
    "assign_task_date": ActionSpec("assign_task_date", "Plan a task on a date, or move its planned day", ("task", "date")),
    # Read from the user's words by code, never by the router (assistant_changes.day_removal).
    "remove_from_day": ActionSpec("remove_from_day", "Take a task off a planned day; the task stays", ("task",), ("date",)),
    "complete_task": ActionSpec("complete_task", "Mark a task complete or reopen it", ("task",), ("complete",)),
    "start_timer": ActionSpec("start_timer", "Start a countdown on a task", ("task", "duration_minutes")),
    "pause_timer": ActionSpec("pause_timer", "Pause the running countdown", ()),
    "resume_timer": ActionSpec("resume_timer", "Resume the paused countdown", ()),
    "finish_timer": ActionSpec("finish_timer", "Stop and save the current countdown", ()),
    # Week defaults to the current one; "last week" or a stated date picks another.
    "carry_over_week": ActionSpec("carry_over_week", "Carry a closed week's unfinished work to the same weekday next week",
                                  (), ("date",)),
}

QUESTIONS = {
    "title": "What should the new task be called?",
    "task": "Which task do you mean? Give its title.",
    "change": "What should change: the title, notes, deadline or estimate?",
    "date": "Which date should it be planned on? For example 2026-11-03 or “next Tuesday”.",
    "duration_minutes": "How many minutes should the countdown run (1–180)?",
}
EditField = Literal["title", "notes", "deadline", "estimate_minutes"]
FIELD_QUESTIONS = {
    "title": "What should the new title be?",
    "notes": "What should the notes say?",
    "deadline": "What should the new deadline date be? For example “Friday” or 2026-11-03.",
    "estimate_minutes": "What should the estimate be? For example “45 minutes”.",
}


class Slots(BaseModel):
    """Details gathered so far. Text fields hold the user's own words until resolved."""
    model_config = ConfigDict(extra="forbid", strict=True)
    task: str | None = Field(default=None, max_length=200)
    task_id: str | None = Field(default=None, max_length=100)
    task_label: str | None = Field(default=None, max_length=400)
    project: str | None = Field(default=None, max_length=100)
    project_id: str | None = Field(default=None, max_length=100)
    parent: str | None = Field(default=None, max_length=200)
    parent_id: str | None = Field(default=None, max_length=100)
    title: str | None = Field(default=None, max_length=200)
    notes: str | None = Field(default=None, max_length=2000)
    # The user's own day words until resolved by parse_day, then YYYY-MM-DD.
    deadline: str | None = Field(default=None, max_length=40)
    date: str | None = Field(default=None, max_length=40)
    estimate_minutes: StrictInt | None = None
    duration_minutes: StrictInt | None = None
    complete: StrictBool | None = None
    # Set by code from the user's words, never by the router.
    clear: list[EditField] | None = Field(default=None, max_length=3)
    append_notes: StrictBool | None = None
    field: EditField | None = None  # The field being edited while its value is still missing.
    moving: StrictBool | None = None
    from_date: str | None = Field(default=None, max_length=40)
    start_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    # "by 3 days", kept until the task is known because it counts from that task's deadline.
    shift_days: StrictInt | None = Field(default=None, ge=-7000, le=7000)
    # The ambiguous day words just asked about, so "saturday" is read inside "next weekend".
    day_words: str | None = Field(default=None, max_length=40)
    # The tasks "it" could mean when that was asked. Once the chat moves on, "it" is asked about again.
    among: list[str] | None = Field(default=None, max_length=5)


# What the router may be told about a pending request.
ROUTER_HIDDEN = {"task_id", "project_id", "parent_id", "clear", "append_notes", "field", "moving", "from_date",
                 "shift_days", "day_words", "among", "start_time"}


class Pending(BaseModel):
    """Clarification state the browser returns verbatim; revalidated on every turn."""
    model_config = ConfigDict(extra="forbid", strict=True)
    intent: ActionIntent
    slots: Slots = Field(default_factory=Slots)
    round: StrictInt = Field(default=1, ge=1, le=MAX_CLARIFICATION_ROUNDS)


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    slot: Literal["task_id", "project_id", "parent_id"]
    value: str = Field(min_length=1, max_length=100)


def merge(pending: Pending | None, intent: ActionIntent, extracted: Slots) -> Pending:
    """Continue a pending request with newly stated details, or start a new one."""
    if pending is None or pending.intent != intent:
        return Pending(intent=intent, slots=extracted)
    values = pending.slots.model_dump()
    for name, value in extracted.model_dump(exclude_none=True).items():
        values[name] = value
        # A newly named record replaces the earlier resolution.
        if name in ("task", "project", "parent"):
            values[f"{name}_id"] = None
            if name == "task":
                values["task_label"] = values["among"] = None
    return Pending(intent=intent, slots=Slots(**values), round=min(pending.round + 1, MAX_CLARIFICATION_ROUNDS))


def apply_choice(pending: Pending, choice: Choice) -> Pending:
    values = pending.slots.model_dump()
    values[choice.slot] = choice.value
    if choice.slot == "task_id" and pending.intent != "create_task":
        # The chosen task is exact; a project named earlier only located it.
        values["project"] = values["project_id"] = values["among"] = None
        if values["task"] and is_pronoun(values["task"]):
            values["task"] = None  # Now chosen by the user, no longer the last task mentioned.
    return Pending(intent=pending.intent, slots=Slots(**values), round=pending.round)


# Which router details each intent may use. Anything else is ignored, so a
# value the model attached to the wrong action can never reach a tool.
ALLOWED = {
    "create_task": ("title", "project", "parent", "date", "deadline", "estimate_minutes", "notes"),
    # On existing-task actions a project only locates the task; it never moves it.
    "update_task": ("task", "project", "title", "notes", "deadline", "estimate_minutes"),
    "assign_task_date": ("task", "project", "date"),
    "remove_from_day": ("task", "project", "date"),
    "complete_task": ("task", "project", "complete"),
    "start_timer": ("task", "project", "duration_minutes"),
    # A task named with a countdown control only checks it is the countdown's task.
    "pause_timer": ("task",),
    "resume_timer": ("task",),
    "finish_timer": ("task",),
    "carry_over_week": ("date",),
    "question": ("task", "project", "date"),
}
TIMER_CONTROLS = ("pause_timer", "resume_timer", "finish_timer")
_RESUME_COMMAND = re.compile(r"^(?:please\s+)?(?:resume|unpause|un-pause)\b")
_REOPEN = re.compile(r"\b(re-?open|undo|unmark|uncheck|incomplete|unfinished|uncomplete|not\s+(yet\s+)?(done|complete|completed|finished))\b")
_COMPLETION_COMMAND = re.compile(r"^(?:please\s+)?mark\s+(?:as\s+)?(?:complete[d]?|done|finished)\b")
_NUMBER_WORDS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "half": 0.5}


EDIT_FIELDS = ("title", "notes", "deadline", "estimate_minutes")
EDIT_NAMES = {"title": "title", "notes": "notes", "deadline": "deadline", "estimate_minutes": "estimate"}
_POLITE = (r"^(?:(?:please|ok|okay|hey|and|now|also|so|then|but|yes|no|just|actually|great|cool|perfect|nice|sure|sorry|oh|alright|thanks|go ahead and|(?:can|could|would|will) (?:you|we)"
           r"|i want to|i d like to|i (?:need|want) you to|let s)\s+)*")
_PLAN_VERB = r"(?:plan|schedule|reschedule|move|push|shift|postpone|delay|bump|slide|bring|carry over|carry|put)"
_MOVE = re.compile(r"\b(?:mov(?:e|ing)|reschedul(?:e|ing)|push(?:ing)?|shift(?:ing)?|postpon(?:e|ing)|delay(?:ing)?|bump(?:ing)?|slid(?:e|ing)|bring\b.*\bforward|put off)\b")
_COMMAND = re.compile(_POLITE + rf"(?P<verb>{_PLAN_VERB}|complete|finish|mark|check off|tick off|cross off|reopen|start|begin|"
                      r"change|edit|update|modify|extend|rename|retitle)\s+(?P<rest>.+)")
_EXTEND = re.compile(_POLITE + r"extend\b")
_QUESTION_FORM = re.compile(
    r"^(?:(?:what|which|when|where|who|why|how)\b(?!\s+(?:about|if)\b)|(?:is|are|was|were|am)\b"
    r"|(?:did|do|does|have|has|had)\s+(?:i|we|my|the|any)\b)")
_ADVICE = re.compile(r"^(?:(?:so|ok|okay|hey|and|but|hmm)\s+)*(?:(?:should|shall|must)\s+(?:i|we)|(?:do|would)\s+you\s+(?:think|recommend|suggest)"
                     r"|(?:would|is)\s+it\s+(?:be\s+)?(?:\w+\s+)?(?:to|if))\s+(?P<rest>.*)$")
_DEADLINE = re.compile(r"\b(?:deadline|due(?:\s+(?:date|day))?)\b")
_ESTIMATE = re.compile(r"\b(?:estimate[ds]?|takes?|taking)\b", re.IGNORECASE)
_FIELD_WORDS = r"(?:deadline|due date|due day|due|notes?|(?:time )?estimate)"
_CLEAR = re.compile(_POLITE + rf"(?:remove|clear|delete|erase|drop|get rid of|cancel|take (?:off|away)|no|without)\s+(?:(?:the|my|its|all|any)\s+)*"
                    rf"(?P<fields>{_FIELD_WORDS}(?:\s+(?:and\s+)?(?:the\s+)?{_FIELD_WORDS})*)\b(?:\s+(?:from|on|of|for)\s+(?P<task>.+?))?(?:\s+please)?$")
_CLEAR_OWNED = re.compile(rf"{_POLITE}(?:remove|clear|delete|erase|drop)\s+(?P<task>.+?)\s+"
                          rf"(?:s\s+(?P<fields>{_FIELD_WORDS})|(?P<field>deadline|due date|due day|(?:time )?estimate))(?:\s+please)?$")
_ADD_NOTE = re.compile(r"\badd\b.*\bnotes?\b|\bnotes?\b.*\badd\b|\bappend\b|\bjot\b|\bwrite down\b")
_REPLACE_NOTE = re.compile(r"\b(?:change|replace|set|rewrite|overwrite|update|edit|make)\b.*\bnotes?\b")
_EDIT_WORDS = {
    "title": re.compile(r"\b(?:re-?name|retitle|title|call(?:ed)?|name|change|edit|update|correct|fix|make|should be)\b"),
    "notes": re.compile(r"\b(?:notes?|write|jot|append|comment|description|details?|add)\b"),
    "deadline": re.compile(r"\b(?:deadline|due|by|before|until|extend|extension|submit|hand|turn)\b"),
}

# What a change must be backed by. The router is a small model; without these
# words a wrong route would become a wrong card.
# Completion needs a command to mark it done, or a statement that it is done now.
_DONE_COMMAND = re.compile(_POLITE + r"(?:mark|complete|finish|re-?open|undo|un-?mark|un-?check|un-?tick|(?:check|tick|cross)\b.*\boff)\b")
_DONE_STATED = re.compile(r"\b(?:done|finished|completed|did|submitted|(?:turned|handed)\b.*\bin|wrapped up|over with|marked|(?:check|tick|cross)(?:ed)?\b.*\boff"
                          r"|(?:is|s|as) complete|complete(?:\s+(?:now|already|today|please))?$)\b")
_MARK_OTHER = re.compile(r"\bmark\b(?!.*\b(?:done|complete[d]?|finished|off|incomplete|unfinished)\b).*\b(?:as|for|with)\b")
_UNFINISHED = re.compile(
    r"\b(?:almost|nearly|half|halfway|partly|partially|mostly|practically|basically|barely|about to|close to|won\s?t|will|ll|would|should|shall|might|maybe"
    r"|must|needs?|(?:have|has|got|want|wants|trying|try|plan|planning|going) to|gotta|gonna|hope|hopefully|wish|remind|let s|in progress|if|unless|until|till"
    r"|once|when|soon|percent|(?:some|part|most) of|some|a (?:bit|little)|get(?:ting)?\b.*\bdone)\b|\d\s?%")
_NOT_DONE = re.compile(r"\b(?:(?:didn|haven|hasn|couldn|wasn|isn|can)\s*t|did not|have not|has not|could not|never|cannot"
                       r"|(?:need|needs|have|has|want|got|going|must|should|still)\s+to)\s+(?:\w+\s+){0,2}?(?:finish(?:ed)?|complete[d]?|done|do)\b")
# "mark essay done? not yet" and "finish essay later" take the command back.
_TAKEN_BACK = re.compile(r"\b(?:not(?:\s+(?:yet|really|now|quite|today))?|no|nope|nah|later(?:\s+on)?|wait|maybe|(?:just\s+)?kidding|never\s?mind|nvm|forget (?:it|that)|cancel(?: (?:it|that))?)$")
# "mark essay done except the intro"
_PARTLY = re.compile(r"\b(?:except|excluding|apart from|aside from|other than|besides|but not|all but|minus)\b")
_IN_PART = re.compile(r"\bpart of (?:the|my|this|that|it)\b")
_STATUS_WORD = re.compile(r"\b(?:done|complete[d]?|finished|off)\b")
_REOPEN_COMMAND = re.compile(r"\b(?:re-?open|undo|unmark|uncheck|untick|uncomplete)\b|\bmark\b.*\b(?:incomplete|unfinished|not (?:yet )?(?:done|complete|finished))\b")
_TIMER_WORDS = {
    "start_timer": re.compile(r"\b(?:start|begin|focus|timer|countdown|track(?:ing)?|pomodoro|work(?:ing)?|study(?:ing)?|session|time|run|set|do|go|kick off|get going)\b"),
    "pause_timer": re.compile(r"\b(?:pause|hold|break|stop|wait|freeze)\b"),
    "resume_timer": re.compile(r"\b(?:resume|unpause|un-pause|continue|keep going|restart|start|back|go on|carry on)\b"),
    "finish_timer": re.compile(r"\b(?:finish(?:ed)?|stop|end|save|done|complete[d]?|wrap)\b"),
}
_CARRY_WORDS = re.compile(r"\b(?:unfinished|incomplete|left\s?overs?|undone|remaining|carry\s?over|carry|roll over|everything|(?:the )?rest"
                          r"|(?:all|what)\b.*\b(?:tasks?|work|left))\b")
_TAKE_OFF = re.compile(_POLITE + r"(?:take|remove|pull|drop|get|clear|delete)\s+(?P<task>.+?)\s+off(?:\s+(?:of|from))?(?:\s+(?P<where>.+))?$")
_FROM_DAY = re.compile(_POLITE + r"(?:take|remove|pull|drop|clear|delete)\s+(?P<task>.+?)\s+(?:from|out of)\s+(?P<where>.+)$")
_PLAN_PLACE = re.compile(r"(?:my |the |this )*(?:plan|planner|schedule|calendar|agenda|day|week|list)")
_DELETE = re.compile(_POLITE + r"(?:delete|remove|erase|trash|get rid of)\b")
_NEW_PROJECT = re.compile(_POLITE + r"(?:create|make|add|start)\s+(?:(?:a|an|another|the)\s+)?(?:new\s+)?project(?:\s+(?:called|named|titled|for)\b|$)")
_TO_PLACE = re.compile(r"\b(?:to|into|under)\s+(?:the\s+|my\s+)?(?:project\s+)?(?P<place>.+?)(?:\s+project)?$")

# A countdown control names the countdown; without these words "finish X" is about the task X.
_INSTEAD = re.compile(r"\binstead\b")
_COUNTDOWN_WORDS = re.compile(r"\b(?:timer|countdown|session|pomodoro|clock)\b")
_STOP_COUNTDOWN = re.compile(_POLITE + r"(?:finish|stop|end|save|complete|done with)\s+(?:(?:the|my|this|current)\s+)*(?:timer|countdown|session)\b")
_FINISH_WORD = re.compile(r"\b(?:done|finish(?:ed)?|complete[d]?)\b")
_ASKS_BACK = re.compile(r"\b(?:am|are|have|did)\s+(?:i|we)\b")  # "so am I done": a question even without its mark.
_DENIED = re.compile(r"\b(?:not|never|(?:did|have|has|is|was)n)\b")
_BARE_FINISH = re.compile(r"(?:(?:i|we|ve|have|m|am|just|ok|okay|yes|yeah|yep|so|and|now|already|all|it|this|that|s|is|the|my|with|for|today|please|thanks"
                          r"|task|work|working|end|stop|save|close|done|finish(?:ed)?|complete[d]?)\s*\b)+")
_FINISHED_TASK = re.compile(
    r"^(?:(?:please|ok|okay|so|and|i|we|ve|have|m|am|just|all|already|now)\s+)*(?:finish(?:ed)?|complete[d]?|done)\s+(?:(?:with|up|off)\s+)?"
    r"(?P<task>.+?)(?:\s+(?:now|already|today|please))?$"
    r"|^(?P<subject>.+?)(?:\s+(?:is|s))?(?:\s+all)?\s+(?:done|finished|complete[d]?)$")
_SKIP = re.compile(_POLITE + r"skip\s+(?!.*\bto\b).+$")
_WILL_NOT_DO = re.compile(r"^(?:sorry\s+|today\s+)?(?:i|we)\s+(?:won\s?t|will not|can\s?t|cannot|(?:am\s+|m\s+)?not going to|don\s?t want to)\s+"
                          r"(?:be able to\s+)?(?:do|finish|get to|work on)\s+(?!.*\b(?:move|plan|reschedule|push)\b).+$")
_MANY = (r"\s+(?:(?:off|over|back|them|these|those|of|my|the)\s+)*"
         r"(?:everything|all(?!\s+day\b)|every(?!\s+\w*day\b)|each|(?:\w+\s+){0,2}tasks)\b")
_COMPLETE_MANY = re.compile(_POLITE + r"(?:mark|complete|finish|(?:check|tick|cross)(?=.*\boff\b)|reopen|uncheck)" + _MANY)
_PLAN_MANY = re.compile(_POLITE + r"(?!bring\b(?!.*\bforward\b))" + _PLAN_VERB + _MANY)

CANNOT = {
    "many": "I need each task by name. Name up to five and I can prepare those changes together.",
    "together": "I can change one task at a time. Send each change in its own message.",
    "negated": "OK, nothing was changed.",
    "take_off": "I couldn't tell which task to take off a day. Name one, for example “Take TASK off Friday”. Nothing was changed.",
    "delete": "I can't delete anything from chat. Subtasks can be removed in Projects. To take a task off a day, say “Take TASK off Friday”.",
    "new_project": "To create a project, say “Create a project called NAME”. To rename one, use Projects.",
    "move_project": "I can't move a task to another project from chat. You can add it again in the right project.",
}


def _without(message: str, *texts: str | None) -> str:
    """The message without the named title, whose own words are never commands or days."""
    for text in texts:
        if text and text.strip():
            message = re.sub(rf"(?<!\w){re.escape(text.strip())}(?!\w)", " ", message, flags=re.IGNORECASE)
    return message


_VERBS = (_PLAN_VERB[3:-1] + r"|complete|finish|mark|check|tick|cross|reopen|start|begin|change|edit|update|modify|extend|rename|add|create"
          r"|make|set|do|pause|resume|stop|remove|clear|delete|touch|save|end")
# "rename it to Essay and mark it done": a command or a report after the new title, not part of it.
_SECOND_CHANGE = re.compile(
    rf"(?:[,;.&+–—]|\s-\s|\b(?:and|then|also|plus)\b)\s*(?:(?:and|then|also|please|now|just)\s+)*"
    rf"(?:(?:{_VERBS})\s+(?:(?:to|on|for|as|off|by|until)\b|.*\b(?:it|its|that|this|them|{_FIELD_WORDS}|done|complete[d]?)\b)"
    rf"|(?:i|we)\b.*\b(?:finished|did|done|completed|submitted)\b|(?:it|that|this)(?:['’]?s|\s+is|\s+was)\b|its\s+{_FIELD_WORDS}\b)", re.IGNORECASE)
_NEGATED = re.compile(rf"\b(?:don\s?t|do not|never|no need to|shouldn\s?t|should not|must not|mustn\s?t|not to)"
                      rf"(?:\s+(?:you|want|need|have|to|me|ever|please|just|actually|even))*\s+(?:{_VERBS})\b|\s(?:don\s?t|do not)$")
_UNABLE = re.compile(rf"\b(?:can\s?t|cannot|can not|won\s?t|will not|didn\s?t|did not|haven\s?t|have not|couldn\s?t|not going to)"
                     rf"\s+(?:be able to\s+)?(?:{_VERBS}|planned|moved|started|added|scheduled)\b")
_PAST_CHANGE = re.compile(r"\b(?:moved|pushed|postponed|delayed|rescheduled|shifted|changed|extended|bumped|planned|scheduled|added|assigned|cancell?ed"
                          r"|finished|completed|submitted|started|paused|marked|did|said|says|told|asked|wants)\b")
_REPORT_FILLER = frozenset("so ok okay well just already finally all now is are was were be been has have had ve s m the my a an it this that and also hey "
                           "please yes task almost nearly half partly mostly not".split())
_BY_ME = re.compile(r"^(?:(?:so|ok|okay|well|hey|and|yes|yay|now|just)\s+)*(?:i|we)\s+(?:(?:ve|have|just|already|finally|now|also)\s+)*"
                    r"(?:finished|completed|did|submitted|started|turned|handed|wrapped|m done|am done|are done|re done)\b")


def _instructions(message: str, tasks: list[Task], *texts: str | None) -> str:
    """The user's instructions alone: quoted text, note text, new titles and existing titles are set aside."""
    noted = _NOTE_TEXT.search(message)
    if noted:
        message = message[:noted.start("text" if noted["text"] else "said")]
    called = _CALLED.search(message)
    rest = _without(re.sub(r"\"[^\"]*\"|“[^”]*”", " ", message), called.group(1) if called else None, *texts)
    return _normal(_without(rest, *sorted((task.title for task in tasks if len(task.title.split()) > 1), key=len, reverse=True)))


def is_negated(message: str, tasks: list[Task]) -> bool:
    """"don't move essay to friday". "I can't finish essay today, move it" still carries a command."""
    said = _instructions(message, tasks)
    if _NEGATED.search(said):
        return True
    unable = _UNABLE.search(said)
    # Unfinished work and days off have their own replies.
    return bool(unable) and not re.search(rf"\b(?:{_VERBS})\b", said[unable.end():]) and not (
        _NOT_DONE.search(said) or _WILL_NOT_DO.match(said))


def is_report(message: str, tasks: list[Task], task: str | None = None) -> bool:
    """"my prof moved the essay to friday": someone else did something; nobody asked for a change."""
    said = _instructions(message, tasks, task)
    if re.match(_POLITE + rf"(?:{_VERBS})\b", said):
        return False
    found = _PAST_CHANGE.search(said)
    before = said[:found.start()].split() if found else []
    titles = {word for item in tasks for word in _normal(item.title).split()}
    return not {"i", "we", "you"} & set(before) and any(word not in _REPORT_FILLER and word not in titles for word in before)


def _clearing(said: str) -> tuple[str | None, list[str]] | None:
    """The task and the fields in "remove the deadline from lab report" or "no deadline for reading"."""
    found = _CLEAR.search(said) or _CLEAR_OWNED.search(said)
    if not found:
        return None
    return found["task"], _field_names(found["fields"] or found["field"])


# ------------------------------------------------------------------ which day is meant

_NOT_CHOSEN = re.compile(r"\b(?:not|except|besides|instead of|than|since|before|after)\s+(?:on\s+|for\s+|by\s+)?$", re.IGNORECASE)
_LEAVING = re.compile(r"\bfrom\s+(?:on\s+)?$", re.IGNORECASE)
_TARGET = re.compile(r"\b(?:to|onto|until|till)\s+$", re.IGNORECASE)


@dataclass(frozen=True)
class Days:
    """Every day named in some text, after grammar settled what it can."""
    named: tuple[str, ...] = ()  # Still possible, one entry per different day.
    source: str | None = None  # The day a move leaves.
    mentioned: bool = False

    @property
    def one(self) -> str | None:
        return self.named[0] if len(self.named) == 1 else None


def stated_days(message: str, today: date, *, moving: bool = False) -> Days:
    """"from X to Y" means Y and "X, not Y" means X; any other pair of days stays open."""
    text = _unquoted(message)
    spans = [span for span in _day_phrases(text) if not re.match(r"\s*(?:every|each)\b", text[slice(*span)], re.IGNORECASE)]
    named: dict[Any, tuple[str, int]] = {}
    sources: list[str] = []
    for start, end in spans:
        words, before = message[start:end].strip(), text[:start]
        if _NOT_CHOSEN.search(before) and not (words[0].isdigit() and re.match(r"\d[\d:]*\s*[ap]\.?m", words, re.IGNORECASE)):
            continue
        if moving and _LEAVING.search(before):
            sources.append(words)
            continue
        named.setdefault(parse_day(words, today, past=True) or _normal(words), (words, start))
        other = re.match(r"\s+or\s+(?:on\s+)?((?:the\s+)?\w+)", text[end:], re.IGNORECASE)
        if other and not any(end <= begin <= end + other.end() for begin, _ in spans):
            named.setdefault(_normal(other[1]), (other[1], end))  # "the 5th or 6th"
    left = list(named.values())
    if moving and len(left) > 1 and _TARGET.search(text[:left[-1][1]]) and not any(_TARGET.search(text[:start]) for _, start in left[:-1]):
        sources += [words for words, _ in left[:-1]]
        left = left[-1:]
    return Days(tuple(words for words, _ in left), sources[0] if len(sources) == 1 else None, bool(spans))


def _which_day(days: Days, today: date) -> str:
    if not days.named:
        return "Which day do you mean? Name the day itself, for example “Friday”."
    shown = [_shown(day) if (day := parse_day(words, today, past=True)) else f"“{words}”" for words in days.named]
    return f"You named more than one day: {', '.join(shown[:-1])} or {shown[-1]}. Which one do you mean?"


def named_task(message: str, tasks: list[Task], *, exact: bool = False) -> str | None:
    """The user's words after a command verb that certainly name an existing task.

    "plan groceries in 3 days" names Groceries once the day words are set aside.
    """
    found = _COMMAND.match(_normal(message))
    if not found:
        return None
    rest = found["rest"]
    parts = [rest, *(rest[:cut.start()] for cut in reversed(list(re.finditer(
        r"\s+(?:on|for|to|in|until|till|from|at|by|as|due|deadline|s\s+deadline|under|this|next|last|today|tonight|tomorrow|yesterday|done|complete[d]?|forward|off|back)\b", rest))))]
    without_day = re.sub(rf"\s+(?:{'|'.join(sorted(_WEEKDAYS, key=len, reverse=True))}|tmrw?|tmw)$", "", rest)
    for part in (*parts, without_day):
        words = re.sub(r"^(?:(?:the|my|task|a|off|back|forward|(?:deadline|due date)\s+(?:for|of|on))\s+)+", "", part.strip())
        if len(words) < 2 or is_pronoun(words) or _GENERIC.fullmatch(words):
            continue
        matches, certain = match_names(tasks, words, lambda task: task.title)
        if matches and certain and (not exact or any(_normal(task.title) == words for task in matches)):
            return words
    return None


_GENERIC = re.compile(r"(?:(?:my|the|this|next|last|whole|all|some|of|unfinished|week|weeks|day|days|work|tasks?|stuff|things?|everything|today|"
                      r"tomorrow|yesterday|tonight|weekend|month|time|rest|s|" + "|".join(_WEEKDAYS) + r")(?:\s+|$))+")


def asks_a_question(message: str) -> bool:
    said = _normal(message)
    if _QUESTION_FORM.match(said) or _ADVICE.match(said):
        return True
    noted = _NOTE_TEXT.search(message)
    if noted and _ADD_NOTE.search(_normal(message[:noted.start("text" if noted["text"] else "said")])):
        return False  # The question mark in "add a note to essay: ask Ana?" belongs to the note.
    return message.rstrip().endswith("?") and not re.match(r"(?:please\s+)?(?:can|could|would|will)\s+(?:you|we)\b", said)


def says_finished(message: str) -> bool:
    """Work is finished, and nothing says whether that means the task or only its countdown."""
    said = _normal(message)
    return bool(_FINISH_WORD.search(said)) and not (_COUNTDOWN_WORDS.search(said) or _DENIED.search(said) or asks_a_question(message) or _QUESTION_FORM.match(said) or _ASKS_BACK.search(said))


def bare_finish(message: str) -> bool:
    """Only "I just finished, end it" and the like: no task, day or countdown is named."""
    return says_finished(message) and bool(_BARE_FINISH.fullmatch(_normal(message)))


def _finished_words(message: str) -> str | None:
    """The words "just finished X" or "X is done" says are finished; None when a countdown is mentioned."""
    said = _normal(message)
    found = None if _COUNTDOWN_WORDS.search(said) else _FINISHED_TASK.match(said)
    # "finished groceries on friday" names Groceries.
    return re.sub(rf"\s+(?:(?:on|last|this)\s+)*(?:{'|'.join(_WEEKDAYS)}|yesterday|today)$", "", found["task"] or found["subject"]) if found else None


def cannot_do(message: str, tasks: list[Task], today: date) -> str | None:
    """Clear requests chat has no change for, whatever the router would call them.

    Measured Dec 22: "mark all history tasks complete" searched for a task called "History".
    """
    said = _normal(message)
    if asks_a_question(message) or any(_QUESTION_FORM.match(_normal(part)) for part in re.split(r"[,.;!?]\s+", message)):
        return None
    dated = find_day(message, today, past=True) or parse_week(message, today) or day_question(message, today)
    if _SKIP.match(said) or (dated and _WILL_NOT_DO.match(said)):
        return CANNOT["take_off"]
    # Moving a week's unfinished work is one supported change.
    if (_COMPLETE_MANY.match(said) or (_PLAN_MANY.match(said) and "week" not in said)) and not named_task(message, tasks):
        return CANNOT["many"]
    # "add milk and mark essay done"
    if re.match(_POLITE + r"(?:add|create)\b", said) and not re.search(rf"\b{_FIELD_WORDS}\b", said) and any(
            named_task(part, tasks, exact=True) for part in re.split(r"[,;&]|\b(?:and|then)\b", _unquoted(message), flags=re.IGNORECASE)[1:]):
        return CANNOT["together"]
    return None


_CREATION = re.compile(r"\b(?:add|create|new|remind me|put|called|named|titled)\b")
_WORK_ON = re.compile(r"^(?:(?:i|we|ve|need|have|got|gotta|want|to|do|work on|make|finish|complete|get|the|my|please)\s+)+|(?:\s+(?:on|for|please|done))+$")


def existing_work(message: str, title: str | None, tasks: list[Task], today: date, intent: str = "create_task") -> tuple[str, Slots] | None:
    """The change meant by "do groceries tonight" when Groceries exists; None keeps the router's intent.

    Measured Dec 22: the router filed this and "make reading due friday" as create_task.
    "Finish the draft by friday" sets a deadline, whichever intent the router chose.
    """
    command = _COMMAND.match(_normal(message))
    if _CREATION.search(_normal(message)) or (command and re.fullmatch(_PLAN_VERB, command["verb"])):
        return None
    rest, deadline = message, None
    for pattern in (_DUE, _BY):
        due = pattern.search(rest)
        if due and stated_days(due["when"], today).one:
            rest, deadline = rest[:due.start()] + " " + rest[due.end():], stated_days(due["when"], today).one
            break
    days = stated_days(rest, today)
    if not deadline and (intent != "create_task" or not days.mentioned):
        return None
    for words in days.named:
        rest = _without(rest, words)
    open_titles = {_normal(task.title) for task in tasks if not task.completed}
    for text in (rest, title or ""):
        words = _WORK_ON.sub("", _normal(text))
        if words in open_titles:
            if days.mentioned:
                return "assign_task_date", Slots(task=words[:200], date=days.one[:40] if days.one else None)
            return "update_task", Slots(task=words[:200], deadline=deadline[:40])
    return None


def correct_intent(intent: str, message: str, tasks: list[Task] | None = None, today: date | None = None) -> str:
    """Code check on the router: "Resume Test #1" resumes, never starts a new countdown.

    Measured Nov 11 (G-06 user testing): the router filed "Resume the test #1" as
    start_timer, which then asked for minutes. Measured Dec 22: "plan groceries"
    was filed as a question, and "push groceries to next week" as carry_over_week.
    """
    said = _normal(message)
    if intent in ("start_timer", "unsupported") and _RESUME_COMMAND.search(said):
        return "resume_timer"
    if intent == "multiple":
        return intent
    if asks_a_question(message):
        return "question" if intent in LIBRARY and _QUESTION_FORM.match(said) else intent
    tasks = tasks or []
    today = today or date.today()
    if _clearing(said) or re.match(_POLITE + r"(?:rename|retitle)\b(?!.*\bproject\b)", said):
        return "update_task"
    if intent in ("start_timer", "update_task", "assign_task_date", "create_task", "other", "question", "unsupported") and _AT_TIME.match(said) and (
            named_task(message, tasks) or _mentioned_title(message, tasks)) and not re.search(rf"\b{_FIELD_WORDS}\b", said) and not _COUNTDOWN_WORDS.search(said):
        outside = _without(message, _mentioned_title(message, tasks))
        clock = plan_time(outside)
        if clock and parse_minutes(outside.replace(clock, " ")) is None:
            return "assign_task_date"  # "start essay at 3pm", "set essay to 3pm": a time on its day, not a countdown.
    if _BY_ME.match(said) and intent in ("create_task", "update_task", "assign_task_date"):
        finished = _finished_words(message)
        if finished and _certain(finished, tasks):
            return "complete_task"
    if _INSTEAD.search(said) and intent in ("create_task", "update_task", "question", "other", "unsupported") and not (
            _CREATION.search(said) or _DEADLINE.search(said)) and stated_days(message, today).named and _mentioned_title(message, tasks):
        return "assign_task_date"
    if intent == "complete_task" and _STOP_COUNTDOWN.match(said) and not named_task(message, tasks):
        return "finish_timer"
    if intent == "finish_timer":
        # Completing also closes a countdown on that task, and its card says so.
        finished = _finished_words(message)
        return "complete_task" if finished and match_names(tasks, finished, lambda task: task.title)[0] else intent
    if _EXTEND.match(said) and not _COUNTDOWN_WORDS.search(said) and (
            named_task(message, tasks) or re.search(r"\b(?:deadline|by|to|until|till)\b", said)):
        return "update_task"
    command = _COMMAND.match(said)
    verb = command["verb"] if command else ""
    # Measured Dec 23: "start Thanksgiving week assignment part 2" was filed as "other".
    if verb in ("start", "begin") and intent in ("create_task", "update_task", "assign_task_date", "complete_task", "other", "question", "unsupported") and (
            named_task(message, tasks)):
        return "start_timer"
    if re.match(_POLITE + r"(?:add|create)\b", said) and intent in ("update_task", "assign_task_date", "complete_task", "start_timer") and not (
            re.search(rf"\b{_FIELD_WORDS}\b", said) or _mentioned_title(message, tasks)):
        return "create_task"
    if _ADD_NOTE.search(said) and intent in ("create_task", "unsupported", "other", "question"):
        target = _note_target(message)
        if target and _certain(target, tasks):
            return "update_task"
    if verb in ("change", "edit", "update", "modify") and intent in ("question", "other", "unsupported", "assign_task_date"):
        return "update_task" if named_task(message, tasks) or intent == "assign_task_date" and _DEADLINE.search(said) else intent
    planning = bool(command) and bool(re.fullmatch(_PLAN_VERB, verb))
    if planning and re.search(r"\b(?:deadline|due (?:date|day))\b", said) and _MOVE.search(said):
        return "update_task"
    if intent == "assign_task_date" and re.match(_POLITE + r"(?:work|focus)\s+on\b", said) and not stated_days(message, today).mentioned:
        return "start_timer"  # "I want to work on essay now"
    if intent == "assign_task_date" and _DEADLINE.search(said) and not planning:
        return "update_task"  # "set essay deadline to friday", "essay due jan 5"
    if intent == "carry_over_week":
        # Carrying moves a whole week, so a single task or vague wording never becomes one.
        return intent if _CARRY_WORDS.search(said) and not named_task(message, tasks) else "assign_task_date"
    if planning and not (intent == "update_task" and _DEADLINE.search(said)):
        # A new title that only resembles an existing one stays a new task.
        if intent != "assign_task_date" and named_task(message, tasks, exact=intent == "create_task"):
            return "assign_task_date"
        # "plan groceries friday or saturday": the gate then asks which day.
        if intent == "question" and _mentioned_title(message, tasks) and stated_days(message, today).named:
            return "assign_task_date"
        # "plan X yesterday" asks for a change even when X is unknown; "plan for yesterday" asks to see a plan.
        past = find_day(message, today, past=True) if intent == "question" else None
        if past and past[1] < today and not re.match(r"(?:for|on)\b", command["rest"]) and not _GENERIC.fullmatch(command["rest"]):
            return "assign_task_date"
    return intent


_AT_TIME = re.compile(_POLITE + r"(?:start|begin|do|set|put|make|work on|" + _PLAN_VERB[3:])
_NOT_START = re.compile(r"(?:\b(?:by|before|after|until|till|around|due|not|except|submit|closes?|ends?|is)|n['’]t|['’]s)\s+(?:at\s+)?$", re.IGNORECASE)
# After a comma, only words that still ask to start keep the time: "class is at 5pm" says something else.
_STILL_STARTING = re.compile(r"(?:(?:and|then|please|to|it|that|this|for|on|at|from|in|the|say|maybe|starting|instead)\s+)*", re.IGNORECASE)


def plan_time(words: str) -> str | None:
    """The clock time to start at. "by 5pm" and "due Friday at 5pm" say when to end, so they do not count."""
    clock = stated_time(words)
    if clock is None or clock_time(clock) is None:
        return None
    before = words[:words.find(clock)]
    clause = re.split(r"[,;.]\s|\b(?:but|because|since|as|and\s+then)\b", before)[-1].strip()
    today = date.today()  # Only tells day words from other words.
    if clause != before.strip() and not _AT_TIME.match(_normal(clause)) and not re.match(_POLITE + r"add\b", _normal(clause)):
        dated = find_day(clause, today)
        left = clause.replace(dated[0], " ") if dated else clause
        if _STILL_STARTING.sub("", f"{' '.join(left.split())} ", count=1).strip():
            return None
    ends = re.search(r"\bby\s+(.+?)\s*(?:\bat\s*)?$", before, re.IGNORECASE)
    if ends and parse_day(ends[1], today):
        return None
    return None if _NOT_START.search(before) or re.search(r"\b(?:due|deadline)\b[^,;]*$", before, re.IGNORECASE) else clock


def _certain(text: str, tasks: list[Task]) -> bool:
    matches, certain = match_names(tasks, text, lambda task: task.title)
    return bool(matches) and certain


def refusal(intent: str, message: str, task: str | None, project_names: list[str], *, continuing: bool = False,
            tasks: list[Task] | None = None) -> str | None:
    """Why this change must not be prepared from these words, or None. The one check of what the user meant.

    Measured Dec 22: "take draft intro off today" was routed to complete_task.
    """
    said = _normal(message)
    today = date.today()  # Only tells day words from other words; the date itself is unused.
    tasks = tasks or []
    if is_negated(message, tasks):
        return CANNOT["negated"]
    advice = _ADVICE.match(said)
    if advice:
        return f"That's your decision, so nothing was changed. If you want it, ask directly, for example “{advice['rest']}”."
    if is_report(message, tasks, task) and (intent != "create_task" or re.match(r"(?:my|our|the|his|her|he|she|they)\b", said)):
        return "That sounds like news rather than a request, so nothing was changed. If you want a change, ask for it directly, naming the task."
    if intent in ("assign_task_date", "complete_task", "start_timer", "update_task") and _joined_tasks(message, tasks):
        return CANNOT["together"]
    if intent == "update_task":
        kind, at = _free_text(message)
        if kind == "title" and _SECOND_CHANGE.search(_unquoted(message)[at:]):
            return CANNOT["together"]
        if not kind and re.match(_POLITE + r"(?:clear|cancel|drop|erase)\b", said) and _DEADLINE.search(said) and stated_days(message, today).mentioned:
            return "Should the deadline be removed or changed? Say “remove the deadline from” and the task's title, or give the new day. Nothing was changed."
    if intent != "update_task" or not _clearing(said):
        if re.search(_POLITE + r"(?:un-?plan|un-?schedule|deschedule)\b", said):
            return CANNOT["take_off"]
        found = _TAKE_OFF.match(said) or _FROM_DAY.match(said)
        where = (found["where"] or "") if found else ""
        if found and (_PLAN_PLACE.fullmatch(where) or parse_week(where, today) or parse_day(where, today, past=True)
                      or (not where and intent != "create_task")):
            return CANNOT["take_off"]
        if _DELETE.match(said):
            return CANNOT["delete"]
    if intent == "create_task" and _NEW_PROJECT.match(said):
        return CANNOT["new_project"]
    if intent == "assign_task_date" and re.match(_POLITE + r"(?:move|transfer|put|shift)\b", said):
        place = _TO_PLACE.search(said)
        if place and any(_normal(name) == place["place"] for name in project_names):
            return CANNOT["move_project"]
    rest = _normal(_without(message, task))
    name = task if task and not is_pronoun(task) else None  # Advice repeats only the user's own words.
    if intent in ("complete_task", "finish_timer") and not _REOPEN_COMMAND.search(rest):
        later = re.match(_POLITE + r"(?:finish|complete)\b", rest) and stated_days(rest, today).mentioned  # "finish it tomorrow"
        later = later or _TAKEN_BACK.search(rest) or _done_later(rest)
        # "finished part of the assignment", although "part" may be a word of the title.
        in_part = _IN_PART.search(said) and not any(_IN_PART.search(_normal(item.title)) for item in tasks)
        if _NOT_DONE.search(rest) or _UNFINISHED.search(re.sub(_POLITE.replace("|let s", ""), "", rest)) or _MARK_OTHER.search(rest) or later or _PARTLY.search(rest) or in_part \
                or re.search(r"\blike to (?:finish|complete)\b", rest):
            if intent == "finish_timer":
                return "That sounds unfinished, so I left the countdown as it is. To stop and save it, say “Finish the countdown”."
            return "That sounds unfinished, so I left it as it is. " + (
                f"To plan it, say “Plan {name}” and the day. If it is marked complete by mistake, say “Reopen {name}”." if name else
                "To plan it, name the task and the day. If it is marked complete by mistake, ask me to reopen it by name.")
        if intent == "complete_task" and not continuing and not (
                _DONE_COMMAND.match(rest) or _DONE_STATED.search(rest) or _REOPEN.search(rest)):
            return "I wasn't sure you meant to mark a task complete. If you did, " + (
                f"say “Mark {name} complete”." if name else "say “mark”, its title and “complete”.")
    if intent == "start_timer":
        day = parse_day(stated_days(_without(message, task), today).one or "today", today)
        if day and day > today:
            return "I can only start a countdown now, not on a later day. To plan it, " + (
                f"say “Plan {name}” and the day." if name else "name the task and the day.")
    if intent in _TIMER_WORDS and not continuing and not _TIMER_WORDS[intent].search(rest) and parse_minutes(rest) is None:
        example = {"start_timer": f"say “Start {name}” and the minutes" if name else "say “start”, the task and the minutes",
                   "pause_timer": "say “Pause the countdown”", "resume_timer": "say “Resume the countdown”",
                   "finish_timer": "say “Finish the countdown”"}[intent]
        return f"I wasn't sure you meant to change the countdown. If you did, {example}."
    return None


def _done_later(said: str) -> bool:
    """"mark essay done tomorrow" or "essay is done after class": not finished yet.

    A bare weekday is one of this week's: on Tuesday, "done monday" has passed and "done friday" has not come.
    """
    status = _STATUS_WORD.search(said)
    if status is None:
        return False
    from backend.domain.calendar import application_today
    today = application_today()[0]
    now = bool(_DONE_COMMAND.match(said) or re.search(r"\b(?:is|s|are)\b", said[:status.start()]))
    tail = said[status.end():]

    def later(words: str) -> bool:
        if not now:  # "I finished essay dec 10" tells of a day gone by.
            return bool(re.match(r"(?:tomorrow|tmrw?|tmw|next|coming|in)\b", words))
        if words in _WEEKDAYS:
            return _WEEKDAYS[words] > today.weekday() or bool(re.search(rf"\b(?:by|for|until|till)\s+{words}\b", tail))
        day = parse_day(words, today, past=True)
        return day is None or day > today
    return now and bool(re.search(r"\b(?:after|before)\b", tail)) or any(map(later, map(_normal, stated_days(tail, today).named)))


def _joined_tasks(message: str, tasks: list[Task]) -> bool:
    """"plan essay today and lab report tomorrow" names two tasks in one change."""
    noted = _NOTE_TEXT.search(message)
    said = f" {re.sub(r'[,&+]', ' and ', message[:noted.start()] if noted else message)} "
    said = f" {_normal(said)} "
    spots: list[tuple[int, int]] = []
    for title in sorted({_normal(task.title) for task in tasks}, key=len, reverse=True):
        at = said.find(f" {title} ") if title and not _GENERIC.fullmatch(title) else -1
        if at >= 0 and not any(at < end and start < at + len(title) for start, end in spots):
            spots.append((at, at + len(title) + 1))
    spots.sort()
    return any(re.search(r"\b(?:and|then)\b", said[end:start]) for (_, end), (start, _) in zip(spots, spots[1:]))


_ITEM_VERB = re.compile(
    r"(?:buy|call|pay|email|write|read|finish|do|clean|book|send|submit|study|review|go|get|pick|make|prepare|practi[cs]e|start|wash"
    r"|talk|reply|respond|listen|speak|apply|cook|order|print|text|meet|fix|return|draft|take|visit|work|check|update|water|walk|renew|cancel|find|ask|watch|learn|revise)\b", re.IGNORECASE)


def separate_items(message: str) -> list[str]:
    """Parts of "add buy milk, call dentist and pay rent"; empty unless each is clearly its own task."""
    if re.search(r"[\"“”]", message) or _CALLED.search(message):
        return []
    found = re.match(r"\s*(?:please\s+|can you\s+|could you\s+)?(?:add|create|make)\s+(?:(?:a|some|these|the|new|two|three)\s+)*"
                     r"(?:(?:tasks?|to-?dos?)\b\s*(?:to\s+)?:?\s*)?(?P<rest>.+?)[\s.!]*$", message, re.IGNORECASE | re.DOTALL)
    if not found:
        return []
    parts = [part.strip() for part in re.split(r"\s*(?:,|;|\n)\s*(?:and\s+)?|\s+and\s+|\s+&\s+", found["rest"]) if part.strip()]
    # "Read chapters 3, 4 and 5" and "Mac and cheese" fail this: their parts are not commands.
    clear = len(parts) > 1 and all(len(part.split()) > 1 and _ITEM_VERB.match(part)
                                   and not re.search(r"\b(?:it|them)\b", part, re.IGNORECASE) for part in parts)
    return parts if clear else []


_ADD_PLAIN = re.compile(_POLITE + r"add\s+(?:(?:a|an|new)\s+)*(?P<task>(?:task|to-?do)\b\s*(?:(?:to|called|named|titled)\s+)?:?\s*)?(?P<rest>.+?)[\s.!]*$",
                        re.IGNORECASE)
_ADD_THANKS = re.compile(r"(?:\s+please|\s*,\s*(?:please|thanks|thank you|thx))+$", re.IGNORECASE)
_ADD_COMMAND = re.compile(rf"(?:[,;&]|\b(?:and|then)\b)\s*(?:(?:and|then|also|please)\s+)*(?:{_VERBS})\b", re.IGNORECASE)
# First words of "add ..." that name no new item: something existing, an amount, or a thing other than a task.
_NOT_NEW = frozenset(
    "up me us him her in on off to for from at under back more extra another one everything nothing anything something all any some every each no none the my our "
    "your this that these those it its them reminder reminders note notes habit habits event events task tasks subtask subtasks deadline deadlines project projects "
    "to-do to-dos todo todos due date estimate priority tag label link file comment detail details timer countdown time half quarter hour hours minute minutes min "
    "mins day days week weeks month months".split()) | frozenset(_COUNTS)


def plain_addition(message: str, tasks: list[Task], today: date) -> str | None:
    """The title in "add buy stamps" or "add milk friday", when the router called it unsupported.

    Measured Dec 22 with qwen3:8b. Only a plainly new item counts: anything that may add to something else,
    refer back or hold a second request is left alone.
    """
    found = _ADD_PLAIN.match(message.strip())
    if not found or message.rstrip().endswith("?"):
        return None
    rest = title = _ADD_THANKS.sub("", found["rest"])
    for pattern in (_DUE, _BY, _ON):
        stated = pattern.search(title)
        if stated and _stated_day(stated.group("when"), today):
            title = title[:stated.start()].strip()
    day = find_day(title, today)
    if day and title.casefold().endswith(day[0].casefold()):
        title = title[:-len(day[0])].strip()
    said = _normal(title)
    if not said or _GENERIC.fullmatch(said) or _day_phrases(title):
        return None
    target = re.search(r"\b(?:to|under)\s+(.+)$", found["task"] + rest if found["task"] else rest, re.IGNORECASE)
    if target and (is_pronoun(target[1]) or _certain(target[1], tasks)):
        return None
    if found["task"]:
        return title  # "add a task: ..." says it is one.
    words = said.split()
    if (words[0] in _NOT_NEW or words[0][0].isdigit() or words[-1] in ("again", "too", "back", "more", "instead") or set(words) <= _BESIDE
            or {"it", "its", "them", "those", "these", "or"} & set(words) or _ADD_COMMAND.search(rest)):
        return None
    if _ITEM_VERB.match(title):
        return re.sub(r"\s+to\s+(?:my|the)\s+(?:list|tasks|to-?dos?|to-?do list)$", "", title, flags=re.IGNORECASE)
    # "outline to essay", "link: example.com", "break after essay"
    beside = re.search(r"\b(?:for|on|in|after|before|from)\s+(.+)$", title, re.IGNORECASE)
    return None if ":" in title or re.search(r"\bto\b", rest, re.IGNORECASE) or beside and _certain(beside[1], tasks) else title


def ground(intent: str, extracted: Slots, message: str) -> tuple[Slots, list[str]]:
    """Keep only details the action uses and the user's message actually states.

    The router is a small local model; it can attach invented values (for example
    an estimate nobody mentioned). Text must appear in the message, numbers must
    appear as digits or as hours, and reopening needs an explicit reopen phrase.
    Returns the grounded details and the names of ignored ones.
    """
    said = _normal(message)
    words = said.split()
    kept: dict[str, Any] = {}
    ignored: list[str] = []
    for name, value in extracted.model_dump(exclude_none=True).items():
        if intent == "update_task" and _COMPLETION_COMMAND.search(said) and name in ("notes", "title", "deadline", "estimate_minutes"):
            # A contradictory model route must ask again, never reinterpret a
            # clear completion command as a field edit (e.g. a title with Notes).
            ignored.append(name)
            continue
        if name not in ALLOWED[intent]:
            ignored.append(name)
            continue
        if intent == "create_task" and name == "title" and is_pronoun(value) and not (_CALLED.search(message) or re.search(r"[\"“]", message)):
            ignored.append(name)  # "leave it on friday" is not a new task named "it".
            continue
        if intent == "update_task" and name in _EDIT_WORDS and not _EDIT_WORDS[name].search(said):
            # "move lab report to friday" must not become a deadline or a rename.
            ignored.append(name)
            continue
        if isinstance(value, bool):
            grounded = value or bool(_REOPEN.search(said))
        elif isinstance(value, int):
            hours = [_NUMBER_WORDS.get(word) or (float(word) if re.fullmatch(r"\d+(\.\d+)?", word) else None)
                     for index, word in enumerate(words) if index + 1 < len(words) and words[index + 1].startswith("hour")]
            grounded = str(value) in words or any(h is not None and h * 60 == value for h in hours)
        elif intent == "create_task" and name == "date":
            # A planned day must be stated apart from the deadline: "due November 12" is not a plan.
            grounded = _stated_outside_due(_normal(value), said)
        else:
            grounded = bool(_normal(value)) and f" {_normal(value)} " in f" {said} "
        if grounded:
            kept[name] = value
        else:
            ignored.append(name)
    return Slots(**kept), ignored


_DUE_BEFORE = re.compile(r"\b(?:due|deadline)(?:\s+(?:day|date))?(?:\s+(?:is|on|by|of))*\s*$")


def _stated_outside_due(words: str, said: str) -> bool:
    text = f" {said} "
    start = text.find(f" {words} ") if words else -1
    while start != -1:
        if not _DUE_BEFORE.search(text[:start]):
            return True
        start = text.find(f" {words} ", start + 1)
    return False


def _ancestors(task: Task, tasks: dict[str, Task]) -> list[Task]:
    """The tasks above this one, top-level first."""
    above: list[Task] = []
    parent = tasks.get(task.parent_id or "")
    while parent is not None:
        above.insert(0, parent)
        parent = tasks.get(parent.parent_id or "")
    return above


def _possible_parents(tasks: Sequence[Task]) -> list[Task]:
    """Tasks that may take a subtask: every level but the deepest."""
    by_id = {task.id: task for task in tasks}
    return [task for task in tasks if len(_ancestors(task, by_id)) + 1 < MAX_TASK_LEVELS]


def _label(task: Task, tasks: dict[str, Task], projects: dict[str, str]) -> str:
    path = " › ".join(parent.title for parent in _ancestors(task, tasks))
    where = projects.get(task.project_id, "") + (f" / {path}" if path else "")
    state = "complete" if task.completed else "incomplete"
    return f"{task.title} — {where} ({state})" if where else f"{task.title} ({state})"


def told_apart(task: Task, tasks: Sequence[Task], planned: dict[str, list[date]] | None = None) -> str:
    """What separates a task from others with its title, place and state; empty when nothing else looks the same."""
    by_id = {item.id: item for item in tasks}

    def key(item: Task) -> tuple:
        # Titles, not ids: two parents with the same path of titles look the same.
        path = tuple(_normal(parent.title) for parent in _ancestors(item, by_id))
        return _normal(item.title), item.project_id, path, item.completed
    same = [item for item in tasks if key(item) == key(task)]
    if len(same) < 2:
        return ""
    from backend.domain.calendar import ApplicationCalendar
    calendar = ApplicationCalendar.from_environment()
    details: list[Any] = [lambda item: f"due {_shown(item.deadline)}" if item.deadline else "no deadline"]
    if planned is not None:
        details.append(lambda item: "planned " + ", ".join(map(_shown, planned[item.id])) if planned.get(item.id) else "not planned")
    details += [lambda item: f"created {_shown(calendar.localize(item.created_at).date())}",
                lambda item: f"created {calendar.localize(item.created_at):%Y-%m-%d %H:%M:%S}"]
    for detail in details:
        if len({detail(item) for item in same}) == len(same):
            return detail(task)
    return f"{details[-1](task)}, number {[item.id for item in same].index(task.id) + 1} of {len(same)}"


def memory_note(words: str, task: Task, projects: dict[str, str]) -> str:
    where = projects.get(task.project_id)
    return f"“{words}” = “{task.title}”{f' ({where})' if where else ''}, the last task mentioned here."


@dataclass
class Gate:
    """Outcome of the sufficiency check: a proposal, questions, or a blocked request."""
    pending: Pending
    proposal: dict | None = None
    questions: list[str] | None = None
    choices: dict[str, list[dict[str, str]]] | None = None
    blocked: str | None = None
    notes: list[str] | None = None  # Stated details the change leaves out, or a caution.
    days: list[str] | None = None  # Planned days to choose from when taking a task off one.
    guessed: bool = False  # The tasks offered only resemble the words, or are not where the user said.


_CALLED = re.compile(r"\b(?:called|named|titled)\s+[\"“']?(.+?)[\"”']?(?=\s+(?:under|in|into|due|for|with|to|and)\b|[.?!,;]|$)", re.IGNORECASE)
_UNDER = re.compile(r"\bunder\s+(?:the\s+)?(?:task\s+)?[\"“']?(.+?)[\"”']?(?=\s+(?:in|due|for|with|as)\b|[.?!,;]|$)", re.IGNORECASE)
_UNDER_TASK = re.compile(r"\bunder\s+(?:the\s+|my\s+)?(?:sub-?)*task\s+", re.IGNORECASE)
_AS_TITLE = re.compile(r"\bas\s+[\"“](.+?)[\"”]")
# Day words after "due"/"deadline" and after "on"/"for"; used only when they parse as a day.
_STOP = r"(?=\s+(?:and|in|under|due|for|with|to|as)\b|[.?!;]|$)"
_DUE = re.compile(r"\b(?:due(?:\s+(?:day|date))?|deadline)(?:\s+(?:is|on|by|of))*\s+(?P<when>.+?)" + _STOP, re.IGNORECASE)
_BY = re.compile(r"\bby\s+(?P<when>.+?)" + _STOP, re.IGNORECASE)
_ON = re.compile(r"\b(?:on|for)\s+(?P<when>.+?)" + _STOP, re.IGNORECASE)


def _stated_day(text: str, today: date) -> bool:
    return parse_day(text, today) is not None or weekday_conflict(text, today) is not None


def _fill_creation(values: dict[str, Any], message: str, project_names: list[str], parent_titles: set[str],
                   today: date) -> None:
    """Fill creation details the router omitted, only from the user's exact words.

    Measured: qwen3:8b sometimes drops "in Biology" or files the new title as an
    existing task. A title after called/named/titled, a parent after "under",
    and one exact project name outside the title are all stated text, so using
    them is not a guess; router values that passed grounding take precedence.
    Measured Nov 11 (A-02): the router dropped "the due day is Nov 20th 2026" and
    "under testing as \"Test#2\"" named the project, not a parent task. Day words
    after "due"/"deadline" or "on"/"for" are used only when they parse as a day.
    """
    if not values["title"]:
        found = _CALLED.search(message) or _AS_TITLE.search(message)
        values["title"] = found.group(1).strip() if found else None
    rest = message.replace(values["title"], " ") if values["title"] else message
    due = _DUE.search(rest)
    if due and _stated_day(due.group("when"), today):
        rest = rest[:due.start()] + " " + rest[due.end():]
        values["deadline"] = values["deadline"] or due.group("when").strip()
    if not values["date"]:
        values["date"] = next((found.group("when").strip() for found in _ON.finditer(rest)
                               if _stated_day(found.group("when"), today)), None)
    by = _BY.search(rest)
    if by and parse_day(by.group("when"), today):
        rest = rest[:by.start()] + " " + rest[by.end():]
        values["deadline"] = values["deadline"] or by.group("when").strip()
        if _normal(values["date"] or "") == _normal(by.group("when")):
            values["date"] = None  # "by Friday" is a deadline, not the planned day.
    if not values["date"]:
        stated = find_day(rest, today)
        if stated and _normal(stated[0]) != _normal(values["deadline"] or ""):
            values["date"] = stated[0]
    if values["estimate_minutes"] is not None or _ESTIMATE.search(rest):
        values["estimate_minutes"] = parse_minutes(rest) or values["estimate_minutes"]
    if not values["parent"] and not values["parent_id"]:
        # "Read under pressure" is a title, not a parent.
        found = _UNDER.search(message.replace(values["title"], " ", 1) if values["title"] else message)
        if found:
            destination = found.group(1).strip()
            # "under this History project" names a project, not a task.
            # An explicit "task" marker still permits titles containing "project".
            explicit_task = re.search(r"\bunder\s+(?:the\s+)?task\s+", message, re.IGNORECASE)
            project = re.fullmatch(r"(?:(?:this|the)\s+)?project\s+[\"“']?(.+?)[\"”']?", destination, re.IGNORECASE)
            project = project or re.fullmatch(r"(?:(?:this|the)\s+)?(.+?)\s+project", destination, re.IGNORECASE)
            named = project.group(1).strip(' \"“”\'') if project else destination
            # "under testing" names the Testing project unless a task that can take subtasks has that exact title.
            is_project = bool(project) or (destination.casefold() not in parent_titles and (
                any(destination.casefold() == name.casefold() for name in project_names)
                or (values["project"] and _normal(destination) == _normal(values["project"]))))
            if is_project and not explicit_task:
                if not values["project"] and not values["project_id"]:
                    values["project"] = named
            else:
                values["parent"] = destination
    if not values["project"] and not values["project_id"] and not values["parent"]:
        rest = _normal(message)
        for text in (values["title"], values["parent"]):
            if text:
                rest = rest.replace(_normal(text), " ")
        named = [name for name in project_names if re.search(rf"\b{re.escape(_normal(name))}\b", rest)]
        stated = _IN_PROJECT.search(message.replace(values["title"] or "\0", " "))
        place = re.search(r"\bin\s+(?:the\s+|my\s+)?(?P<place>\w+)", rest)
        if len(named) == 1:
            values["project"] = named[0]
        elif stated and not named:
            values["project"] = (stated["after"] or stated["before"]).strip()  # Unknown: the gate says so.
        elif place and _starts_one(place["place"], project_names):
            values["project"] = place["place"]


def _starts_one(text: str, names: list[str]) -> str | None:
    """The one name "Bio" shortens; callers offer it and never act on it."""
    said = _normal(text)
    found = [name for name in names if len(said) >= 3 and _normal(name).startswith(said)]
    return found[0] if len(found) == 1 else None


def _unplaced_days(values: dict[str, Any], message: str, today: date) -> tuple[str, Days] | None:
    """A new task may have a planned day and a deadline; any further day, or "friday or saturday", is a question."""
    rest = _without(message, values["title"], values["parent"])
    days = stated_days(rest, today)
    known = {parse_day(values[slot], today, past=True) or _normal(values[slot]) for slot in ("date", "deadline") if values[slot]}
    extra = [words for words in days.named if (day := parse_day(words, today, past=True) or _normal(words)) not in known
             and not (isinstance(day, date) and day < today)]
    if days.mentioned and not days.named and known:
        return ("deadline" if values["deadline"] else "date"), days  # "before friday" is not Friday.
    if not extra:
        return None
    slot = "deadline" if re.search(r"\b(?:due|deadline|by)\b", _normal(rest)) and (values["deadline"] or not values["date"]) else "date"
    if len(days.named) == 1:
        values[slot] = extra[0][:40]
        return None
    return slot, days


_IN_PROJECT = re.compile(
    r"\bin\s+(?:the\s+)?(?:project\s+[\"“']?(?P<after>[^\"”'.?!,;\s]+)|[\"“']?(?P<before>[^\"”'.?!,;]+?)[\"”']?\s+project\b)",
    re.IGNORECASE)


def _fill_locating_project(values: dict[str, Any], message: str, project_names: list[str]) -> None:
    """The project the user named for an existing task, when the router omitted it.

    "Test #1 in Projecting project" must never act on Test #1 in Testing, so an
    explicit "in <name> project" or "in project <name>" is used even when no such
    project exists (the gate then says so). Otherwise one exact project name
    outside the task's words is used. Both are the user's own stated text.
    """
    if values["project"] or values["project_id"] or not message:
        return
    rest = message
    if values["task"]:
        rest = re.sub(re.escape(values["task"]), " ", rest, flags=re.IGNORECASE)
    found = _IN_PROJECT.search(rest)
    if found:
        values["project"] = (found.group("after") or found.group("before")).strip()
        return
    said = _normal(rest)
    named = [name for name in project_names if re.search(rf"\b{re.escape(_normal(name))}\b", said)]
    values["project"] = named[0] if len(named) == 1 else None


def _shown(day: date) -> str:
    return f"{day:%a} {day.isoformat()}"


def _outside_due(message: str, today: date) -> str:
    """The message without its deadline, so "due Friday" is never read as the planned day."""
    due = _DUE.search(message)
    return message[:due.start()] + " " + message[due.end():] if due and _stated_day(due["when"], today) else message


_NOTE_TARGET = re.compile(r"\bnotes?\s+(?:to|on|for|of)\s+(?P<task>.+?)\s*(?::|\bsaying\b|\bthat says\b|\bto\b|$)", re.IGNORECASE)
_NOTE_TEXT = re.compile(r"\bnotes?\b[^:]*:\s*(?P<text>\S.*)$|\bnotes?\b.*?\b(?:saying|that says)\s+(?P<said>\S.*)$", re.IGNORECASE | re.DOTALL)
_NOTE_TO = re.compile(r"\bnotes?\b(?:\s+(?:on|of|for)\s+.+?)?\s+to\s+(?P<text>\S.*)$", re.IGNORECASE | re.DOTALL)
_RENAME = re.compile(r"\b(?:rename|retitle)\b.+?\bto\s+(?P<text>\S.*)$|\btitle\b.*?\bto\s+(?P<title>\S.*)$", re.IGNORECASE)


def _free_text(message: str) -> tuple[str | None, int]:
    """Whether a new title or note text comes first, and where. Everything after that point is the user's own text."""
    noted = _NOTE_TEXT.search(message) or (_NOTE_TO.search(message) if _REPLACE_NOTE.search(_normal(message)) else None)
    starts = [(min(found.start(name) for name, text in found.groupdict().items() if text), order, kind)
              for order, kind, found in ((0, "title", _RENAME.search(message)), (1, "notes", noted)) if found]
    return (min(starts)[2], min(starts)[0]) if starts else (None, len(message))


def _note_target(message: str) -> str | None:
    found = _NOTE_TARGET.search(message)
    return found["task"].strip(" \"“”'") if found else None


def _mentioned_title(message: str, tasks: list[Task]) -> str | None:
    """The one task title written out in the message; the longest when one contains another."""
    said = f" {_normal(message)} "
    titles = {_normal(task.title) for task in tasks}
    named = sorted((title for title in titles if title and not _GENERIC.fullmatch(title) and f" {title} " in said), key=len)
    return named[-1] if named and all(title in named[-1] for title in named) else None


def _field_names(words: str) -> list[str]:
    found = re.findall(r"deadline|due|note|estimate", words)
    names = ["deadline" if word in ("deadline", "due") else "notes" if word == "note" else "estimate_minutes" for word in found]
    return list(dict.fromkeys(names))


# Words that may stand next to a title without being part of a longer name.
_BESIDE = frozenset((
    "the my a an this that our task tasks thing one project for of in on to from with at by as s is are was i we ve m it and or but so now please "
    "done complete completed finished finish submitted did just already all up off out over back forward again early earlier later first instead "
    "today tonight tomorrow yesterday next last week weekend month morning afternoon evening noon night am pm due deadline date day estimate estimated "
    "note notes title name time timer countdown session pomodoro minutes minute min mins hours hour h half until till before after under into "
    "incomplete unfinished not no isn aren t yet anytime sometime asap soon also then can could would will you go ahead hey ok okay yes "
    "mark check tick cross handed turned wrapped start starting begin track tracking focus work working study studying do doing need have want "
    "plan planning schedule reschedule move moving push postpone delay bump shift slide bring carry put skip change set edit update modify extend "
    "make rename retitle call called add reopen undo unmark uncheck remove clear delete drop resume pause stop save end takes take taking "
    "should be get got let every each around about bit little more less than another minus plus if when").split()) | frozenset(_WEEKDAYS) | frozenset(_MONTHS)


def _whole_name(text: str, message: str, tasks: list[Task], project_names: dict[str, str]) -> str:
    """"psych essay" when the user wrote that and the router copied "essay"; the longer name is then only a possible match."""
    # Punctuation ends a name: "groceries: oat milk".
    said, words = _normal(re.sub(r"[:,;!?()]|\.(?!\d)", " | ", message)).split(), _normal(text).split()
    found = match_names(tasks, text, lambda task: task.title)[0]
    parents = {task.id: task.title for task in tasks}
    names = [name for task in found for name in (task.title, project_names.get(task.project_id, ""), parents.get(task.parent_id or "", ""))]
    known = {word for name in names for word in _normal(name).split()}

    def distinguishing(word: str) -> bool:
        return not (word == "|" or word in _BESIDE or word in known or re.match(r"\W*\d", word) or len(word) >= 3 and any(name.startswith(word) for name in known))
    longest = text
    for start in range(len(said) - len(words) + 1):
        if not words or said[start:start + len(words)] != words:
            continue
        first, last = start, start + len(words)
        while first and distinguishing(said[first - 1]):
            first -= 1
        while last < len(said) and distinguishing(said[last]):
            last += 1
        if (first, last) == (start, start + len(words)):
            return text
        longest = " ".join(said[first:last])
    return longest[:200]


def _fill_change(values: dict[str, Any], intent: str, message: str, tasks: list[Task], today: date,
                 project_names: dict[str, str]) -> tuple[str, Days] | None:
    """Fill details of a change to an existing task from the user's exact words.

    Measured Dec 22: the router drops or shortens days, durations and note text.
    What the user stated wins over a different router value; nothing is inferred.
    Returns the days to choose between when the message names more than one.
    """
    said = _normal(message)
    if intent == "update_task":
        clearing = _clearing(said)
        values["task"] = values["task"] or (clearing[0] if clearing else None)
        target = _note_target(message)
        if not values["task"] and target and _certain(target, tasks):
            values["task"] = target
    if "task" in LIBRARY[intent].required and not values["task_id"]:
        if not values["task"] or not _certain(values["task"], tasks):
            values["task"] = named_task(message, tasks) or values["task"] or _mentioned_title(message, tasks)
            if intent == "complete_task":
                values["task"] = values["task"] or _finished_words(message)
        if values["task"] and _certain(values["task"], tasks):
            outside = _without(message, values["title"] if intent == "update_task" else None, values["notes"])
            values["task"] = _whole_name(values["task"], outside, tasks, project_names)
    title = next((task.title for task in tasks if task.id == values["task_id"]), None)
    if has_stand_in(values["task"] or ""):
        title = None  # The message does not name it, so its words elsewhere belong to the change.
    rest = _without(message, values["task"], title)
    if intent == "update_task":
        return _fill_update(values, message, title, today)
    if intent == "complete_task" and _REOPEN.search(_normal(rest)):
        values["complete"] = False
    if intent == "start_timer":
        later = _LATER.search(rest)
        if later:  # "in 10 minutes" is when, not how long.
            rest, values["duration_minutes"] = rest[:later.start()] + " " + rest[later.end():], None
        stated = parse_minutes(rest)
        number = str(values["duration_minutes"])
        if number in _normal(title or values["task"] or "").split() and number not in _normal(rest).split():
            values["duration_minutes"] = None  # The 55 in "Math 55" is not a duration.
        if stated is None and values["duration_minutes"] is None and re.search(r"\bpomodoro\b", said):
            stated = 25
        values["duration_minutes"] = stated or values["duration_minutes"]
    if intent == "assign_task_date":
        values["moving"] = True if _MOVE.search(_normal(rest)) or _INSTEAD.search(_normal(rest)) else values["moving"]
        days = stated_days(_outside_due(rest, today), today, moving=bool(values["moving"]))
        source = parse_day(days.source, today) or parse_day(days.source, today, past=True) if days.source else None
        if source and days.one:
            values["from_date"] = source.isoformat()
        return _choose_day(values, "date", days)
    return None


_LATER = re.compile(r"\b(?:in|after)\s+(?:about\s+|around\s+|like\s+)?(?:\d+(?:\.\d+)?|an?|half|\w+(?:teen|ty)|one|two|three|four|five|six|ten|twelve)"
                    r"(?:\s+(?:an?|five))?\s*(?:minutes?|mins?|m|hours?|hrs?|h)\b(?!\s+(?:block|chunk|session|sprint|interval)s?)", re.IGNORECASE)


def _choose_day(values: dict[str, Any], slot: str, days: Days) -> tuple[str, Days] | None:
    """Use the one day the user named; never a day the router picked from several, or one the user ruled out."""
    if days.mentioned:
        values[slot] = days.one[:40] if days.one else None
    return (slot, days) if len(days.named) > 1 else None


def _fill_update(values: dict[str, Any], message: str, title: str | None, today: date) -> tuple[str, Days] | None:
    said = _normal(message)
    clearing = _clearing(said)
    if clearing:
        values["clear"] = clearing[1]
        for name in values["clear"]:
            values[name] = None
        return None
    kind, at = _free_text(message)
    if kind == "notes" or values["title"] and _normal(values["title"]) == _normal(values["task"] or ""):
        values["title"] = None  # Words of the note, or the task's own name repeated by the router.
    if kind == "title":
        values["notes"] = None
        text = message[at:].strip(" \"“”")
        values["title"] = values["title"] or (text if 0 < len(text) <= 200 else None)
    outside = _without(message, values["task"], title)
    said = _normal(outside)
    noted = _NOTE_TEXT.search(outside)
    if kind != "title" and re.search(r"\bnotes?\b", said) and (values["notes"] or noted or _ADD_NOTE.search(said) or _REPLACE_NOTE.search(said)):
        # The title was taken out: "the notes of _ to rename the file to v2".
        replaced = _NOTE_TO.search(re.sub(r"\b(on|of|for)\s+to\b", r"\1 _ to", outside, count=1, flags=re.IGNORECASE)) if _REPLACE_NOTE.search(said) else None
        if noted:
            values["notes"] = (noted["text"] or noted["said"]).strip()
        elif not values["notes"] and replaced:
            values["notes"] = replaced["text"].strip(" \"“”")
        # Without clear replacing words the existing notes are kept.
        values["append_notes"] = bool(_ADD_NOTE.search(said)) or not _REPLACE_NOTE.search(said)
    rest = _without(outside, values["title"], values["notes"])
    several = None
    if kind:  # A router detail copied from the free text is not a second change.
        if values["deadline"] and f" {_normal(values['deadline'])} " not in f" {_normal(rest)} ":
            values["deadline"] = None
        if not _ESTIMATE.search(rest):
            values["estimate_minutes"] = None
    days = stated_days(rest, today, moving=True)
    if _DEADLINE.search(_normal(rest)) or _EXTEND.match(said) or values["deadline"] or (days.mentioned and _BY.search(rest)):
        values["shift_days"] = None if days.mentioned else parse_shift(rest)
        if values["shift_days"]:
            values["deadline"] = None  # The router copies "a week" as if it were a date.
        several = _choose_day(values, "deadline", days)
    if values["estimate_minutes"] is not None or _ESTIMATE.search(rest):
        values["estimate_minutes"] = parse_minutes(rest) or values["estimate_minutes"]
    if not any(values[name] is not None for name in EDIT_FIELDS) and not _COMPLETION_COMMAND.search(said):
        plain = _normal(rest)
        named = [name for name, words in (("deadline", _DEADLINE), ("notes", re.compile(r"\bnotes?\b")), ("estimate_minutes", _ESTIMATE),
                                          ("title", re.compile(r"\b(?:title|rename)\b"))) if words.search(plain)]
        values["field"] = named[0] if len(named) == 1 else "deadline" if _EXTEND.match(said) and not named else values["field"]
    return several


def _notes(intent: str, values: dict[str, Any], message: str, tasks: list[Task], projects: dict[str, str], today: date) -> list[str]:
    """Short cautions: a stated detail this change does not save, or a likely duplicate."""
    notes: list[str] = []
    title = next((task.title for task in tasks if task.id == values["task_id"]), None)
    rest = _without(message, values["title"], values["task"], title)
    if intent in ("create_task", "assign_task_date"):
        clock = stated_time(rest)
        read = clock_time(clock) if clock else None
        if values["start_time"]:
            if read and read[1] and read[0] == values["start_time"]:
                notes.append(f"I read “{clock}” as {clock_words(read[0])}.")
        elif intent == "create_task" and not values["date"] and clock and plan_time(rest):
            notes.append(f"{clock} isn't saved without a planned day. Say the day too, such as “today at {clock}”.")
        elif find_time(rest):
            notes.append(f"Chat saves the day but not {clock}; set the time in Plan.")
        if re.search(r"\b(?:every|each)\s+(?:other\s+)?(?:day|week|month|weekday|" + "|".join(_WEEKDAYS) + r")\b|\bdaily\b", _normal(rest)):
            notes.append("This is one time only; chat can't set up repeats.")
        minutes = parse_minutes(rest)
        if minutes and values["estimate_minutes"] is None:
            notes.append(f"The {minutes} minutes isn't saved; set it as the task's estimate if you want to keep it.")
    if intent == "assign_task_date":
        if _outside_due(rest, today) != rest:
            notes.append("The deadline isn't part of this change; ask for it separately.")
    if intent == "start_timer" and values["duration_minutes"] and _LATER.search(rest):
        notes.append("Chat can't start a countdown later; it starts when you apply it.")
    if intent == "start_timer" and find_time(rest):
        notes.append(f"The countdown starts when you apply it, not at {find_time(rest)}.")
    if intent == "create_task" and values["title"]:
        same = [task for task in tasks if not task.completed and _normal(task.title) == _normal(values["title"])]
        if same:
            places = " and ".join(sorted({projects.get(task.project_id, "") for task in same} - {""}))
            notes.append(f"You already have “{same[0].title}”" + (f" in {places}." if places else "."))
    return notes


_FIELD_ANSWER = re.compile(r"^\s*(?:(?:change|set|make|move|the|its|a|new)\s+)*(?P<field>title|name|notes?|deadline|due(?:\s+(?:date|day))?|estimate)\b"
                           r"[\s:=]*(?:(?:to|is|on|should\s+be|as)\b\s*)*(?P<value>.*?)\s*$", re.IGNORECASE | re.DOTALL)


# Verbs that open a request of their own. Verbs that also start ordinary titles
# ("Finish lab writeup") count only when they name an existing task.
_OWN_VERB = re.compile(_POLITE + r"(?:(?:add|create|plan|schedule|reschedule|move|push|postpone|delay|bump|extend|start|mark|reopen|pause|resume"
                       r"|stop|delete|remove|rename|show|list|tell me|remind me|carry over|skip)\b"
                       r"|(?:finish|end|save)\b.*\b(?:timer|countdown|session)\b)")
_NO_ANSWER = re.compile(r"(?:yes|yeah|yep|yup|sure|ok|okay|hi|hello|hey|idk|not sure|i\s+(?:don\s?t|do not) know)(?:\s+please)?")


_PAUSE = (r"(?:h+m+|u+m+|u+h+|er+|oh|ok|okay|no|nah|well|actually|sorry|wait|hold on|hang on|(?:just )?(?:one|a|1) (?:sec|second|moment|minute)|not now|later"
          r"|let me (?:think|see|check)(?: about (?:it|that))?|give me a (?:sec|second|moment|minute)|i m (?:still )?thinking|thinking|nothing|not sure(?: yet)?"
          r"|i (?:don ?t|do not) know(?: yet)?|maybe(?: later)?|please)")
_STALLING = re.compile(rf"{_PAUSE}(?: {_PAUSE})*")
_DECLINES = re.compile(r"(?:(?:ok|okay|no|nah)\s+)?(?:thanks|thank you|thx)\s+(?:but\s+)?(?:no|nah|not now|never\s?mind|i m good)(?:\s+(?:thanks|thank you))?")


def is_stalling(message: str) -> bool:
    """"hmm let me think" answers nothing."""
    return bool(_STALLING.fullmatch(_normal(message)))


def declines(message: str) -> bool:
    return bool(_DECLINES.fullmatch(_normal(message)))


def is_new_request(message: str, tasks: list[Task], today: date, *, current: Task | None = None) -> bool:
    """A reply with a verb of its own, or about another task than the current one, does not answer the open question."""
    if (asks_a_question(message) or _OWN_VERB.match(_normal(message)) or _BY_ME.match(_normal(message)) or is_report(message, tasks)
            or named_task(message, tasks) is not None or cannot_do(message, tasks, today) is not None):
        return True
    other = _mentioned_title(message, tasks) if current else None
    return other is not None and other != _normal(current.title)


def _reply_title(text: str, tasks: list[Task], project_names: list[str], today: date) -> str:
    """The title in "Physics worksheet due friday in Biology"; evaluate reads the other details."""
    title = re.sub(r"^(?:(?:call|name)\s+it|it(?:['’]?s|\s+is|\s+should\s+be)\s+called)\s+", "", text, flags=re.IGNORECASE)
    for pattern in (_DUE, _BY):
        due = pattern.search(title)
        if due and due.start() and _stated_day(due["when"], today):
            title = title[:due.start()] + " " + title[due.end():]
    parents = [task.title for task in _possible_parents(tasks)]
    places = [rf"(?:in|under)\s+(?:the\s+|my\s+)?{re.escape(name)}(?:\s+project)?" for name in project_names]
    places += [rf"under\s+(?:the\s+|my\s+)?{re.escape(name)}" for name in parents]
    for _ in range(2):  # A day and a place, in either order.
        stated = find_day(title, today)
        for tail in (*places, *([rf"(?:(?:on|for)\s+)?{re.escape(stated[0])}"] if stated else [])):
            title = re.sub(rf"\s+{tail}\s*$", "", title, flags=re.IGNORECASE)
    return title.strip(" ,;\"“”") or text


def answer_question(pending: Pending, gate: Gate, message: str, tasks: list[Task], project_names: list[str],
                    today: date) -> Pending | None:
    """A reply that supplies the title or the task just asked for, without the model.

    Measured Dec 22: "Physics worksheet" after "add a task" was asked for again, and
    "lab report" after "move it to friday" became a new task.
    """
    text = message.strip().strip("\"“”").rstrip(".!").strip()
    said = _normal(text)
    if not said or len(text) > 200 or _NO_ANSWER.fullmatch(said) or is_pronoun(text):
        return None
    if pending.intent == "update_task" and gate.pending.slots.task_id:
        # An open title or notes question takes the reply as written.
        field = next((name for name in ("title", "notes") if gate.questions == [FIELD_QUESTIONS[name]]), None)
        if field is None or _FIELD_ANSWER.match(text) or len(text) > 200 or is_new_request(message, tasks, today):
            return None
        kept = {"append_notes": pending.slots.append_notes is not False} if field == "notes" else {}
        return merge(pending, pending.intent, Slots(**{field: text}, **kept))
    if pending.intent == "create_task":
        if gate.questions != [QUESTIONS["title"]] or is_new_request(message, tasks, today):
            return None
        return merge(pending, pending.intent, Slots(title=_reply_title(text, tasks, project_names, today)))
    if "task" not in LIBRARY[pending.intent].required or gate.pending.slots.task_id:
        return None
    words = re.sub(r"^(?:(?:no|actually|i mean|it s|for|on|the|my|task)\s+)+|\s+(?:please|task|one)$", "", said)
    if not {said, words} & {_normal(task.title) for task in tasks}:
        # A day or a number answers another open question.
        if is_new_request(message, tasks, today) or words.isdecimal() or _answer(text, pending, today) or parse_day(text, today) or parse_minutes(text) and not re.search(
                r"\w\s+for\s", said):
            return None
    stated = find_day(text, today)
    parts = [said, words, re.sub(r"\s+(?:for|on|to|in|by|under)\s+.+$", "", words)]
    if stated:
        parts.append(_normal(_without(words, _normal(stated[0]))))
    named = next((part for part in parts if _certain(part, tasks)), None) or next(
        (part for part in parts if match_names(tasks, part, lambda task: task.title)[0]), None)
    if named is None:
        if gate.choices or pending.intent == "update_task" or len(words.split()) > 6:
            return None
        named = words  # evaluate says it can't be found; the router would offer to create it.
    return merge(pending, pending.intent, Slots(task=named, **_stated_values(pending.intent, _without(text, named), today)))


def _stated_values(intent: str, text: str, today: date) -> dict[str, Any]:
    """A day or duration given together with a name; it replaces the earlier one."""
    if intent == "start_timer":
        minutes = parse_minutes(text)
        return {"duration_minutes": minutes} if minutes else {}
    slot = {"assign_task_date": "date", "remove_from_day": "date", "update_task": "deadline"}.get(intent)
    days = stated_days(text, today, moving=True)
    return {slot: " or ".join(days.named)[:40]} if slot and days.named else {}


_ANSWER_OPENING = re.compile(r"^(?:(?:let s|make|move|set|push|change|extend|plan|schedule|do|say|go with|how about|what about|i think|i guess|i d say|maybe|probably|um|uh"
                             r"|hmm|ok|okay|yes|yeah|sure|no|actually|sorry|please|just|it|that|this|it s|is|should be|to|for|on|by|due|like|about|around)\s+)+")
_ANSWER_ENDING = re.compile(r"(?:\s+(?:works|please|then|is (?:fine|good|ok|okay)|sounds good|i think|i guess|thanks|instead|works for me|long|total))+$")
_DURATION_WORDS = re.compile(r"(?:\s*(?:\d+(?:\.\d+)?|minutes?|mins?|m|hours?|hrs?|h|and|an?|half|quarters?|of|pomodoro|one|two|three|four|five|six|seven|eight|nine"
                             r"|ten|eleven|twelve|\w+teen|twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety)(?=\s|\d|[a-z]|$))+")


def _answer(text: str, pending: Pending, today: date) -> dict[str, Any]:
    """The day or duration that is the whole reply. Anything left over belongs to another request."""
    own = (pending.slots.task_label or "").split(" — ")[0]
    text = re.sub(r"\s+", " ", _without(text, own)).strip(" .!,") if own else text
    plain = text.replace("’", "'").casefold()
    core = _ANSWER_ENDING.sub("", _ANSWER_OPENING.sub("", re.sub(r"[,!']+", " ", plain).strip()))
    core = " ".join(core.split())
    if not core:
        return {}
    offered = (pending.slots.day_words or "").split(" or ")
    index = ordinal_choice(core, len(offered)) if len(offered) > 1 else None
    if index is not None and parse_day(offered[index], today):
        return {"day": parse_day(offered[index], today).isoformat()}
    for words in (text, core):
        # The ambiguous phrase comes first: "saturday" after "next weekend" is that Saturday.
        day = (resolve_day_reply(words, pending.slots.day_words, today) if pending.slots.day_words else None) or parse_day(words, today)
        if day:
            return {"day": day.isoformat()}
    asked = stated_days(core, today)
    if asked.one and _normal(asked.one) == _normal(core):
        return {"day": core[:40]}  # "next week" is asked about in its turn.
    minutes = 25 if core == "pomodoro" else parse_minutes(core) if _DURATION_WORDS.fullmatch(core) else None
    return {"minutes": minutes} if minutes else {"number": int(core)} if re.fullmatch(r"\d{1,3}", core) else {}


def continue_pending(pending: Pending, message: str, intent: str, tasks: list[Task], today: date, *,
                     new_task: bool = False) -> Pending | None:
    """A short reply that directly answers the open question, whatever the router called it."""
    if asks_a_question(message):
        return None
    slots = pending.slots
    text = message.strip().strip("\"“”").rstrip(".!").strip()
    current = next((task for task in tasks if task.id == slots.task_id), None)
    found: dict[str, Any] = {}
    if pending.intent == "update_task":
        named = _FIELD_ANSWER.match(text)
        field = _FIELD_KEYS[re.sub(r"s$", "", named["field"].casefold().split()[0])] if named else slots.field
        value = named["value"] if named else text
        answer = _answer(value, pending, today) if value else {}
        if field == "deadline" and "day" in answer:
            found = {"deadline": answer["day"]}
        elif field == "estimate_minutes" and "minutes" in answer:
            found = {field: answer["minutes"]}
        elif field in ("title", "notes") and value and intent in ("other", "question", pending.intent) and not new_task and (
                named or not is_new_request(message, tasks, today)) and len(value) <= (200 if field == "title" else 2000):
            found = {field: value, **({"append_notes": slots.append_notes is not False} if field == "notes" else {})}
        if named and not found and not value:
            found = {"field": field}
    else:
        answer = _answer(text, pending, today)
        clock = plan_time(text) if pending.intent in ("assign_task_date", "create_task") and not answer else None
        if clock:  # "friday at 3pm"
            answer = _answer(re.sub(rf"(?:\bat\s+|@\s*)?{re.escape(clock)}", " ", text, count=1, flags=re.IGNORECASE).strip(), pending, today)
        if "day" in answer and slots.date is None and pending.intent in ("assign_task_date", "remove_from_day"):
            found = {"date": answer["day"], **({"start_time": (clock_time(clock) or [None])[0]} if clock else {})}
        elif "day" in answer and pending.intent == "create_task" and slots.title:
            slot = "deadline" if slots.field == "deadline" else "date"
            found = {slot: answer["day"]} if getattr(slots, slot) is None else {}
        elif pending.intent == "start_timer" and slots.duration_minutes is None and ("minutes" in answer or "number" in answer):
            found = {"duration_minutes": answer.get("minutes") or answer.get("number")}
    if not found or (current and is_new_request(message, tasks, today, current=current) and not (
            _answer(text, pending, today) or pending.intent == "update_task" and _FIELD_ANSWER.match(text))):
        return None
    return merge(pending, pending.intent, Slots(**found))


def next_state(pending: Pending | None, intent: ActionIntent, grounded: Slots, message: str, tasks: list[Task],
               today: date) -> tuple[Pending, str]:
    """The request to evaluate and the words it may be filled from.

    A new request never inherits details from the open one, and a reply that is not an answer
    never fills the open question with a day or number it only mentions.
    """
    if pending is None or pending.intent != intent:
        return Pending(intent=intent, slots=grounded), message
    clearing = _clearing(_normal(message))
    if clearing and not clearing[0]:
        return merge(pending, intent, grounded), message  # "no deadline" while its date is asked.
    current = next((task for task in tasks if task.id == pending.slots.task_id), None)
    if is_new_request(message, tasks, today, current=current):
        return Pending(intent=intent, slots=grounded), message
    if current is None and pending.intent != "create_task":
        return merge(pending, intent, grounded), message
    values = grounded.model_dump(exclude={"date", "deadline", "estimate_minutes", "duration_minutes"}, exclude_none=True)
    return merge(pending, intent, Slots(**values)), ""


def is_offered(gate: Gate, choice: Choice) -> bool:
    """Whether a choice sent back by the browser is one the current records really offer."""
    return any(option["value"] == choice.value for option in (gate.choices or {}).get(choice.slot, []))


_FIELD_KEYS = {"title": "title", "name": "title", "note": "notes", "deadline": "deadline", "due": "deadline",
               "estimate": "estimate_minutes"}
_EVERY = re.compile(r"(?:(?:do|move|plan)\s+)?(?:both|all|every one|each)(?:\s+(?:of\s+)?(?:them|these|those|tasks|days))?(?:\s+please)?")


def answer_choice(pending: Pending, gate: Gate, message: str, db: Database, today: date) -> Pending | Literal["every"] | None:
    """Resolve "2", "the history one" or a planned day against freshly computed choices, without a model.

    Labels come from evaluate(), never from the browser.
    """
    said = _normal(message)
    if gate.choices:
        options = [(slot, option) for slot, offered in gate.choices.items() for option in offered]
        if _EVERY.fullmatch(said):
            return "every"
        index = ordinal_choice(message, len(options)) if len(gate.choices) == 1 else None
        if index is None and len(options) == 1 and re.fullmatch(r"(?:yes|yeah|yep|yup|sure|correct|right|ok|okay)(?:\s+(?:please|that one))?", said):
            index = 0
        if index is None:
            words = re.sub(r"\s+(?:one|task|project)$", "", re.sub(r"^(?:(?:the|that|this|in|from|under)\s+)+", "", said))
            labels = [_normal(option["label"]) for _, option in options]
            exact = [i for i, label in enumerate(labels) if words == label or words == _normal(options[i][1]["label"].split(" — ")[0])]
            within = exact or [i for i, label in enumerate(labels) if words and f" {words} " in f" {label.replace('/', ' ')} "]
            index = within[0] if len(within) == 1 else None
        if index is not None:
            return apply_choice(pending, Choice(slot=options[index][0], value=options[index][1]["value"]))
        # "the history one on monday": the reply's own day or duration replaces the earlier one.
        stated = _stated_values(pending.intent, message, today)
        words = next((words for words in stated_days(message, today, moving=True).named), None)
        rest = _without(message, words) if words else re.sub(r"\b(?:for\s+)?(?:\d+|an?|half)\s+(?:an?\s+)?(?:minutes?|mins?|hours?|hrs?)\b", " ", message)
        rest = re.sub(r"(?:\s|,)+(?:on|for|by|to)?\s*$", "", rest)
        if not stated or not rest or rest == message or is_new_request(message, list_tasks(db), today):
            return None
        chosen = answer_choice(pending, gate, rest, db, today)
        return merge(chosen, pending.intent, Slots(**stated)) if isinstance(chosen, Pending) else chosen
    slots = pending.slots
    if pending.intent == "assign_task_date" and slots.moving and slots.date and slots.task_id and gate.questions:
        with db.read() as conn:
            days = [day for day, _, _ in open_planned_days(conn, slots.task_id)]
        if _EVERY.fullmatch(said):
            return "every"
        index = ordinal_choice(message, len(days))
        words = re.sub(r"^(?:(?:the|from)\s+)+|\s+one$", "", message.strip().rstrip(".!"), flags=re.IGNORECASE)
        possible = {day.isoformat() for day in (parse_day(words, today), parse_day(words, today, past=True)) if day}
        # "monday" may be the one just gone or the next; the planned days decide.
        weekday = _WEEKDAYS.get(words.casefold())
        if weekday is not None:
            possible |= {day for day in days if date.fromisoformat(day).weekday() == weekday}
        matching = [day for day in days if day in possible]
        source = days[index] if index is not None else matching[0] if len(matching) == 1 else None
        if source is None and possible and not matching:
            source = min(possible)  # Not a planned day: evaluate says so and asks again.
        if source:
            return merge(pending, pending.intent, Slots(from_date=source))
    return None


def evaluate(db: Database, timer: TimerService | None, pending: Pending, today: date | None = None,
             message: str = "", reply: str = "", recent: Sequence[str] = ()) -> Gate:
    """Resolve records and check every required detail; never guess a missing one.

    Details are filled from the message. A reply already read into the pending details is only
    checked for things to mention, because "saturday" alone would name a different day.
    recent holds the tasks "it" may mean; empty when the message does not refer back to one.
    """
    spec = LIBRARY[pending.intent]
    values = pending.slots.model_dump()
    # Pending state comes back from the browser, so an unreadable day is simply asked again.
    if pending.intent == "create_task":
        values["field"] = None  # Set again below only while a deadline is the open question.
    source_day = parse_day(values["from_date"], date.today()) if values["from_date"] else None
    values["from_date"] = source_day.isoformat() if source_day else None
    questions: list[str] = []
    choices: dict[str, list[dict[str, str]]] = {}
    guessed = False
    tasks = list_tasks(db)
    by_id = {task.id: task for task in tasks}
    known = list_projects(db)
    projects = {project.id: project.name for project in known}
    finished = {project.id for project in known if project.completed_at is not None}
    meant = {project.id for project in without_finished_namesakes(known)}
    if today is None:
        from backend.domain.calendar import application_today
        today = application_today()[0]
    several: tuple[str, Days] | None = None  # A day the message leaves open.
    if "task" in spec.required and is_singular_reference(values["task"] or ""):
        # "it" was read from the memory of its own turn. After another subject it could mean either task.
        held = [values["task_id"]] if values["task_id"] else values["among"]
        if held and set(held) != set(recent):
            values["task"] = values["task_id"] = values["task_label"] = values["among"] = None

    def apart(task: Task) -> str:
        if sum(_normal(other.title) == _normal(task.title) for other in tasks) < 2:
            return ""
        planned: dict[str, list[date]] = {}
        for placement in list_placements(db):
            planned.setdefault(placement.task_id, []).append(placement.planned_date)
        return told_apart(task, tasks, {key: sorted(days) for key, days in planned.items()})

    def option(task: Task) -> dict[str, str]:
        extra = apart(task)
        return {"value": task.id, "label": _label(task, by_id, projects) + (f", {extra}" if extra else "")}

    referred = next(iter(re.findall(rf"\b{STAND_IN}\b", message)), None)
    if pending.intent == "create_task" and message:
        _fill_creation(values, message, list(projects.values()),
                       {task.title.casefold() for task in _possible_parents(tasks)}, today)
        several = _unplaced_days(values, message, today)
    elif message and pending.intent != "remove_from_day":  # day_removal already read the whole message.
        said_task = values["task"]
        values["task"] = referred or said_task
        several = _fill_change(values, pending.intent, message, tasks, today, projects)
        values["task"] = said_task if referred else values["task"]
    # A remembered task was already checked against any project the message names.
    if "task" in spec.required and not referred:
        _fill_locating_project(values, message, list(projects.values()))

    def resolve_project(missing: str) -> bool:
        """Resolve a named project to its ID. False means a question was asked."""
        if values["project_id"] is not None and values["project_id"] not in projects:
            values["project_id"] = None
        if values["project_id"] is not None or not values["project"]:
            return True
        known_names = {key: name for key, name in projects.items() if key in meant}
        found, certain = match_names(list(known_names.items()), values["project"], lambda item: item[1])
        # New tasks go to open projects. One certain finished match is kept, so the reply says why it is refused.
        usable = {key: name for key, name in known_names.items() if pending.intent != "create_task" or key not in finished}
        found = [item for item in found if item[0] in usable] or (found[:1] if certain else [])
        if len(found) == 1 and certain:
            values["project_id"] = found[0][0]
            return True
        short = _starts_one(values["project"], list(usable.values())) if not found else None
        if short:
            found, certain = [item for item in usable.items() if item[1] == short], False
        if not found:
            questions.append(f"I couldn't find a project named “{values['project']}”. {missing}")
            values["project"] = None
        else:
            questions.append(f"Several projects match “{values['project']}”. Which one?" if certain else
                             f"I couldn't find a project named “{values['project']}”. Did you mean one of these?")
            choices["project_id"] = [{"value": key, "label": name} for key, name in found[:MAX_CHOICES]]
        return False

    def offer_elsewhere(text: str, where: str) -> None:
        """The task exists, but not where the user said: say where, never act on it."""
        nonlocal guessed
        found, certain = match_names(tasks, text, lambda task: task.title)
        if not found or not certain:
            return
        places = sorted({projects.get(task.project_id, "") for task in found} - {""})
        if len(found) == 1 and places:
            questions.append(f"“{found[0].title}” is in {places[0]}, not {where}. Choose it below if you meant that task.")
        else:
            questions.append(f"Tasks matching “{text}” are in other projects. Choose one below if you meant it.")
        choices["task_id"] = [option(task) for task in found[:MAX_CHOICES]]
        guessed = True

    def resolve_task(slot: str, text_slot: str, pool: list[Task], prompt: str) -> None:
        nonlocal guessed
        if values[slot] is not None:
            if values[slot] not in by_id or by_id[values[slot]] not in pool:
                values[slot] = None
            else:
                if slot == "task_id":
                    values["task_label"] = _label(by_id[values[slot]], by_id, projects)
                return
        text = values[text_slot]
        if not text:
            if text_slot in spec.required:
                questions.append(QUESTIONS[text_slot])
            return
        if is_pronoun(text):
            possible = [task for task in pool if task.id in recent] if slot == "task_id" and is_singular_reference(text) else []
            if len(possible) == 1:
                values[slot] = possible[0].id
                values["task_label"] = _label(possible[0], by_id, projects)
                return
            if possible:
                questions.append(f"Which task do you mean by “{text}”?")
                choices[slot] = [option(task) for task in sorted(possible, key=lambda task: list(recent).index(task.id))]
                values["among"] = [task.id for task in possible]
                return
            # Nothing earlier in this chat says what "it" is.
            questions.append(f"I can't tell which task “{text}” means. {prompt}")
            values[text_slot] = None
            return
        found, certain = match_names(pool, text, lambda task: task.title)
        if not found:
            # "psych essay" when only Essay exists: offered, never assumed.
            inside = [task for task in pool if f" {_normal(task.title)} " in f" {_normal(text)} "]
            found = [task for task in inside if len(task.title) == max(len(other.title) for other in inside)]
            certain = not found
        if not found and slot == "task_id":
            # "the thanksgiving assignment": words in another order or partly right, so only offered.
            found = loose_matches(pool, text, lambda task: task.title)
            found.sort(key=lambda task: task.completed)
            certain = not found
        if len(found) > 1 and message:
            # "Reading in History": a project the user named narrows duplicates.
            said = f" {_normal(message)} "
            named = [task for task in found if f" {_normal(projects.get(task.project_id, ''))} " in said]
            if named and len({task.project_id for task in named}) == 1:
                found = named
                # Kept so a later answer is checked against the same choices.
                if slot == "task_id":
                    values["project_id"] = named[0].project_id
        if len(found) == 1 and certain:
            values[slot] = found[0].id
            if slot == "task_id":
                values["task_label"] = _label(found[0], by_id, projects)
        elif not found:
            in_project = slot == "task_id" and pending.intent != "create_task" and values["project_id"]
            if in_project and all(match_names(tasks, text, lambda task: task.title)):
                offer_elsewhere(text, projects[values["project_id"]])
            else:
                questions.append(f"I couldn't find a task matching “{text}”. {prompt}")
                values[text_slot] = None
        else:
            questions.append(f"Several tasks match “{text}”. Which one do you mean?" if certain else
                             f"I couldn't find “{text}”. Did you mean one of these?")
            choices[slot] = [option(task) for task in found[:MAX_CHOICES]]
            guessed = guessed or not certain
            if len(found) > MAX_CHOICES:
                questions.append(f"Showing {MAX_CHOICES} of {len(found)} matches; give a more exact title if yours is missing.")

    def ask_subtask_or_project() -> bool:
        """"under Reading" when only a subtask and an open project have that name. True means it was asked."""
        text = _normal(values["parent"] or "")
        if not text or values["parent_id"] or _UNDER_TASK.search(message):
            return False
        named = [task for task in _possible_parents(tasks) if _normal(task.title) == text]
        shared = [key for key, name in projects.items() if key in meant and key not in finished and _normal(name) == text]
        if len(named) != 1 or named[0].parent_id is None or not shared:
            return False  # A top-level task keeps winning over a project.
        if values["project_id"] in shared:
            values["parent"] = None  # The project was chosen.
            return False
        if values["project_id"] or _normal(values["project"] or text) != text:
            return False  # Another project was named, so this one is not meant.
        values["project"] = None  # Otherwise choosing the subtask would still name the project.
        questions.append(f"“{named[0].title}” is both a subtask and a project. Which one should the new task go in?")
        choices["parent_id"] = [option(named[0])]
        choices["project_id"] = [{"value": key, "label": f"{projects[key]} — project"} for key in shared[:MAX_CHOICES]]
        return True

    def resolve_parent() -> None:
        prompt = "Which existing task or subtask should it go under?"
        possible = _possible_parents(tasks)
        text = values["parent"]
        if text and not values["parent_id"] and not _certain(text, possible):
            usable = {task.id for task in possible}
            deepest, certain = match_names([task for task in tasks if task.id not in usable], text, lambda task: task.title)
            if deepest and certain:
                questions.append(f"“{deepest[0].title}” is already at the deepest level, so nothing can go under it. {prompt}")
                values["parent"] = None
                return
        resolve_task("parent_id", "parent", possible, prompt)

    if "task" in spec.required:
        named_project = values["project"]
        if resolve_project("Which project is the task in?"):
            pool = [task for task in tasks if task.project_id == values["project_id"]] if values["project_id"] else tasks
            resolve_task("task_id", "task", pool, "What is its exact title?")
        elif values["task"] and not values["task_id"]:
            offer_elsewhere(values["task"], f"“{named_project}”")
            if "task_id" in choices:
                values["project"] = named_project  # Kept so a later answer is checked against the same choices.
    if pending.intent == "create_task":
        if not ask_subtask_or_project() and (values["parent"] or values["parent_id"]):
            resolve_parent()
        resolve_project("Which project, or leave it in the default project?")
        if not values["title"]:
            questions.append(QUESTIONS["title"])
    if values["shift_days"] and values["task_id"]:
        task = by_id[values["task_id"]]
        if task.deadline:
            values["deadline"] = (task.deadline + timedelta(days=values["shift_days"])).isoformat()
        else:
            questions.append(f"“{task.title}” has no deadline to count from.")
            values["field"] = "deadline"
        values["shift_days"] = None
    if pending.intent == "start_timer" and values["task_id"] and by_id[values["task_id"]].completed:
        # Said before asking for minutes that could not be used.
        return Gate(Pending(intent=pending.intent, slots=Slots(**values), round=pending.round),
                    blocked=f"“{by_id[values['task_id']].title}” is already complete. Reopen it first if there is more to do.")
    asked_day = several is not None
    if several is not None:
        slot, days = several
        values[slot] = None
        questions.append(_which_day(days, today))
        values["field"] = "deadline" if slot == "deadline" else values["field"]
        asked = " or ".join(days.named)
        values["day_words"] = asked if len(asked) <= 40 else None  # A shortened date could name another day.
    if pending.intent == "carry_over_week" and values["date"] and parse_week(values["date"], today):
        values["date"] = None  # "next week" is where the work goes; the message says which week it leaves.
    planning = pending.intent in ("create_task", "assign_task_date")
    if planning and message:
        clock = plan_time(_without(message, values["title"], referred or values["task"], by_id[values["task_id"]].title if values["task_id"] else None))
        if clock is None and values["title"] and values["date"] and not re.search(r"[\"“]", message) and (inside := plan_time(values["title"])):
            stripped = re.sub(rf"\s+(?:at\s+|@\s*)?{re.escape(inside)}$", "", values["title"], flags=re.IGNORECASE)
            if stripped != values["title"]:
                values["title"], clock = stripped, inside  # The router copied "gym at 6pm" whole.
        read = clock_time(clock) if clock else None
        if read and values["date"] and clock_time(values["date"]):
            values["date"] = None  # The router copied "3pm" as if it were the day.
        if read and (pending.intent == "assign_task_date" or values["date"]):
            values["start_time"] = read[0]
        if pending.intent == "assign_task_date" and values["start_time"] and values["task_id"] and values["date"] is None and several is None and not (
                stated_days(message, today).mentioned):
            # A time alone belongs to the day it is planned on, or today.
            with db.read() as conn:
                planned_days = [day for day, _, _ in open_planned_days(conn, values["task_id"]) if day >= today.isoformat()]
            if not planned_days or today.isoformat() in planned_days:
                values["date"] = today.isoformat()
            elif len(planned_days) == 1:
                values["date"] = planned_days[0]
    if pending.intent == "remove_from_day" and values["task_id"]:
        gate = _removal(db, timer, pending, values, by_id[values["task_id"]].title, today, message)
        remembered = [memory_note(values["task"], by_id[values["task_id"]], projects)] if is_singular_reference(values["task"] or "") else []
        return replace(gate, notes=remembered)
    for slot in ("date", "deadline"):
        if values[slot] is None:
            continue
        text = values[slot]
        day = parse_day(text, today)
        conflict = weekday_conflict(text, today) if day is None else None
        earlier = day or (None if conflict else parse_day(text, today, past=True))
        label = "planned day" if slot == "date" and pending.intent == "create_task" else slot
        if conflict:
            questions.append(f"For the {label} “{text}”: {conflict} Which date do you mean?")
        elif slot == "date" and planning and earlier and earlier < today:
            questions.append(f"“{text}” has already passed ({_shown(earlier)}), and past days can't be planned. Which date should it be planned on?")
            day = None
        elif day is None:
            specific = day_question(text, today) or "Give a date like “November 12” or 2026-11-12."
            questions.append(f"I couldn't tell which {label} “{text}” means. {specific}")
        asked_day = asked_day or day is None
        values[slot] = day.isoformat() if day else None
        if day is None:
            values["day_words"] = text if day_question(text, today) else None
            if slot == "deadline":
                values["field"] = "deadline"
    if "date" in spec.required and values["date"] is None and not asked_day:
        asked_day = True
        questions.append(day_question(_outside_due(message, today), today) or day_question(values["day_words"] or "", today) or (
            "Which date should it move to? For example “Friday” or 2026-11-03." if values["moving"] else QUESTIONS["date"]))
    if pending.intent == "start_timer":
        duration = values["duration_minutes"]
        if duration is None or not 1 <= duration <= 180:
            values["duration_minutes"] = None
            limit = "A countdown can run for 180 minutes at most. " if duration and duration > 180 else (
                "I can't start a countdown later, only when you apply it. " if _LATER.search(message) else "")
            questions.append(limit + QUESTIONS["duration_minutes"])
    if pending.intent == "update_task" and not values["clear"] and not values["shift_days"] and not any(values[name] is not None for name in EDIT_FIELDS):
        if not asked_day:
            field = values["field"]
            questions.append((day_question(message, today) or day_question(values["day_words"] or "", today) if field == "deadline" else None)
                             or FIELD_QUESTIONS.get(field, QUESTIONS["change"]))
    # A day question on an edit is about its deadline, so a bare "friday" can answer it.
    if pending.intent == "update_task" and asked_day:
        values["field"] = "deadline"

    resolved = Pending(intent=pending.intent, slots=Slots(**values), round=pending.round)
    if pending.intent in TIMER_CONTROLS and values["task"] and timer is not None:
        active = timer.get().active_session
        named = re.sub(r"^(?:the|my)\s+", "", values["task"].strip(), flags=re.IGNORECASE)
        named = re.sub(r"\s+(?:timer|countdown|session)$", "", named, flags=re.IGNORECASE)
        general = is_pronoun(named) or named.casefold() in ("timer", "countdown", "session")
        if active is not None and not general and not all(match_names([active.task_title], named, lambda title: title)):
            return Gate(resolved, blocked=f"The current countdown is for “{active.task_title}”, not “{values['task']}”. "
                                          "Nothing was changed.")
    remembered = [memory_note(values["task"], by_id[values["task_id"]], projects)] if (
        "task" in spec.required and values["task_id"] and is_singular_reference(values["task"] or "")) else []
    notes = remembered + _notes(pending.intent, values, message or reply, tasks, projects, today)
    if questions:
        return Gate(resolved, questions=questions, choices=choices or None, notes=notes, guessed=guessed)
    if pending.intent == "complete_task" and not by_id[values["task_id"]].subtask_count:
        wanted = values["complete"] is not False
        if by_id[values["task_id"]].completed == wanted:
            return Gate(resolved, blocked=f"“{by_id[values['task_id']].title}” is already {'complete' if wanted else 'incomplete'}. Nothing needs to change.",
                        notes=remembered)
    if pending.intent == "carry_over_week":
        day = date.fromisoformat(values["date"]) if values["date"] else (
            today - timedelta(days=7) if re.search(r"\b(last|previous) week\b", message, re.IGNORECASE) else today)
        values = {**values, "week_start": (day - timedelta(days=day.weekday())).isoformat()}
    tool = spec.tool
    if pending.intent == "assign_task_date" and values["start_time"]:
        with db.read() as conn:
            here = next((key for day, key, _ in open_planned_days(conn, values["task_id"]) if day == values["date"]), None)
        if here:
            tool, values["placement_id"] = "set_start_time", here  # Already on that day: only the time changes.
    if pending.intent == "assign_task_date" and values["moving"]:
        with db.read() as conn:
            planned = open_planned_days(conn, values["task_id"])
        days = [day for day, _, _ in planned]
        # A task already on that day falls through to the "already planned" reply.
        if planned and values["date"] not in days:
            source = values["from_date"] if values["from_date"] else days[0] if len(days) == 1 else None
            if source not in days:
                listed = " and ".join(_shown(date.fromisoformat(day)) for day in days)
                wrong = f"It isn't planned on {_shown(date.fromisoformat(source))}. " if source else ""
                resolved.slots.from_date = None
                return Gate(resolved, notes=notes, questions=[
                    f"{wrong}“{by_id[values['task_id']].title}” is planned on {listed}. "
                    f"Which day should move to {_shown(date.fromisoformat(values['date']))}?"])
            values["placement_id"] = planned[days.index(source)][1]
    if pending.intent == "update_task":
        task = by_id[values["task_id"]]
        cleared = [name for name in values["clear"] or [] if getattr(task, name) not in (None, "")]
        if values["clear"] and not cleared and not any(values[name] is not None for name in EDIT_FIELDS):
            names = " or ".join(EDIT_NAMES[name] for name in values["clear"])
            return Gate(resolved, blocked=f"“{task.title}” has no {names}. Nothing needs to change.", notes=remembered)
        values["clear"] = cleared
        if values["notes"] is not None and values["append_notes"] and task.notes:
            values["notes"] = f"{task.notes}\n{values['notes']}"
            if len(values["notes"]) > NOTES_MAX_LENGTH:
                return Gate(resolved, blocked=f"“{task.title}” already has notes, and adding this would pass the "
                                              f"{NOTES_MAX_LENGTH:,}-character limit. Shorten it, or edit the notes in Plan.", notes=remembered)
    try:
        proposal = propose_action(db, timer, tool, _arguments(tool, values))
    except InvalidInput as exc:
        return Gate(resolved, blocked=exc.message, notes=remembered)
    timed = timer.get().active_session if tool == "finish_timer" and timer is not None and says_finished(message) else None
    if timed is not None and timed.task_id in by_id:
        try:  # "I just finished" may be about the task too, so the card offers both.
            proposal["alternative"] = propose_action(db, timer, "complete_task", {"task_id": timed.task_id, "complete": True})
        except InvalidInput:
            pass  # Already complete, or it can't be completed: only the countdown is left to stop.
    extra = apart(by_id[values["task_id"]]) if values["task_id"] else ""
    if extra:
        notes.append(f"Another task in the same place has this title; this one: {extra}.")
    return Gate(resolved, proposal=proposal, notes=notes)


def _removal(db: Database, timer: TimerService | None, pending: Pending, values: dict[str, Any], title: str, today: date, message: str) -> Gate:
    """Which planned day to take the task off. Only days it is really planned on are offered."""
    with db.read() as conn:
        planned = open_planned_days(conn, values["task_id"])
    days = {day: key for day, key, _ in planned}
    said, chosen = values["date"], None
    if said:
        wanted = [day.isoformat() for day in (parse_day(said, today), parse_day(said, today, past=True)) if day]
        week = None if wanted else parse_week(said, today)
        chosen = next((day for day in wanted if day in days), None)
        if chosen is None and wanted and not re.search(r"\d", message):
            # "monday" on a Wednesday may be the one just past.
            chosen = next((day for day in ((date.fromisoformat(wanted[0]) - timedelta(days=7)).isoformat(),) if day in days), None)
        if week:
            inside = [day for day in days if week[0].isoformat() <= day <= week[1].isoformat()]
            chosen = inside[0] if len(inside) == 1 else None
    elif len(days) == 1:
        chosen = next(iter(days))
    values["date"] = chosen
    resolved = Pending(intent=pending.intent, slots=Slots(**values), round=pending.round)
    if not days:
        return Gate(resolved, blocked=f"“{title}” isn't planned on an open day, so there is nothing to take off.")
    if chosen is None:
        listed = " and ".join(_shown(date.fromisoformat(day)) for day in days)
        wrong = "" if said is None or parse_week(said, today) else "It isn't planned on that day. "
        return Gate(resolved, questions=[f"{wrong}“{title}” is planned on {listed}. Which day should it come off?"], days=list(days))
    try:
        proposal = propose_action(db, timer, "remove_from_day", {"task_id": values["task_id"], "placement_id": days[chosen]})
    except InvalidInput as exc:
        return Gate(resolved, blocked=exc.message)
    return Gate(resolved, proposal=proposal)


def _arguments(intent: str, values: dict[str, Any]) -> dict[str, Any]:
    """Map sufficient details onto the tool's fixed schema."""
    if intent == "create_task":
        names = ("title", "project_id", "parent_id", "notes", "deadline", "estimate_minutes")
        planned = {"planned_date": values["date"], **({"start_time": values["start_time"]} if values["start_time"] else {})} if values["date"] is not None else {}
        return {**{name: values[name] for name in names if values[name] is not None}, **planned}
    if intent == "update_task":
        return {"task_id": values["task_id"], **{name: values[name] for name in EDIT_FIELDS if values[name] is not None},
                **{name: None for name in values["clear"] or []}}
    if intent == "assign_task_date":
        moved = {"placement_id": values["placement_id"]} if values.get("placement_id") else {}
        timed = {"start_time": values["start_time"]} if values["start_time"] else {}
        return {"task_id": values["task_id"], "date": values["date"], **moved, **timed}
    if intent == "set_start_time":
        return {"task_id": values["task_id"], "placement_id": values["placement_id"], "start_time": values["start_time"]}
    if intent == "complete_task":
        return {"task_id": values["task_id"], "complete": values["complete"] is not False}
    if intent == "start_timer":
        return {"task_id": values["task_id"], "duration_minutes": values["duration_minutes"]}
    if intent == "carry_over_week":
        return {"week_start": values["week_start"]}
    return {}
