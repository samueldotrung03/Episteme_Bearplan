"""Direct answers: common, fully specified questions answered by code without a model.

The orchestrator supplies only a topic and details it copied from the message
(already checked against the message text). Filters such as day versus week,
incomplete versus complete, or subtasks are recognized here from the user's own
words. When anything is unclear the caller falls back to a model specialist, so
a direct answer is never a guess. Each answer reuses the bounded read tools, so
its source cards hold the same exact records the model would have seen.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
import re
from typing import Any, Literal

from backend.domain.assistant_tools import duration, read_tool
from backend.domain.calendar import application_today
from backend.domain.errors import InvalidInput
from backend.domain.planning import list_placements
from backend.domain.projects import list_projects
from backend.domain.request_words import (
    _normal, day_question, find_day, has_stand_in, is_pronoun, match_names, parse_day, parse_week, stand_in,
)
from backend.domain.statistics import get_statistics
from backend.domain.study import due_summary
from backend.domain.tasks import Task, list_tasks
from backend.domain.timer import TimerService
from backend.storage.db import Database

_WEEK = re.compile(r"\bweek(ly)?\b")
# Day or period words that no rule turned into one date. An answer without them
# would silently cover another period, so these questions go to a specialist.
_PERIOD = re.compile(
    r"\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|today|tonight|tomorrow|yesterday|weekends?|months?|years?|days"
    r"|(?:every|each)\s+day|last|previous|next|following|ago|since|between|until|till|before|after|within)\b"
    r"|\b\d{1,2}/\d{1,2}\b")
_NEXT_DEADLINE = re.compile(r"\bnext\s+(?:deadlines?|due|assignments?|tasks?|things?|one)\b|\bdue\s+next\b")
_TOTAL = re.compile(r"\b((?:in )?total|all[- ]time|overall|altogether|so far|ever)\b")
_NOT_DONE = r"(?:not|\w+n't)(?:\s+(?:i|we|been|yet|got|gotten))*\s+(?:done|completed?|finish(?:ed)?)"
_INCOMPLETE = re.compile(
    rf"\b(incomplete|unfinished|open|remain(?:s|ing|ed)?|left|to ?do|pending|outstanding|{_NOT_DONE})\b")
# The words that limit a day to unfinished work; "to do" and "open" are too common there.
_REMAINS = re.compile(rf"\b(?:incomplete|unfinished|remain(?:s|ing|ed)?|left|still|pending|outstanding|{_NOT_DONE})\b")
_COMPLETE = re.compile(r"\b(done|complete|completed|finished)\b")
_NO_DEADLINE = re.compile(r"\b(?:(?:(?:with|have|has)\s+)?no|without|missing|(?:not|\w+n't)\s+have)\s+(?:(?:an?|any)\s+)?"
                          r"(?:deadlines?|due\s+dates?)\b")
_PLANNED = re.compile(r"\b(?:plan(?:s|ned|ning)?|scheduled?|agenda)\b")
_NOT_PLANNED = re.compile(r"\b(?:(?:not|\w+n't)\s+(?:(?:yet|been)\s+)*(?:planned|scheduled)|unplanned|unscheduled)\b")
_SUBTASKS = re.compile(r"\bsub-?tasks?\b")
_TOP_LEVEL = re.compile(r"\b(top[- ]level|parent|main)\s+tasks?\b")
_LIST = re.compile(r"\b(list|show|check|which|what|all|my|how many)\b")
_DUE = re.compile(r"\b(due|deadlines?|overdue)\b")
_TODO = re.compile(r"\b(to-?dos?|tasks?|assignments?|due|deadlines?)\b")
_TITLED = re.compile(r"\b(?:titled|named|called)\s+[\"“']?(.+?)[\"”']?(?=\s+(?:and|in|from|with)\b|[.?!,;]|$)", re.IGNORECASE)


_TIME_WORDS = re.compile(r"\b(time|hours?|minutes?|worked|work|tracked|spent|saved|sessions?|focus)\b")


def correct_topic(topic: str | None, message: str) -> str | None:
    """Deadline questions are task questions. Measured Nov 12 with router-v9: qwen3:8b
    filed "What is due soonest?" and "what is due next week" under time."""
    said = message.casefold()
    if topic == "time" and _DUE.search(said) and not _TIME_WORDS.search(said):
        return "tasks"
    return topic


@dataclass
class Direct:
    answer: str
    sources: list[dict[str, Any]]
    # The tasks this answer names or lists; None when it is not about tasks at all. Empty after a close
    # spelling: the user has not confirmed that task, so "it" must not mean it.
    about: tuple[str, ...] | None = None


def _ids(*lists: list[dict]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(item.get("task_id") or item["id"] for items in lists for item in items))


# Explicit Study timing requests only. A recognized stem with an unsupported
# date, action or extra instruction must not fall through to task proposals.
_STUDY_STEM = re.compile(
    r"^(?:what(?:'s| is) due (?:in study|for study(?: review)?|for review in study)"
    r"|(?:what|how many) (?:study cards|flashcards) are due)\b"
)
_STUDY_WHEN = re.compile(r"(?: for review)?(?: today| now)?")
_STUDY_PLAN = re.compile(
    r"(?: for review)?(?: today| now)? and how "
    r"(?:does it|do (?:they|reviews)) fit (?:in|into) today(?:'s plan)?"
)
_STUDY_CHANGE = re.compile(
    r"^(?:please )?(?:mark|rate|review|archive|reveal|create|schedule|edit|show|list|delete|answer)\b"
    r"\s+(?:(?:my|the|our|a|all|due|these|those|this|that|some|new)\s+)*"
    r"(?:study cards?|flashcards?)\b"
)


def study_request(message: str) -> Literal["due", "plan", "unsupported"] | None:
    """Recognize a small no-action path without handing Study to the model."""
    said = " ".join(message.casefold().replace("’", "'").strip().rstrip("?.").split())
    stem = _STUDY_STEM.match(said)
    if not stem:
        return "unsupported" if _STUDY_CHANGE.match(said) else None
    tail = said[stem.end():]
    if _STUDY_WHEN.fullmatch(tail):
        return "due"
    if _STUDY_PLAN.fullmatch(tail):
        return "plan"
    return "unsupported"


def study_answer(db: Database, *, include_plan: bool, now: datetime) -> Direct:
    summary = due_summary(db, now=now)
    sources = _source("get_study_due_summary", {}, summary.model_dump())
    lines = [
        f"Study: {_count(summary.due_now, 'card')} due now; "
        f"{summary.due_later_today} more due later today.",
    ]
    if summary.next_due_today:
        next_due = datetime.fromisoformat(summary.next_due_today)
        clock_and_offset = next_due.isoformat(timespec="minutes").split("T", 1)[1]
        # At a DST transition the later card can have a different offset
        # from the as-of instant's service-local timezone label.
        lines.append(f"Next later review: {clock_and_offset[:5]} (UTC{clock_and_offset[5:]}).")
    about = None
    if include_plan:
        plan = _show_plan(db, application_today(now)[0], now)
        sources += plan.sources
        about = plan.about
        lines.append(plan.answer)
        if summary.due_now or summary.due_later_today:
            lines.append("If you want to review today, set aside a separate block around your planned work. "
                         "I haven't changed the plan or checked for free time.")
    return Direct("\n".join(lines), sources, about)


def _day(value: str) -> str:
    return f"{date.fromisoformat(value).strftime('%a')} {value}"


def _task_line(item: dict) -> str:
    where = item.get("project_name") or ""
    if item.get("parent_title"):
        where = f"{where} / {item['parent_title']}" if where else item["parent_title"]
    due = f", due {item['deadline']}" if item.get("deadline") else ""
    state = "complete" if item.get("completed") else "incomplete"
    return f"• {item['title']}" + (f" — {where}" if where else "") + f" ({state}{due})"


def _source(tool: str, arguments: dict, data: dict) -> list[dict]:
    return [{"tool": tool, "arguments": arguments, "data": data}]


class _Unclear(Exception):
    """The question is recognized but not fully specified, so a model specialist must handle it."""


# Words that never narrow a question. Any other word that a rule did not handle
# ("christmas", "biology", "urgent", "not") limits the answer in a way code cannot
# honor, so the question goes to a specialist.
_PLAIN = frozenset(
    "a an the my our me i i'm i've i'd we we've you your us their what whats which that are is was were am be been being do "
    "does did doing have has had got get gotten can could should will would need want to of in for on at by with and also as "
    "so ok okay hey hi hello please thanks thank just only show list check tell give see find look looks like about how many "
    "much there all any anything everything something some now currently current right still yet already task tasks todo "
    "todos to-do to-dos assignment assignments homework thing things item items stuff work project projects let know across".split())
_DUE_WORDS = re.compile(r"\b(?:due|deadlines?|dates?|up(?:coming)?|coming|soon(?:est)?|first|earliest|next|late|behind|schedule)\b")
_TIME_SAID = re.compile(r"\b(?:time|hours?|minutes?|long|active|sessions?|spen[dt]|spending|work(?:ed|ing)|stud(?:y|ied|ying)"
                        r"|focus(?:ed|ing)?|track(?:ed)?|log(?:ged)?|saved?|take|took|put)\b")
_DONE_SAID = re.compile(r"\b(?:finish(?:ed)?|completed?|done|accomplish(?:ed)?)\b")
_PLAN_SAID = re.compile(r"\b(?:plan(?:s|ned|ning)?|scheduled?|agenda|day|up|happening)\b")
_PART_OF_DAY = re.compile(r"\b(?:morning|afternoon|evening|night|tonight|noon|midnight|\d{1,2}\s*[ap]m|\d{1,2}:\d\d|at\s+\d{1,2})\b")


def _understood(message: str, *handled: re.Pattern[str] | str | None) -> None:
    """Raise unless every word is plain or was handled: a pattern, or exact words such as a day or project."""
    rest = message.casefold()
    if re.search(r"\b(?:how many|which|what) projects?\b", rest):
        raise _Unclear  # These answers list tasks.
    for part in handled:
        if isinstance(part, str):
            rest = re.sub(rf"(?<!\w){re.escape(part.casefold())}(?!\w)", " ", rest)
        elif part is not None:
            rest = part.sub(" ", rest)
    if any(word not in _PLAIN for word in re.findall(r"\w+(?:['-]\w+)*", rest.replace("'s", " "))):
        raise _Unclear


def _day_said(message: str, today: date, *, whole_day: bool = False) -> str | None:
    """The stated day's words. A part of the day limits the answer unless only whole days exist (deadlines)."""
    found = find_day(message, today, past=True)
    if found and not whole_day and _PART_OF_DAY.search(found[0].casefold()):
        raise _Unclear
    return found[0] if found else None


def answer(db: Database, topic: str | None, message: str, *, task: str | None = None,
           project: str | None = None, day_words: str | None = None, now: datetime,
           timer: TimerService | None = None) -> Direct | None:
    """Return a direct answer, or None when a model specialist should handle it."""
    message = message.replace("’", "'")
    said = message.casefold()
    # The router often omits details on questions; read them from the user's words.
    titled = _TITLED.search(message)
    task = task or (titled.group(1).strip() if titled else None)
    today = application_today(now)[0]
    named = _mentioned_projects(db, said)
    if len(named) > 1:
        return _each_project(db, topic, message, named, task=task, day_words=day_words, now=now, timer=timer)
    if task and ("week" in task.casefold() or parse_day(task, today, past=True) or day_question(task, today)):
        task = None  # Day and week words are never title search words (A-01: "next week" was searched as a title).
    try:
        # A day inside a week ("friday next week") is that day, not the whole week.
        week = None if find_day(message, today, past=True) else parse_week(said, today)
        if week and _PERIOD.search(said.replace(week[2], " ")):
            return None  # "friday and next week": neither one day nor one week.
        project = named[0] if named else project
        found = _specific(db, topic, message, task, project, week, now, timer)
        if found is not None:
            return found
        if week and not task and topic == "plan" and not _TODO.search(said):
            if project:
                return None
            _understood(message, week[2], _PLAN_SAID)
            return _show_plan(db, week[0], now, week=True)
        if week and not task and (topic in ("tasks", "plan") or (_TODO.search(said) and (topic != "time" or _DUE.search(said)))):
            return _week(db, message, week, project, now)
        if project and topic in ("plan", "time"):
            return None  # Plans and time totals have no project filter; a specialist must scope them.
        if topic == "plan":
            return _plan(db, message, day_words, now)
        if topic == "time":
            if week and _SPENT.search(said) and not _DUE.search(said) and not _NOT_YET_WORKED.search(said):
                return _week_time(db, message, week, project, now)
            return _time(db, message, day_words, now)
        if topic == "tasks":
            return _tasks(db, message, task, project, now)
    except (InvalidInput, _Unclear):
        return None  # e.g. an unknown project name: let the specialist explain or ask.
    return None


def _each_project(db: Database, topic: str | None, message: str, names: list[str], **details: Any) -> Direct | None:
    """"in History and Biology": the same question for each project, or None."""
    between = r"(?:\s*,\s*(?:and\s+)?|\s+(?:and|or)\s+(?:in\s+|for\s+)?|\s*&\s*)"
    joined = re.search(between.join(re.escape(name) for name in names), message, re.IGNORECASE)
    if joined is None:
        return None  # e.g. "the History essay in Biology": the names are not one list.
    parts = [answer(db, topic, message[:joined.start()] + name + message[joined.end():], **details) for name in names]
    if any(part is None or not part.sources for part in parts):
        return None
    listed = [part.about for part in parts if part.about is not None]
    return Direct("\n".join(part.answer for part in parts), [source for part in parts for source in part.sources],
                  tuple(dict.fromkeys(task_id for about in listed for task_id in about)) if listed else None)


# ------------------------------------------------------------------ questions recognized from their own words

_FLASHCARDS = re.compile(r"\b(flash-?cards?|study cards?|in study)\b")
_COUNTDOWN = re.compile(
    r"\bhow (?:much (?:more )?time|long|many (?:more )?minutes)\b.*\b(?:left|remain(?:s|ing)?|to go)\b"
    r"|^(?:the )?(?:time|minutes) (?:left|remaining)\b"
    r"|^(?:is|when|what)\b.*\b(?:timer|countdown)\b.*\b(?:running|active|status|left|ends?|finish(?:es)?|done|over)\b")
_NOT_COUNTDOWN = re.compile(r"\b(due|deadlines?|until|till|before|week|total)\b")
_NEXT_UP = re.compile(
    r"(?:(?:so|ok|okay|and)\s+)?(?:what(?:\s?s| is)?(?: up)? next|next (?:task|up|thing)"
    r"|what(?:\s?s| is) (?:my |the )?next (?:task|thing|item)"
    r"|what (?:should|do|can) i (?:do|work on|start|have) (?:next|now)|what do i have next)"
    r"(?: (?:on|in) (?:my |the |today s )?(?:plan|list))?(?: (?:for )?today)?")
_FREE = re.compile(r"\bam i\s+(?:\w+\s+)?(?:free|available|busy|open)\b"
                   r"|\bdo i have\s+(?:(?:any|some)\s+)?(?:free\s+)?time\b(?!\s+left)")
_FREE_TIME = re.compile(r"\b(?:free|available|availability|busy)\b")
_NOT_FREE_TIME = re.compile(r"\b(?:tasks?|titled|named|called|planned|spen[dt]|worked)\b")
_STREAK = re.compile(r"\bstreaks?\b")
_SESSION = r"(?:sessions?|countdowns?|pomodoros?)\b"
_ONE_SESSION = re.compile(
    rf"\b(?:longest|shortest|biggest|smallest|average|avg|mean|median|typical|usual|(?:most\s+)?recent|latest)\b.*\b{_SESSION}"
    rf"|\b(?:last|previous|first)\s+(?:(?:focus|study|work|saved|timer)\s+)?{_SESSION}"
    rf"|\b{_SESSION}.*\b(?:on average|usually|typically)\b"
    r"|\baverage\b.*\b(?:time|hours?|minutes?|work|focus|day|week)\b")
_STATUS = r"(?:done|complete[d]?|finished|incomplete|unfinished|still open)"
_STATUS_OF = (
    re.compile(rf"(?:(?:so|and|ok)\s+)?(?:is|are|was|were)\s+(?P<x>.+?)\s+(?:(?:marked|all|already|not)\s+)*{_STATUS}(?:\s+(?:yet|already|now))?"),
    re.compile(r"(?:(?:so|and|ok)\s+)?(?:did|have|has)\s+(?:i|we)\s+(?:(?:already|ever)\s+)?(?:finish(?:ed)?|complete[d]?|done|do)\s+(?:with\s+)?"
               r"(?P<x>.+?)(?:\s+(?:yet|already))?"),
    re.compile(r"(?:(?:so|and|ok)\s+)?am\s+i\s+(?:done|finished)\s+with\s+(?P<x>.+?)(?:\s+(?:yet|already))?"),
)
_FINISHED = re.compile(
    r"\b(?:did|have) (?:i|we)\b(?:\s+(?!do\b)\w+){0,3}?\s+(?:finish(?:ed)?|complete[d]?|done|accomplish(?:ed)?)\b"
    r"|\bi(?:'ve| have)?(?: already)? (?:finished|completed|accomplished)\b"
    r"|\b(?:was|were|are|got|been) (?:finished|completed?|done)\b")
_NOT_FINISHED = re.compile(r"n't\b|\b(?:not|unfinished|incomplete|everything|all)\b")
_SOME_WORK = re.compile(r"\b(?:how many|what|which|anything|any|tasks?|list|show)\b")
_SPENT = re.compile(r"\b(?:how (?:much|long|many (?:hours|minutes))|time (?:spent|saved|tracked|logged)|hours)\b")
_WORKED = re.compile(r"\b(?:did|have i|has|spent|worked|studied|focused|saved|tracked|logged|took)\b")
_WORK_VERB = re.compile(r"\b(?:spen[dt]|spending|work(?:ed|ing)?|stud(?:y|ied|ying)|focus(?:ed|ing)?|track(?:ed)?"
                        r"|log(?:ged)?|saved?|take|took|put)\b")
_NOT_YET_WORKED = re.compile(r"\b(?:should|will|can|could|would|need|going to|estimated?)\b")
_SPENT_ON = (
    re.compile(r"\bhow (?:long|much time) did\s+(?P<x>(?!i\b|we\b).+?)\s+take\b", re.IGNORECASE),
    re.compile(r"\b(?:on|for|in|into|doing|with)\s+(?P<x>.+)$", re.IGNORECASE),
    re.compile(r"\b(?:study|studied|studying)\s+(?P<x>.+)$", re.IGNORECASE),
)
_TOTAL_SAID = re.compile(r"\b(?:in total|so far|overall|altogether|all[- ]time)\b|[\s,]*\b(?:ever|already|yet|total)[\s?.!]*$",
                         re.IGNORECASE)
_BEHIND = re.compile(r"\b(?:am i|are we)\s+(?:(?:falling|running|getting)\s+)?behind\b")
_OVERDUE = re.compile(rf"\b(?:overdue|past due|missed (?:a |any |my )?deadlines?)\b|{_BEHIND.pattern}")
_DID_WORK = re.compile(r"\b(?:what (?:did|have) (?:i|we) (?:do|done)|(?:did|have) (?:i|we) (?:do|done|get) (?:anything|something|much|any work)(?: done)?)\b")
_HOW_MANY = re.compile(r"\bhow many\b.*\b(?:(?:sub-?)?tasks?|to-?dos?|assignments?|things|items)\b")
_IN_PROJECT = re.compile(r"(?:(?:so|and|ok)\s+)?(?:(?:what(?:\s?s| is| are)?|show(?: me)?|list)(?: (?:all|everything|(?:the |my )?tasks))?"
                         r"|what (?:tasks )?(?:do i have|are|is there))(?: (?:in|for|under))? (?:the |my )?(?P<x>.+?)(?: project)?")
_PLANNED_WHEN = (
    re.compile(r"(?:(?:so|and|ok)\s+)?(?:when|(?:what|which) days?)\s+(?:is|are|am i doing|did i (?:plan|schedule)|have i (?:planned|scheduled))\s+"
               r"(?P<x>.+?)(?:\s+(?:planned|scheduled))?(?:\s+(?:for|on))?"),
    re.compile(r"(?:(?:so|and|ok)\s+)?(?:is|are)\s+(?P<x>.+?)\s+(?:already\s+)?(?:planned|scheduled)(?:\s+(?:yet|already|for|on))*"),
    re.compile(r"(?:(?:so|and|ok)\s+)?have\s+i\s+(?:already\s+)?(?:planned|scheduled)\s+(?P<x>.+?)(?:\s+(?:yet|already|for|on))*"),
)
_DUE_OF = tuple(re.compile(pattern, re.IGNORECASE) for pattern in (
    r"\b(?:deadlines?|due dates?)\s+(?:for|of|on)\s+(?P<x>.+)$",
    r"\bwhen(?:'s| is| are| was| were)\s+(?P<x>.+?)\s+due\b",
    r"^(?:(?:so|and|ok)\s+)?(?:is|are|was|were)\s+(?P<x>.+?)\s+(?:due|overdue|past due)\b",
    r"\bdo(?:es)?\s+(?P<x>.+?)\s+have\s+an?\s+(?:deadline|due date)\b",
    r"\b(?:when|what)(?:'s| is)\s+(?P<x>.+?)(?:'s)?\s+(?:deadline|due date)\b",
    r"\b(?:until|till|before)\s+(?P<x>.+?)\s+(?:is|are)\s+due\b",
    r"\bwhen do i (?:have|need) to (?:finish|submit|turn in|hand in|complete)\s+(?P<x>.+)$",
))
# Words that point at work in general, so they never name one task.
_GENERAL = frozenset(
    "the a an any all my our some there these those other next first last incomplete unfinished open many much how of "
    "what s which is are i do have for on in by due overdue late soon else thing things anything something everything "
    "nothing task tasks subtask subtasks assignment assignments homework work working stuff item items deadline "
    "deadlines project projects one ones studying study date dates soonest saved active time".split())


def _is_general(words: str, db: Database) -> bool:
    if any(item.title.casefold() == words.strip().casefold() for item in list_tasks(db)):
        return False  # A task may really be titled "Homework".
    return all(word in _GENERAL for word in _normal(words).split())


def _points_back(words: str) -> bool:
    """"it" or "that task": one task named earlier, which this message alone cannot identify."""
    return is_pronoun(words) and not re.search(r"\b(?:tasks|things|items|ones)$", _normal(words))


def asks_about(message: str, words: str, today: date) -> bool:
    """Whether the message is a question answered here whose subject is exactly these words."""
    message = message.replace("’", "'")
    said = message.casefold()

    def named(patterns: tuple[re.Pattern[str], ...], text: str, *, whole: bool) -> bool:
        found = next((match for pattern in patterns if (match := pattern.fullmatch(text) if whole else pattern.search(text))), None)
        return found is not None and found["x"].strip(" ?.!,").casefold() == words.casefold()

    if named(_STATUS_OF, _normal(message), whole=True):
        return True
    stated, week = find_day(message, today, past=True), parse_week(said, today)
    rest = _without(message, stated[0] if stated else week[2] if week else "")
    if _DUE.search(said) or _OVERDUE.search(said) or re.search(r"\bwhen do i (?:have|need) to\b", said):
        return named(_DUE_OF, message, whole=False) and not re.search(r"\bdue to\b", said)
    if _PLANNED.search(said):
        return named(_PLANNED_WHEN, _normal(rest), whole=True)
    if _SPENT.search(said) and _WORK_VERB.search(said) and _WORKED.search(said) and not _NOT_YET_WORKED.search(said):
        return named(_SPENT_ON, _TOTAL_SAID.sub(" ", rest).strip(" ?.!,"), whole=False)
    return False


def _without(message: str, words: str) -> str:
    start = message.casefold().find(words.casefold())
    return message if start < 0 else message[:start] + " " + message[start + len(words):]


def _when(message: str, today: date, *, looking_back: bool = False) -> date | Direct | None:
    """The day a question states, or a question about it; None when it states none.

    Raises _Unclear for day words no rule understands, so no caller falls back to today.
    """
    said = message.casefold()
    found = find_day(message, today, past=True)
    if found is None:
        question = None if parse_week(said, today) else day_question(message, today)
        if question:
            return Direct(question, [])
        if _PERIOD.search(_NEXT_DEADLINE.sub(" ", said)):
            raise _Unclear
        return None
    words, day = found
    if day > today and (looking_back or re.search(r"\b(?:was|were)\b", said)):
        # "what did I do friday" looks back, but a bare weekday parses forward.
        earlier = parse_day(f"last {words}", today, past=True)
        if earlier is None and not re.search(r"\d{4}", words):
            earlier = parse_day(f"{words} {day.year - 1}", today, past=True)
        if looking_back:
            if earlier is None or earlier > today:
                raise _Unclear
            return earlier
        if earlier is not None:
            return Direct(f"Do you mean {_day(earlier.isoformat())} or {_day(day.isoformat())}?", [])
    return day


def _specific(db: Database, topic: str | None, message: str, task: str | None, project: str | None,
              week: tuple[date, date, str] | None, now: datetime, timer: TimerService | None) -> Direct | None:
    """Questions whose own words fix the answer, whatever topic the router chose."""
    said = message.casefold()
    if _STREAK.search(said) and not _DUE.search(said) and not _SPENT.search(said):
        return Direct("I can't read your streak from chat. Open Stats to see it.", [])
    if _ONE_SESSION.search(said):
        # Measured Dec 22: the model gave the 45-minute total as the longest session.
        return Direct("I can only give saved time totals per day and per task, not single sessions or averages. Open Stats for more.", [])
    status = _status(db, message, project, week, now)
    if status is not None:
        return status
    asks_time = (_SPENT.search(said) and _WORK_VERB.search(said) and _WORKED.search(said)
                 and not _NOT_YET_WORKED.search(said) and not _DUE.search(said))
    cards = _FLASHCARDS.search(said)
    titles = [item.title.casefold() for item in list_tasks(db)] if cards else []
    if cards and cards[0] not in titles and not (asks_time and any(cards[0] in title for title in titles)):
        return None  # Study cards, unless the user has a task about flashcards.
    planned = _planned(db, message, project, week, now)
    if planned is not None:
        return planned
    inside = _IN_PROJECT.fullmatch(_normal(message)) if project else None
    if inside and inside["x"] == _normal(project):
        return _task_list(db, "incomplete", "any", project, now)
    if _COUNTDOWN.search(said) and not _NOT_COUNTDOWN.search(said):
        if timer is None or _when(message, application_today(now)[0]) is not None:
            raise _Unclear  # "time left today" is about the day, not the countdown.
        return _countdown(db, message, timer)
    if _NEXT_UP.fullmatch(_normal(said)):
        return _next_up(db, now)
    if _FREE.search(said) or (_FREE_TIME.search(said) and not _NOT_FREE_TIME.search(said) and not _DUE.search(said)
                              and not any(_FREE_TIME.search(item.title.casefold()) and item.title.casefold() in said
                                          for item in list_tasks(db))):
        return _availability(db, message, week, now)
    if asks_time:
        found = _time_spent(db, message, task, project, week, now)
        if found is not None:
            return found
    if _DID_WORK.search(said):
        return _day_done(db, message, project, week, now)
    if _FINISHED.search(said) and not _NOT_FINISHED.search(said) and not re.search(r"\bhow (?:much|long)\b", said):
        found = _finished(db, message, topic, project, week, now)
        if found is not None:
            return found
    if _REMAINS.search(said) and not _DUE.search(said) and not re.search(r"\b(?:time|hours?|minutes?|sessions?)\b", said):
        day = None if week or task else _when(message, application_today(now)[0])
        if isinstance(day, Direct):
            return day
        if day is not None:
            return _left_on(db, message, day, project, now)
        if not week and _HOW_MANY.search(said) and _INCOMPLETE.search(said):
            return _tasks(db, message, task, project, now)
    if _DUE.search(said) or _OVERDUE.search(said) or re.search(r"\bwhen do i (?:have|need) to\b", said):
        if topic == "time" and _TIME_WORDS.search(said):
            return None
        return _due(db, message, topic, task, project, week, now)
    return None


def _quote(words: str) -> str:
    words = " ".join(words.split())
    return f"“{words if len(words) <= 80 else words[:79] + '…'}”"


def _closest(words: str, titles: list[str]) -> str:
    """Said before an answer about a title that is only close to the user's words."""
    which = f"title is {_quote(titles[0])}." if len(titles) == 1 else "titles are below."
    return f"I found no task called {_quote(words)}. The closest {which}\n"


def _listed(lines: list[str], total: int) -> str:
    text = lines[0] if len(lines) == 1 else "\n".join(f"• {line}" for line in lines)
    return text + (f"\nShowing {len(lines)} of {total} matching tasks." if total > len(lines) else "")


def _countdown(db: Database, message: str, timer: TimerService) -> Direct:
    session = timer.get().active_session
    if session is None:
        return Direct("No countdown is running, so there is no time left to report.", [])
    subject = re.search(r"\b(?:on|for|in|of)\s+(?P<x>.+?)[\s?.!]*$", message, re.IGNORECASE)
    words = subject["x"] if subject else ""
    other = ""
    if words and not is_pronoun(words) and not re.search(r"\b(?:timer|countdown|session|clock|pomodoro)\b", words, re.IGNORECASE):
        if _is_general(words, db):
            raise _Unclear  # "minutes left on my tasks" is not about the countdown.
        found, certain = match_names([session], words, lambda item: item.task_title)
        if not found or not certain:
            other = f"The current countdown is not for {_quote(words)}.\n"
    title = _quote(session.task_title)
    left = duration(round(session.remaining_seconds) * 1_000_000)
    length = f"{session.duration_minutes} min countdown"
    if session.state == "running":
        text = f"{left} left on {title} ({length}, running)."
    elif session.state == "paused":
        text = f"The countdown for {title} is paused with {left} left ({length})."
        if session.review_reason:
            text += f" {session.review_reason}"
    else:
        text = (f"The countdown for {title} was interrupted and needs your review, so it is not running now. "
                f"Confirmed so far: {duration(round(session.active_seconds) * 1_000_000)}; "
                f"{left} would be left if you resume it ({length}).")
    return Direct(other + text, [], (session.task_id,))


def _next_up(db: Database, now: datetime) -> Direct:
    data = read_tool(db, "get_day_plan", {}, now=now)
    source = _source("get_day_plan", {}, data)
    label = f"today ({_day(data['start_date'])})"
    if not data["items"]:
        return Direct(f"Nothing is planned {label}.", source, ())
    left = [item for item in data["items"] if not item["completed"]]
    if not left:
        if data["truncated"]:
            raise _Unclear
        return Direct(f"Everything planned {label} is complete.", source, ())
    text = f"Next {label}: {_quote(left[0]['title'])}\n{_plan_line(left[0])}"
    if left[1:]:
        text += "\nAfter that:\n" + "\n".join(_plan_line(item) for item in left[1:])
    return Direct(text, source, _ids(left))


def _availability(db: Database, message: str, week: tuple[date, date, str] | None, now: datetime) -> Direct:
    if week:
        plan = _show_plan(db, week[0], now, week=True)
    else:
        today = application_today(now)[0]
        try:
            when = _when(message, today)
        except _Unclear:
            when = Direct("I can show what is planned on one day or in one week. Which one do you mean?", [])
        if isinstance(when, Direct):
            return when
        if when is None:
            _understood(message, _FREE_TIME, re.compile(r"\b(?:when|time|open|today|really)\b"))
        plan = _show_plan(db, when or today, now)
    return Direct(plan.answer + "\nThis is only what BearPlans has planned. I did not check your calendar, "
                  "so I can't tell whether that time is open.", plan.sources, plan.about)


def _match(items: list[Any], words: str, project: str | None, name: Any) -> tuple[list[Any], bool]:
    """match_names, except that words holding a project or a whole title plus more are not simply unknown."""
    if has_stand_in(words):
        return [item for item in items if stand_in(item[0] if isinstance(item, tuple) else item.id) == words.casefold()], True
    found, certain = match_names(items, words, name)
    said = f" {_normal(words)} "
    if not found and any(f" {_normal(known)} " in said for known in (project, *map(name, items)) if known and _normal(known)):
        raise _Unclear  # "the History essay", "lab report over christmas"
    return found, certain


def _status(db: Database, message: str, project: str | None, week: tuple[date, date, str] | None, now: datetime) -> Direct | None:
    """"is the essay done": the state of the task it names; None when it asks something else."""
    said = _normal(message)
    subject = next((found["x"] for pattern in _STATUS_OF if (found := pattern.fullmatch(said))), None)
    if subject is None or week or find_day(message, application_today(now)[0], past=True):
        return None  # A dated question is about when it was finished.
    if re.search(r"\b(?:timer|countdown|session|tasks|subtasks|everything|anything|all|any)\b", subject):
        return None
    if _points_back(subject):
        raise _Unclear
    if _is_general(subject, db):
        return None
    words, tasks = _in_project(db, subject, project)
    found, certain = _match(tasks, words, project, lambda item: item.title)
    if not found:
        return None if _FLASHCARDS.search(said) else Direct(f"No current task matches {_quote(words)}.", [], ())
    records = [read_tool(db, "get_task", {"task_id": item.id}, now=now) for item in found[:8]]
    titles = {item.id: item.title for item in tasks}
    lines = []
    for item, record in zip(found, records):
        where = " / ".join(filter(None, (record["task"]["project_name"], titles.get(item.parent_id or ""))))
        line = f"{_quote(item.title)}" + (f" ({where})" if where else "") + (" is complete" if item.completed else " is not complete")
        if item.subtask_count:
            line += f": {item.completed_subtask_count} of {_count(item.subtask_count, 'subtask')} complete"
        lines.append(line + ".")
    text = ("" if certain else _closest(words, [item.title for item in found])) + _listed(lines, len(found))
    return Direct(text, [entry for item, record in zip(found, records)
                         for entry in _source("get_task", {"task_id": item.id}, record)], tuple(item.id for item in found) if certain else ())


def _in_project(db: Database, words: str, project: str | None) -> tuple[str, list[Task]]:
    """"the essay in Writing": the project narrows the match, it is not part of the title."""
    tasks = list_tasks(db)
    if project:
        title = re.sub(rf"\s+(?:in|for|from)\s+(?:the\s+|my\s+)?{re.escape(project)}(?:\s+project)?$", "", words,
                       flags=re.IGNORECASE)
        if title != words:
            ids = {item.id for item in list_projects(db) if item.name.casefold() == project.casefold()}
            return title, [item for item in tasks if item.project_id in ids]
    return words, tasks


def _time_spent(db: Database, message: str, task: str | None, project: str | None,
                week: tuple[date, date, str] | None, now: datetime) -> Direct | None:
    today = application_today(now)[0]
    when = None if week else _when(message, today, looking_back=True)
    if isinstance(when, Direct):
        return when
    rest = message
    stated = find_day(message, today, past=True)
    if stated or week:
        rest = _without(rest, stated[0] if stated else week[2])
    rest = _TOTAL_SAID.sub(" ", rest).strip(" ?.!,")
    subject = next((match["x"].strip(" ?.!,") for pattern in _SPENT_ON if (match := pattern.search(rest))), None)
    if subject and _points_back(subject):
        raise _Unclear
    if subject and _is_general(subject, db):
        subject = None
    subject = subject or (task if task and not _is_general(task, db) else None)
    if subject is None:
        if week:
            return _week_time(db, message, week, project, now)
        return None if when is None else _day_time(db, message, when, project, now)
    if project and _names_project(subject, project) and not (when or week) and re.search(
            rf"\b(?:in|for)\s+(?:the\s+|my\s+)?{re.escape(project.casefold())}\b", rest.casefold()):
        return _project_time(db, message, project, now)
    return _task_time(db, subject, project, bool(when or week), now)


def _names_project(words: str, project: str) -> bool:
    return _normal(words).removeprefix("the ").removeprefix("my ").removesuffix(" project") == _normal(project)


def _project_time(db: Database, message: str, project: str, now: datetime) -> Direct:
    if any(item.title.casefold() == project.casefold() for item in list_tasks(db)):
        raise _Unclear  # A task has the same name.
    _understood(message, project, _TOTAL, _TIME_SAID)
    ids = {item.id for item in list_projects(db) if item.name.casefold() == project.casefold()}
    rows = [row for row in get_statistics(db, now=now).projects if row.project_id in ids]
    if len(rows) != 1:
        raise _Unclear
    total = rows[0].active_microseconds
    record = {"project": project, "active_time": duration(total), "active_microseconds": total}
    text = f"{project}: {duration(total)} of saved active time in total." if total else f"{project}: no saved time."
    return Direct(text, _source("get_time_summary", {}, {**read_tool(db, "get_time_summary", {}, now=now), "projects": [record]}))


def _day_time(db: Database, message: str, day: date, project: str | None, now: datetime) -> Direct:
    today = application_today(now)[0]
    if project or day > today:
        raise _Unclear  # Daily totals cover every project.
    _understood(message, _day_said(message, today), _TOTAL, _TIME_SAID, _DONE_SAID)
    label = _day_label(day, today)
    total = next((row.active_microseconds for row in get_statistics(db, now=now).days if row.date == day), 0)
    text = f"{label}: {duration(total)} of saved active time." if total else f"{label}: no saved time."
    if day == today:
        text += " A countdown counts here only after it is saved."
    return Direct(text, _source("get_time_summary", {}, read_tool(db, "get_time_summary", {}, now=now)))


def _week_time(db: Database, message: str, week: tuple[date, date, str], project: str | None, now: datetime) -> Direct:
    monday, sunday, words = week
    today = application_today(now)[0]
    if project or monday > today or re.search(r"\bwhich\b", message.casefold()):
        raise _Unclear  # Daily totals cover every project, and this answers only the week's sum.
    _understood(message, words, _TOTAL, _TIME_SAID, _DONE_SAID)
    # A day without an entry has no saved time, so the sum covers the whole week.
    total = sum(row.active_microseconds for row in get_statistics(db, now=now).days if monday <= row.date <= sunday)
    label = f"{words[0].upper()}{words[1:]} ({_day(monday.isoformat())} – {_day(sunday.isoformat())})"
    text = f"{label}: {duration(total)} of saved active time." if total else f"{label}: no saved time."
    if today <= sunday:
        text += " A countdown counts here only after it is saved."
    return Direct(text, _source("get_time_summary", {}, read_tool(db, "get_time_summary", {}, now=now)))


def _subtree_ids(task_id: str, tasks: list[Task]) -> set[str]:
    """The task and everything below it; list_tasks puts each parent before its subtree."""
    ids = {task_id}
    for item in tasks:
        if item.parent_id in ids:
            ids.add(item.id)
    return ids


def _task_time(db: Database, words: str, project: str | None, dated: bool, now: datetime) -> Direct:
    current = list_tasks(db)
    rows = get_statistics(db, now=now).tasks
    known = {item.id for item in current}
    # Work whose task was removed still has saved time under its old title.
    removed = {row.task_id: (row.task_id, row.title, None) for row in rows if row.task_id not in known}
    names = [*((item.id, item.title, item.parent_id) for item in current), *removed.values()]
    found, certain = _match(names, words, None if project and _names_project(words, project) else project, lambda item: item[1])
    if project and _names_project(words, project) and not any(item[1].casefold() == words.casefold() for item in found):
        raise _Unclear  # The words name a project, not a task.
    if not found:
        return Direct(f"No task matches {_quote(words)}, so there is no time to report for it.", [], ())
    lines, records = [], []
    titles = {item.id: item.title for item in current}
    for task_id, title, parent_id in found[:8]:
        family = _subtree_ids(task_id, current)
        own = [row for row in rows if row.task_id in family]
        total = sum(row.active_microseconds for row in own)
        sessions = sum(row.session_count for row in own)
        name = _quote(title) + (f" (in {_quote(titles[parent_id])})" if parent_id in titles else "")
        if sessions:
            text = f"{name}: {duration(total)} of saved active time across {_count(sessions, 'saved session')}"
            text += ", including its subtasks" if len(family) > 1 else ""
        else:
            text = f"{name}: no saved time" + (" on it or its subtasks" if len(family) > 1 else "")
        lines.append(text + ".")
        records.append({"title": title, "task_id": task_id, "active_time": duration(total),
                        "active_microseconds": total, "session_count": sessions, "includes_subtasks": len(family) > 1})
    text = ("" if certain else _closest(words, [item[1] for item in found])) + _listed(lines, len(found))
    if dated:
        text += "\nThis is the all-time total. I can't split one task's time by day or week here."
    data = {**read_tool(db, "get_time_summary", {}, now=now), "tasks": records}
    return Direct(text, _source("get_time_summary", {}, data), tuple(item[0] for item in found) if certain else ())


def _finished(db: Database, message: str, topic: str | None, project: str | None,
              week: tuple[date, date, str] | None, now: datetime) -> Direct | None:
    today = application_today(now)[0]
    if week:
        start, end = week[0], week[1]
        label = f"{week[2]} ({_day(start.isoformat())} – {_day(end.isoformat())})"
    else:
        when = _when(message, today, looking_back=True)
        if isinstance(when, Direct):
            return when
        if when is None:
            if topic == "tasks":
                return None  # "Which tasks have I completed?" lists every completed task.
            raise _Unclear
        start = end = when
        label = _day_label(when, today)
        label = label[0].lower() + label[1:] if label.endswith(")") else f"on {label}"
    if start > today or not _SOME_WORK.search(message.casefold()):
        raise _Unclear  # "did I finish the essay yesterday" asks about one task.
    _understood(message, week[2] if week else _day_said(message, today), project, _DONE_SAID)
    return _completions(db, start, end, label, project, now)


def _completions(db: Database, start: date, end: date, label: str, project: str | None, now: datetime) -> Direct:
    arguments = {"status": "complete", "level": "work_items", "completed_from": start.isoformat(),
                 "completed_to": end.isoformat(), **({"project": project} if project else {})}
    data = read_tool(db, "list_tasks", arguments, now=now)
    source = _source("list_tasks", arguments, data)
    where = f" in {project}" if project else ""
    if not data["tasks"]:
        return Direct(f"You completed no tasks {label}{where}.", source, ())
    return Direct(f"You completed {_count(data['total'], 'task')} {label}{where}:\n"
                  + "\n".join(_task_line(item) for item in data["tasks"]) + _more(data), source, _ids(data["tasks"]))


def _day_done(db: Database, message: str, project: str | None, week: tuple[date, date, str] | None, now: datetime) -> Direct:
    """"did I do anything yesterday": completions and saved time in that day or week."""
    today = application_today(now)[0]
    when = None if week else _when(message, today, looking_back=True)
    if isinstance(when, Direct):
        return when
    if project or (when is None and not week):
        raise _Unclear
    if week:
        start, end, label = week
        label += f" ({_day(start.isoformat())} – {_day(end.isoformat())})"
        time = _week_time(db, message, week, None, now)
    else:
        start = end = when
        label = _day_label(when, today)
        label = label[0].lower() + label[1:] if label.endswith(")") else f"on {label}"
        time = _day_time(db, message, when, None, now)
    done = _completions(db, start, end, label, None, now)
    return Direct(f"{done.answer}\n{time.answer}", done.sources + time.sources, done.about)


def _due(db: Database, message: str, topic: str | None, task: str | None, project: str | None,
         week: tuple[date, date, str] | None, now: datetime) -> Direct | None:
    said = message.casefold()
    today = application_today(now)[0]
    subject = next((match["x"].strip(" ?.!,") for pattern in _DUE_OF if (match := pattern.search(message))), None)
    if subject and (parse_day(subject, today, past=True) or parse_week(subject, today) or day_question(subject, today)
                    or (project and _names_project(subject, project))):
        subject = None  # "deadlines for friday" and "deadlines in Writing" name a scope, not a task.
    if not subject and task:
        stated = find_day(task, today, past=True)
        subject = _without(task, stated[0]) if stated else task
    if subject and _points_back(subject):
        raise _Unclear
    if subject and not _is_general(subject, db):
        return _due_for(db, message, subject, project, now)
    if not _DUE.search(said) and not _OVERDUE.search(said):
        return None
    if _NO_DEADLINE.search(said):
        return _without_deadline(db, message, project, now)
    if _COMPLETE.search(said) and not _INCOMPLETE.search(said):
        raise _Unclear
    where = f" in {project}" if project else " across all projects"
    level = "subtasks" if _SUBTASKS.search(said) else "top_level" if _TOP_LEVEL.search(said) else "any"
    scope = (_INCOMPLETE, _SUBTASKS, _TOP_LEVEL)
    common = {"status": "incomplete", "level": level, "order": "deadline", **({"project": project} if project else {})}
    when = None if week else _when(message, today)
    if isinstance(when, Direct):
        return when
    if _OVERDUE.search(said):
        if week or when not in (None, today):
            raise _Unclear
        # A second "due" ("overdue and due today") asks for more than this list.
        _understood(message, project, _day_said(message, today), *scope, _OVERDUE, re.compile(r"\b(?:deadlines?|schedule)\b"))
        arguments = {**common, "due_to": (today - timedelta(days=1)).isoformat()}
        data = read_tool(db, "list_tasks", arguments, now=now)
        source = _source("list_tasks", arguments, data)
        if not data["tasks"]:
            nothing = "Nothing is overdue" if level == "any" else f"No incomplete {_NOUNS[level]} is overdue"
            return Direct(f"{nothing}{where} as of today ({_day(today.isoformat())}).", source, ())
        return Direct(f"{_count(data['total'], f'overdue {_NOUNS[level]}')}{where}, earliest first:\n"
                      + "\n".join(_due_line(item, today) for item in data["tasks"]) + _more(data), source, _ids(data["tasks"]))
    if when is None:
        # A deadline question is never answered with a plan, even when routed as one.
        return _tasks(db, message, None, project, now) if topic == "plan" and not week else None
    words = _day_said(message, today, whole_day=True)
    if _PLANNED.search(said) and not subject:
        if project or level != "any":
            raise _Unclear
        _understood(message, _day_said(message, today), _INCOMPLETE, _DUE_WORDS, _PLANNED)
        return _left_on(db, message, when, None, now) if _REMAINS.search(said) else _day_work(db, when, None, now)
    _understood(message, project, words, *scope, _DUE_WORDS)
    before = said[:said.find(words.casefold())]
    if re.search(r"\b(?:until|till|through|from|starting|between)\s+$", before):
        raise _Unclear
    by = bool(re.search(r"\bby\s+$", before))
    arguments = {**common, **({} if by else {"due_from": when.isoformat()}), "due_to": when.isoformat()}
    data = read_tool(db, "list_tasks", arguments, now=now)
    source = _source("list_tasks", arguments, data)
    label = f"By {_day(when.isoformat())}" if by else _day_label(when, today)
    if not data["tasks"]:
        return Direct(f"{label}: {'nothing incomplete' if level == 'any' else f'no incomplete {_NOUNS[level]}'} is due{where}.", source, ())
    return Direct(f"{label}: {_count(data['total'], f'incomplete {_NOUNS[level]}')} due{where}:\n"
                  + "\n".join(_due_line(item, today) for item in data["tasks"]) + _more(data), source, _ids(data["tasks"]))


def _without_deadline(db: Database, message: str, project: str | None, now: datetime) -> Direct:
    said = _NO_DEADLINE.sub(" ", message.casefold())
    level = "subtasks" if _SUBTASKS.search(said) else "top_level" if _TOP_LEVEL.search(said) else "any"
    _understood(message, _NO_DEADLINE, project, _INCOMPLETE, _SUBTASKS, _TOP_LEVEL)
    arguments = {"status": "incomplete", "level": level, "has_deadline": False, **({"project": project} if project else {})}
    data = read_tool(db, "list_tasks", arguments, now=now)
    where = f" in {project}" if project else " across all projects"
    noun = _NOUNS[level]
    if not data["tasks"]:
        return Direct(f"Every incomplete {noun}{where} has a deadline.", _source("list_tasks", arguments, data), ())
    return Direct(f"{_count(data['total'], f'incomplete {noun}')} without a deadline{where}:\n"
                  + "\n".join(_task_line(item) for item in data["tasks"]) + _more(data), _source("list_tasks", arguments, data),
                  _ids(data["tasks"]))


def _due_for(db: Database, message: str, words: str, project: str | None, now: datetime) -> Direct:
    words, tasks = _in_project(db, words, project)
    found, certain = _match(tasks, words, project, lambda item: item.title)
    if not found and re.search(r"\bdeadlines\b", message.casefold()):
        raise _Unclear  # "deadlines for christmas eve" may name a time, not a task.
    if not found:
        return Direct(f"No current task matches {_quote(words)}, so I can't give a deadline for it.", [], ())
    today = application_today(now)[0]
    found = sorted(found, key=lambda item: (item.completed, item.deadline is None, item.deadline or date.max))
    records = [read_tool(db, "get_task", {"task_id": item.id}, now=now) for item in found[:8]]
    lines = [_deadline_line(item, record["task"]["project_name"], today) for item, record in zip(found, records)]
    text = ("" if certain else _closest(words, [item.title for item in found])) + _listed(lines, len(found))
    return Direct(text, [entry for item, record in zip(found, records)
                         for entry in _source("get_task", {"task_id": item.id}, record)], tuple(item.id for item in found) if certain else ())


def _deadline_line(item: Task, project_name: str, today: date) -> str:
    name = _quote(item.title) + (f" ({project_name})" if project_name else "")
    if item.deadline is None:
        return f"{name} has no deadline" + (" and is complete." if item.completed else ".")
    day = _day(item.deadline.isoformat())
    if item.completed:
        return f"{name} is complete. Its deadline {'was' if item.deadline < today else 'is'} {day}."
    if item.deadline < today:
        return f"{name} was due {day} and is overdue."
    near = {today: ", today", today + timedelta(days=1): ", tomorrow"}.get(item.deadline, "")
    return f"{name} is due {day}{near}."


def _day_label(day: date, today: date) -> str:
    name = {today: "Today", today - timedelta(days=1): "Yesterday", today + timedelta(days=1): "Tomorrow"}.get(day)
    return f"{name} ({_day(day.isoformat())})" if name else _day(day.isoformat())


def _due_line(item: dict, today: date) -> str:
    return _task_line({**item, "deadline": None}) + f" — due {_day(item['deadline'])}" + (
        " (overdue)" if item["deadline"] < today.isoformat() else "")


def _more(data: dict) -> str:
    if data["next_offset"] is None:
        return ""
    return f"\nShowing {len(data['tasks'])} of {data['total']}; ask for more to see the rest."


def _mentioned_projects(db: Database, said: str) -> list[str]:
    """Exact project names in the message, in order; "Art History" is not also "History"."""
    names = {project.name.casefold(): project.name for project in list_projects(db) if project.name.strip()}
    if not names:
        return []
    choices = "|".join(re.escape(name) for name in sorted(names, key=len, reverse=True))
    return list(dict.fromkeys(names[found] for found in re.findall(rf"(?<!\w)(?:{choices})(?!\w)", said)))


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def _plan(db: Database, message: str, day_words: str | None, now: datetime) -> Direct | None:
    today = application_today(now)[0]
    when = _when(message, today)
    if isinstance(when, Direct):
        return when
    if when is None and day_words:
        when = parse_day(day_words, today, past=True)
        if when is None:
            question = day_question(day_words, today)
            return Direct(question, []) if question else None
        if _PART_OF_DAY.search(day_words.casefold()):
            return None
        _understood(message, day_words, _PLAN_SAID)
        return _show_plan(db, when, now)
    _understood(message, _day_said(message, today), _PLAN_SAID, None if when else _WEEK)
    return _show_plan(db, when or today, now, week=when is None and bool(_WEEK.search(message.casefold())))


def _plan_line(item: dict) -> str:
    return _task_line(item) + (f" · {item['start_time']}" if item.get("start_time") else "")


def _show_plan(db: Database, day: date, now: datetime, *, week: bool = False) -> Direct:
    today = application_today(now)[0]
    tool = "get_week_plan" if week else "get_day_plan"
    arguments = {"date": day.isoformat()}
    data = read_tool(db, tool, arguments, now=now)
    if week:
        span = f"Week of {_day(data['start_date'])} – {_day(data['end_date'])}"
    else:
        span = f"Today ({_day(data['start_date'])})" if day == today else _day(data["start_date"])
    history = " Closed week: showing the frozen snapshot." if data["historical"] else ""
    if not data["items"]:
        return Direct(f"{span}: nothing is planned.{history}", _source(tool, arguments, data), ())
    lines = [_plan_line(item) + (f" · {_day(item['planned_date'])}" if week else "") for item in data["items"]]
    more = f"\nShowing {len(data['items'])} of {data['total_placements']} placements." if data["truncated"] else ""
    head = (f"{span}: {_count(data['total_placements'], 'planned item')}; {data['completed_leaf_total']} of "
            f"{data['unique_leaf_total']} work items complete.{history}")
    return Direct(head + "\n" + "\n".join(lines) + more, _source(tool, arguments, data), _ids(data["items"]))


def _week(db: Database, message: str, week: tuple[date, date, str], project: str | None, now: datetime) -> Direct:
    """A Monday–Sunday week: what is planned in it and what is due in it, labelled (user decision, Nov 11, A-01).

    Across all projects unless the user named one; completed due tasks are left out.
    """
    monday, sunday, words = week
    said = message.casefold()
    _understood(message, words, project, _INCOMPLETE, _DUE_WORDS, _PLAN_SAID)
    left = bool(_REMAINS.search(said))
    where = f" in {project}" if project else " across all projects"
    plan_args = {"date": monday.isoformat()}
    plan = read_tool(db, "get_week_plan", plan_args, now=now)
    items = [item for item in plan["items"] if (not project or item["project_name"].casefold() == project.casefold())
             and not (left and item["completed"])]
    head = f"{words[0].upper()}{words[1:]} ({_day(monday.isoformat())} – {_day(sunday.isoformat())}){where}"
    history = " Closed week: showing the frozen snapshot." if plan["historical"] else ""
    kind = "Planned that week" + (", not yet complete" if left else "")
    planned = (f"{kind} ({len(items)}):{history}\n" + "\n".join(
        _task_line(item) + f" · {_day(item['planned_date'])}" for item in items) if items
        else f"{kind}: nothing.{history}")
    if plan["truncated"]:
        planned += f"\nShowing the first {len(plan['items'])} of {plan['total_placements']} placements."
    sources = _source("get_week_plan", plan_args, plan)
    asked_due = bool(re.search(r"\b(?:due|deadlines?)\b", said))
    due_args = {"status": "incomplete", "level": "any", "due_from": monday.isoformat(), "due_to": sunday.isoformat(),
                "order": "deadline", **({"project": project} if project else {})}
    due = read_tool(db, "list_tasks", due_args, now=now)
    today = application_today(now)[0]
    due_text = (f"Due that week, not yet complete ({due['total']}):\n" + "\n".join(_due_line(item, today) for item in due["tasks"])
                + _more(due) if due["tasks"] else "Due that week, not yet complete: nothing.")
    if asked_due:
        # The question is what is due, so that comes first and finished work is only counted.
        listed = {item["id"] for item in due["tasks"]}
        ahead = [item for item in items if not item["completed"] and item["task_id"] not in listed]
        done = sum(bool(item["completed"]) for item in items)
        nothing = f"Nothing{' left' if today >= monday else ''} due {words}{f' in {project}' if project else ''}."
        extra = [f"Also planned, not yet complete ({len(ahead)}):{history}", *(_task_line(item) + f" · {_day(item['planned_date'])}" for item in ahead)] if ahead else []
        if done:
            extra.append(f"{done} planned {'task is' if done == 1 else 'tasks are'} already complete.")
        text = "\n".join([f"{head}:\n{due_text}" if due["tasks"] else nothing, *extra])
        return Direct(text, _source("list_tasks", due_args, due) + (sources if items else []), _ids(ahead, due["tasks"]))
    return Direct(f"{head}:\n{planned}\n{due_text}", sources + _source("list_tasks", due_args, due), _ids(items, due["tasks"]))


def _time(db: Database, message: str, day_words: str | None, now: datetime) -> Direct | None:
    said = message.casefold()
    if day_words or _WEEK.search(said) or _PERIOD.search(said) or not _TOTAL.search(said):
        return None  # Dated or period totals need the time specialist.
    _understood(message, _TOTAL, _TIME_SAID)
    data = read_tool(db, "get_time_summary", {}, now=now)
    completion = data["completion"]
    text = (f"All-time saved active time: {duration(data['active_microseconds'])} across "
            f"{_count(data['session_count'], 'saved session')}. Current completion: {completion['completed']} of "
            f"{completion['total']} work items. Running or uncertain time is not included.")
    return Direct(text, _source("get_time_summary", {}, data))


def _tasks(db: Database, message: str, task: str | None, project: str | None, now: datetime) -> Direct | None:
    said = message.casefold()
    status = "incomplete" if _INCOMPLETE.search(said) else "complete" if _COMPLETE.search(said) else None
    level = "subtasks" if _SUBTASKS.search(said) else "top_level" if _TOP_LEVEL.search(said) else None
    if not task:
        today = application_today(now)[0]
        when = _when(message, today)
        if isinstance(when, Direct):
            return when
        if when is not None:
            if status == "complete" or level:
                return None
            _understood(message, _day_said(message, today), _INCOMPLETE, _PLAN_SAID)
            return _day_work(db, when, project, now)
    scope = {"project": project} if project else {}
    where = f" in {project}" if project else " across all projects"
    if _DUE.search(said) and not task:
        if level or status == "complete":
            return None
        _understood(message, project, _INCOMPLETE, _DUE_WORDS)
        arguments = {"status": "incomplete", "level": "work_items", "has_deadline": True, "order": "deadline", **scope}
        data = read_tool(db, "list_tasks", arguments, now=now)
        if not data["tasks"]:
            return Direct(f"No incomplete tasks{where} have a deadline.", _source("list_tasks", arguments, data), ())
        today = application_today(now)[0]
        return Direct(f"Upcoming deadlines{where}, earliest first:\n" + "\n".join(_due_line(item, today) for item in data["tasks"])
                      + _more(data), _source("list_tasks", arguments, data), _ids(data["tasks"]))
    if task and status is None and level is None:
        _understood(message, task, project, re.compile(r"\b(?:titled|named|called|search)\b"))
        arguments = {"query": task, **scope}
        data = read_tool(db, "search_tasks", arguments, now=now)
        if not data["tasks"]:
            return Direct(f"No current tasks match “{task}”{where}.", _source("search_tasks", arguments, data), ())
        return Direct(f"{_count(data['total'], 'task')} {'matches' if data['total'] == 1 else 'match'} “{task}”{where}:\n"
                      + "\n".join(_task_line(item) for item in data["tasks"]) + _more(data), _source("search_tasks", arguments, data),
                      _ids(data["tasks"]))
    if task or (status is None and level is None) or not _LIST.search(said):
        return None
    _understood(message, project, _INCOMPLETE if status == "incomplete" else _DONE_SAID, _SUBTASKS, _TOP_LEVEL)
    return _task_list(db, status or "any", level or "any", project, now, count=bool(_HOW_MANY.search(said)))


_NOUNS = {"subtasks": "subtask", "top_level": "top-level task", "any": "task"}


def _task_list(db: Database, status: str, level: str, project: str | None, now: datetime, *, count: bool = False) -> Direct:
    order = {"order": "deadline"} if status == "incomplete" else {}  # A-06: earliest deadline, then title
    scope = {"project": project} if project else {}
    where = f" in {project}" if project else " across all projects"
    arguments = {"status": status, "level": level, **order, **scope}
    data = read_tool(db, "list_tasks", arguments, now=now)
    kind = _NOUNS[level] if status == "any" else f"{status} {_NOUNS[level]}"
    if not data["tasks"]:
        return Direct(f"No {kind}s{where}.", _source("list_tasks", arguments, data), ())
    if count and level == "any":
        subtasks = read_tool(db, "list_tasks", {**arguments, "level": "subtasks"}, now=now)["total"]
        where += f", counting {_count(data['total'] - subtasks, 'top-level task')} and {_count(subtasks, 'subtask')}"
    return Direct(f"{_count(data['total'], kind)}{where}:\n" + "\n".join(_task_line(item) for item in data["tasks"]) + _more(data),
                  _source("list_tasks", arguments, data), _ids(data["tasks"]))


def _day_work(db: Database, day: date, project: str | None, now: datetime) -> Direct:
    """"what tasks do I have tomorrow": that day's plan and what is due on it, never every open task."""
    if project:
        raise _Unclear  # The day plan has no project filter.
    plan = _show_plan(db, day, now)
    arguments = {"status": "incomplete", "level": "any", "due_from": day.isoformat(), "due_to": day.isoformat(),
                 "order": "deadline"}
    data = read_tool(db, "list_tasks", arguments, now=now)
    today = application_today(now)[0]
    due = f"Due that day, not yet complete ({data['total']}):\n" + "\n".join(
        _due_line(item, today) for item in data["tasks"]) + _more(data) if data["tasks"] \
        else "Due that day, not yet complete: nothing."
    return Direct(f"{plan.answer}\n{due}", plan.sources + _source("list_tasks", arguments, data),
                  tuple(dict.fromkeys((*(plan.about or ()), *_ids(data["tasks"])))))


def _left_on(db: Database, message: str, day: date, project: str | None, now: datetime) -> Direct:
    """"what do I have left today": that day's incomplete plan and incomplete work due on it, each task once."""
    today = application_today(now)[0]
    if day < today:
        raise _Unclear
    _understood(message, project, _day_said(message, today), _REMAINS, _INCOMPLETE, _PLAN_SAID, _DUE_WORDS)
    plan_args = {"date": day.isoformat()}
    plan = read_tool(db, "get_day_plan", plan_args, now=now)
    items = [item for item in plan["items"] if not item["completed"]
             and (not project or item["project_name"].casefold() == project.casefold())]
    due_args = {"status": "incomplete", "level": "any", "due_from": day.isoformat(), "due_to": day.isoformat(),
                "order": "deadline", **({"project": project} if project else {})}
    due = read_tool(db, "list_tasks", due_args, now=now)
    if plan["truncated"] or due["next_offset"] is not None:
        raise _Unclear  # The two lists could not be compared or counted.
    sources = _source("get_day_plan", plan_args, plan) + _source("list_tasks", due_args, due)
    planned = {item["task_id"] for item in items}
    also = [item for item in due["tasks"] if item["id"] not in planned]
    where = f" in {project}" if project else ""
    label = _day_label(day, today)
    if not items and not also:
        return Direct(f"{label}: nothing incomplete is planned or due{where}.", sources, ())
    text = f"{label}: {_count(len(planned) + len(also), 'incomplete task')} left{where}.\n" + (
        f"Planned ({len(items)}):\n" + "\n".join(_plan_line(item) for item in items) if items else "Planned: nothing.")
    if also:
        text += "\nAlso due that day:\n" + "\n".join(_due_line(item, today) for item in also)
    return Direct(text, sources, _ids(items, also))


def _planned(db: Database, message: str, project: str | None, week: tuple[date, date, str] | None, now: datetime) -> Direct | None:
    """"when is the essay planned" and "what is not planned"; None when it asks something else."""
    said = message.casefold()
    today = application_today(now)[0]
    if not _PLANNED.search(said) and not _NOT_PLANNED.search(said) or _DUE.search(said):
        return None
    stated = find_day(message, today, past=True)
    if _NOT_PLANNED.search(said) and re.search(r"\b(?:what|which|list|show|tasks?|anything|how many)\b", said):
        _understood(message, project, _NOT_PLANNED, _INCOMPLETE)
        return _unplanned(db, project, now)
    rest = _without(message, stated[0] if stated else week[2] if week else "")
    subject = next((found["x"] for pattern in _PLANNED_WHEN if (found := pattern.fullmatch(_normal(rest)))), None)
    if subject is None or _is_general(subject, db):
        return None
    if _points_back(subject) or _PLANNED.search(subject) or re.search(r"\b(?:not|and|or)\b", subject):
        raise _Unclear
    words, tasks = _in_project(db, subject, project)
    found, certain = _match(tasks, words, project, lambda item: item.title)
    if not found:
        return Direct(f"No current task matches {_quote(words)}, so I can't say when it is planned.", [], ())
    days: dict[str, set[date]] = {}
    for placement in list_placements(db):
        days.setdefault(placement.task_id, set()).add(placement.planned_date)
    lines, sources = [], []
    for item in found[:8]:
        record = read_tool(db, "get_task", {"task_id": item.id}, now=now)
        ids = _subtree_ids(item.id, tasks)
        family = [member for member in tasks if member.id in ids]
        planned = [(day, member) for member in family for day in sorted(days.get(member.id, ()))]
        planned.sort(key=lambda pair: pair[0])
        where = record["task"]["project_name"]
        name = _quote(item.title) + (f" ({where})" if where else "")
        shown = [_day_label(day, today).replace("T", "t", 1 if abs(day - today) <= timedelta(days=1) else 0) + (f" ({_quote(member.title)})" if member is not item else "") for day, member in planned]
        if not planned:
            lines.append(f"{name} is not planned.")
        elif planned[-1][0] < today:
            lines.append(f"{name} is not planned for today or later. It was planned for {', '.join(shown)}.")
        else:
            lines.append(f"{name} is planned for {', '.join(shown)}.")
        sources += _source("get_task", {"task_id": item.id}, {**record, "planned": [
            {"date": day.isoformat(), "task_id": member.id, "title": member.title} for day, member in planned]})
    return Direct(("" if certain else _closest(words, [item.title for item in found])) + _listed(lines, len(found)), sources,
                  tuple(item.id for item in found) if certain else ())


def _unplanned(db: Database, project: str | None, now: datetime) -> Direct:
    today = application_today(now)[0]
    planned = {placement.task_id for placement in list_placements(db) if placement.planned_date >= today}
    arguments = {"status": "incomplete", "level": "work_items", "order": "deadline", **({"project": project} if project else {})}
    tasks: list[dict] = []
    offset: int | None = 0
    while offset is not None:
        data = read_tool(db, "list_tasks", {**arguments, "offset": offset}, now=now)
        tasks += [item for item in data["tasks"] if item["id"] not in planned]
        offset = data["next_offset"]
    shown = tasks[:20]
    source = _source("list_tasks", arguments, {**data, "offset": 0, "total": len(tasks), "tasks": shown})
    where = f" in {project}" if project else " across all projects"
    if not tasks:
        return Direct(f"Every incomplete task{where} is planned for today or later.", source, ())
    text = f"{_count(len(tasks), 'incomplete task')} not planned for today or later{where}:\n" + "\n".join(map(_task_line, shown))
    return Direct(text + (f"\nShowing {len(shown)} of {len(tasks)}." if len(tasks) > len(shown) else ""), source, _ids(tasks))
