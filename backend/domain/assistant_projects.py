"""Finishing, reopening and creating a project, and questions about projects, read without a model.

Returns None for anything that is not clearly about a whole project, so task requests keep
their usual path: "finish project report" is about a task called "Project report".
"""
from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field, replace
from datetime import date
from difflib import get_close_matches
from itertools import islice
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.domain.action_library import _ADVICE, _VERBS, CANNOT, asks_a_question
from backend.domain.assistant_actions import propose_action
from backend.domain.assistant_answers import _quote
from backend.domain.assistant_changes import _CALL_IT, _CORRECTING
from backend.domain.assistant_pages import Focus, Found
from backend.domain.assistant_understanding import say
from backend.domain.calendar import ApplicationCalendar
from backend.domain.errors import InvalidInput
from backend.domain.projects import Project, list_projects
from backend.domain.request_words import _normal, find_day, match_names
from backend.domain.tasks import Task, completion_progress
from backend.domain.timer import TimerService
from backend.storage.db import Database

# Patterns read a message whose runs of spaces are already one space, so each looks for one: runs made them slow.
MAX_SHOWN = 20
MAX_OFFERED = 5
MAX_JOINS = 20
_POLITE = re.compile(r"^(?:(?:please|ok|okay|hey|and|now|also|so|then|yes|just|actually|great|go ahead and|(?:can|could|would|will) you|i (?:want|need) you to)\b[\s,]*)+", re.IGNORECASE)
# "I want to finish the project" says what is left to do, so these words introduce only a new or reopened one.
_WISH = re.compile(r"^(?:(?:i want to|i'd like to|i would like to|let's|let us|i'm ready to)\s)", re.IGNORECASE)
_END = re.compile(r"(?:[\s,]+(?:please|pls|thanks|thank you))*[\s.!?]*$", re.IGNORECASE)
_DONE = r"(?:done|complete[d]?|finished|closed)"
_SOON = r"(?:(?:all|now|just|finally|already)\s)*"
_FINISH = tuple(re.compile(pattern, re.IGNORECASE | re.DOTALL) for pattern in (
    r"(?:finish(?:\s(?:up|off))?|complete|close(?:\s(?:out|off|up))?|wrap\sup|end)\s(?P<x>.+)",
    rf"mark\s(?P<x>.+?)(?:\sas)?\s(?:all\s)?{_DONE}",
    rf"(?:(?:i|we)(?:'m|'re|\sam|\sare)\s)?{_SOON}(?:done|finished)\swith\s(?P<x>.+)",
    rf"(?:(?:i|we)(?:'ve|\shave)?\s)?{_SOON}(?:finished|completed|closed|wrapped\sup)\s(?P<x>.+)"))
_IS_DONE = re.compile(rf"(?P<x>.+?)(?:'s|\sis)\s{_SOON}{_DONE}", re.IGNORECASE | re.DOTALL)
_REOPEN = re.compile(r"(?:re-?open|un-?finish|restore|bring\sback|undo\s(?:finish(?:ing)?|clos(?:e|ing)|complet(?:e|ing)))\s(?P<x>.+)", re.IGNORECASE | re.DOTALL)
_NOT = re.compile(r"^(?:i|we)?\s*(?:(?:do|did|have|am|'m|are|'re|will|'ve)\s*)?(?:not|never|don't|didn't|haven't|won't|can't)\s(?:\w+\s){0,2}?"
                  r"(?:finish(?:ed)?|complete[d]?|close[d]?|re-?open(?:ed)?|mark|done)\s(?:with\s)?(?P<x>.+)$", re.IGNORECASE | re.DOTALL)

_CALLED = r"(?:\s*:\s*|\s[–—-]\s|\s(?:called|named|titled)\s?:?\s|\s(?=[\"“'‘]))"
_CREATE = (
    re.compile(rf"(?:(?:create|make|add|start|begin|set\sup)\s(?:me\s)?)?(?:(?:a|an|another|the|my)\s)?(?:(?:new|another|brand)\s)*(?:project|(?P<one>one))(?:{_CALLED}(?P<name>.+)|\s*:?)", re.IGNORECASE | re.DOTALL),
    # Without "called" the words must say it is new and be typed as a name: "create project plan" and "new project idea" are not.
    re.compile(r"(?:(?:create|make|add|start|begin|set\sup)\s(?:me\s)?)?(?:(?:a|the|my)\s)?new\s(?:project|(?P<one>one))\s(?P<name>.+)", re.IGNORECASE | re.DOTALL),
    re.compile(r"(?P<one>\0)?create\sproject\s(?P<name>.+)", re.IGNORECASE | re.DOTALL))
_NOT_DONE = re.compile(rf"(?P<x>.+?)(?:\sis\snot|\sisn't)\s(?:(?:yet|really|all)\s)?{_DONE}(?:\syet)?", re.IGNORECASE)
_RIGHT_NOW = re.compile(r"[\s,](?:right\snow|now|today)$", re.IGNORECASE)
_LATER = re.compile(r"(?P<head>.+?\sproject)\s(?P<day>\S+(?:\s\S+){0,2})", re.IGNORECASE)
_SOME_WEEK = re.compile(r"(?:(?:by|before|in)\s)?(?:next|this|the\send\sof\sthe|end\sof)\s(?:week|weekend|month)|later", re.IGNORECASE)
_NEED = re.compile(r"^i need (?=(?:a|another) (?:new )?project\b)", re.IGNORECASE)
_CREATE_SEVERAL = re.compile(r"(?:create|make|add|start|set\sup)\s(?:(?:me|my|the|two|three|four|five|\d+|some|several|new)\s)*projects(?:\s?:|\s(?:called|named))?\s(?P<names>.+)", re.IGNORECASE)
_MISSPELLED = re.compile(r"\b(?:defualt|defalt|deafult|defult|defautl|deafualt)\b", re.IGNORECASE)
_CHANGE_WORD = re.compile(r"^(?:chnage|chagne|cahnge|chang)\b", re.IGNORECASE)
_THE_DEFAULT = r"(?:(?:the|my|a|another)\s)?(?:(?:new|different|other)\s)?default(?:\s(?:project|one))?"
_DEFAULT = tuple(re.compile(pattern, re.IGNORECASE) for pattern in (  # X is the project it names, if any.
    rf"(?:(?:what|which)(?:\sproject|\sone)?(?:'s|s|\sis)|show(?:\sme)?|tell\sme)\s{_THE_DEFAULT}",
    r"(?:make|set|create|add)\s(?:a|another)\s(?:new\s)?default\sproject",
    r"where\s(?:do|are|will)\s(?:my\s|new\s)?tasks\s(?:without|with\sno)\s(?:a\s)?project\s(?:go|saved|be\ssaved)",
    rf"(?:how\s(?:do|can)\si\s|(?:can|could)\s(?:i|you|we)\s)?(?:change|switch|set|choose|pick)\s{_THE_DEFAULT}(?:\sfrom\s.+?)?(?:\s(?:to|as)\s(?P<x>.+))?",
    rf"(?:how\s(?:do|can)\si\s|(?:can|could)\s(?:i|you|we)\s)?(?:make|set|use|have)\s(?P<x>.+?)\s(?:(?:as|to\sbe|be)\s)?{_THE_DEFAULT}",
    rf"i\s(?:want|need|would\slike)\s(?P<x>.+?)\s(?:to\sbe|as)\s{_THE_DEFAULT}",
    rf"(?P<x>.+?)\sshould\sbe\s{_THE_DEFAULT}",
    rf"is\s(?P<x>.+?)\s{_THE_DEFAULT}",
    rf"(?!is\b)(?P<x>.+?)\sis\s{_THE_DEFAULT}",
    rf"(?P<finish>finish|complete|close)\s(?:the|my)\sdefault\sproject",
))
_LEADS_IN = re.compile(r"^(?:please\s|(?:make|be)\ssure\s(?:that\s)?|i\sthink\s(?:that\s)?|remember\s(?:that\s)?)+", re.IGNORECASE)
_THEN_FINISH = re.compile(r"\s(?:and|then|so\si\scan)\s(?:then\s)?(?P<rest>(?:finish|complete|close)\s.+)", re.IGNORECASE)
_INSTEAD_OF = re.compile(r"\s(?:instead\sof|rather\sthan)\s.+?(?=\s(?:as|to\sbe)\s)", re.IGNORECASE)
_TO_ANOTHER = re.compile(r"(?:ok(?:ay)?,?\s)?(?:change|make|switch|set)\sit\s(?:to\s)?(?P<x>.+)", re.IGNORECASE)
_WHY_NOT = re.compile(r"why\s(?:can't|cannot|can\snot|couldn't)\si\s(?:finish|complete|close)\s(?P<x>.+)", re.IGNORECASE)
_SAYS_SEVERAL = re.compile(r"(?:two|three|four|five|\d+|several|new)\s(?:new\s)?projects|projects(?:\s?:|\s(?:called|named))", re.IGNORECASE)
_REAL_WORD = re.compile(r"finnish|finish(?:es|ing)|creat(?:ed|es|ing|ive|ion|or)|complet(?:es|ing|ion|ely)|reopen(?:ed|s|ing)", re.IGNORECASE)
_IT = re.compile(r"(?:it|this|that)(?:\s(?:one|project))?", re.IGNORECASE)
_NO_NEW_ONE = re.compile(r",?\s(?:but|and)\s(?:do not|don't)\s(?:create|start|make|add)\s.*", re.IGNORECASE)
_CHANGE_SEVERAL = re.compile(rf"(?:(?:finish|complete|close|end|mark)|(?P<reopen>re-?open|un-?finish|restore))\s(?:all|every|each|both)(?:\sof)?(?:\s(?:my|the|open|finished))*\sprojects?(?:(?:\sas)?\s{_DONE})?", re.IGNORECASE)
_NOT_A_NAME = re.compile(r"(?:for|in|to|into|under|on|with|about|from|that|which|task|tasks|due|by)\b", re.IGNORECASE)
_MOVE_ON = re.compile(r"^move\son\sto\s(?:(?:creating|starting|making|create|start)\s)?", re.IGNORECASE)
_THEN_CHANGE = re.compile(rf"\s*(?:[,;.]\s*(?:(?:and|then|also)\s)*|\s(?:and|then)\s(?:(?:then|also)\s)*)(?=(?:{_VERBS}|(?:tell|show)\sme|list)\b)|\s(?=with\s(?:the\s)?tasks?\b)", re.IGNORECASE)

# After "called Research" these start a second request when they say what to do: "and add buy milk", not "and Plan trips".
_ORDER = re.compile(r"(?:add|create|make|start|begin|finish|complete|mark|rename|remove|delete|reopen|pause|resume|set|tell\sme|show\sme|list)\s\S", re.IGNORECASE)

_LEAD = re.compile(r"^(?:(?:the|my|our|a|an|whole|entire|this|that|current)\s)+(?=\S)")
_THIS = re.compile(r"(?:(?:the|my|our|this|that|whole|entire|current|open|selected)\s)*project")
_PROJECT_FIRST = re.compile(r"project\s(?:(?:called|named|titled)\s)?(?P<x>.+)")
_PROJECT_LAST = re.compile(r"(?P<x>.+?)\sproject")
# "finish the project countdown" gives no name; "the project called Countdown" and "the Countdown project" do.
_GIVES_NAME = re.compile(r"\bproject\s(?:called|named|titled)\b|\bproject\s?[\"“'‘](?!s\b)|[\"“'‘](?:the\s)?project\b", re.IGNORECASE)
# "finish everything in the Essay project" is about its tasks, not the project.
_ABOUT_WORK = re.compile(r"\b(?:in|from|under|by|due|until|before|on|for|tasks?|subtasks?|everything|all|part|half|some|most|rest|(?:of|to) (?:the|my))\b")
_JOIN = re.compile(r"\s*(?:[,;.&]|\b(?:and|then)\b)[\s,]*(?:(?:and|then|also|please|now|i want to|i'd like to|let's)\s)*", re.IGNORECASE)
_POINTS_BACK = re.compile(r"\b(?:it|its|there|them|that|this|one)\b", re.IGNORECASE)

_KIND = r"(?:(?P<open>open|active|current|unfinished|ongoing)|(?P<done>finished|completed|done|closed|past))"
_LATELY = r"(?: (?:so far|already|yet|now|right now|please|in total))*"
_LIST = tuple(re.compile(pattern + _LATELY) for pattern in (
    rf"(?:what|which|how many)(?: are)?(?: (?:my|the|all|of))*(?: {_KIND})? projects(?: (?:do i have|have i got|are there|i have|am i working on))?(?: left)?",
    rf"(?:show|list|see|tell)(?: me)?(?: (?:my|the|all|of|a list of))*(?: {_KIND})? projects",
    rf"(?:do i have|are there)(?: any)?(?: {_KIND})? projects",
    rf"(?:all )?my(?: {_KIND})? projects",
    rf"{_KIND} projects",
    rf"(?:what|which|how many) (?:of my )?projects (?:are|have i|did i|i have|i)(?: (?:already|all|still))? (?:(?P<open>open|active|unfinished|left)|(?P<done>finish(?:ed)?|completed?|done|closed?))"))
_STATUS = tuple(re.compile(pattern) for pattern in (
    rf"(?:is|are) (?P<x>.+?)(?: (?:all|already|still|now|really))* (?:{_DONE}|open|active|unfinished)(?: yet| now)?",
    r"(?:did|have) i (?:(?:already|ever) )?(?:finish(?:ed)?|complete[d]?|close[d]?) (?P<x>.+?)(?: yet| already)?",
    r"when did i (?:finish|complete|close) (?P<x>.+)",
    rf"when (?:was|were) (?P<x>.+?) {_DONE}"))
_WHETHER = re.compile(r"(?:finish|complete|close|end|wrap up|re-?open|mark) (?P<x>.+?)(?: (?:as )?(?:done|complete[d]?|finished))?(?: now| yet| today)?")


@dataclass(frozen=True)
class ProjectReply(Found):
    # Ordinary messages the user can send with one press.
    suggestions: list[dict[str, str]] = field(default_factory=list)


class ProjectDraft(BaseModel):
    """The project card that is still open, so "no, call it Art" can replace it. Names and IDs are looked up again."""
    model_config = ConfigDict(extra="forbid", strict=True)
    kind: Literal["create_project", "finish_project", "reopen_project"]
    name: str | None = Field(default=None, max_length=200)
    project_id: str | None = Field(default=None, max_length=100)


@dataclass(frozen=True)
class _Box:
    db: Database
    timer: TimerService | None
    projects: list[Project]
    tasks: Sequence[Task]
    selected: str | None  # The project open in the app, when the request carries it.
    message: str


@dataclass(frozen=True)
class _Named:
    """What a phrase says about projects."""
    words: str
    projects: list[Project]
    certain: bool = True
    this: bool = False


def project_reply(db: Database, timer: TimerService | None, message: str, tasks: Sequence[Task], selected: str | None = None,
                  about: str | None = None) -> ProjectReply | None:
    """A card or an answer for a message about a whole project; None when it is about something else.

    about is the project the last reply was about, which "it" means.
    """
    reply = _project_reply(db, timer, message, tasks, selected, about)
    if reply is None or reply.focus is not None:
        return reply
    named = (reply.proposal or {}).get("arguments", {}).get("project_id")
    return replace(reply, focus=Focus(area="projects", ids=[named])) if named else reply


def corrected_project(db: Database, timer: TimerService | None, draft: ProjectDraft, message: str, tasks: Sequence[Task],
                      selected: str | None = None) -> ProjectReply | None:
    """The open project card with another name or another project; None when the message says anything else."""
    message = " ".join(message.split())
    text = _END.sub("", _CORRECTING.sub("", message)).strip()
    if draft.kind == "create_project":
        called = _CALL_IT.match(text)
        return project_reply(db, timer, f"Create a project called {called['title']}", tasks, selected) if called else None
    if text == _END.sub("", message).strip() or asks_a_question(message):
        return None
    whole = project_reply(db, timer, text, tasks, selected)
    if whole is not None:
        return whole
    box = _Box(db, timer, list_projects(db), tasks, selected, message)
    exact = [project for project in box.projects if _key(project.name) == _key(text)]
    named = _Named(text, exact) if exact else _named(box, text)
    return project_reply(db, timer, f"{'Reopen' if draft.kind == 'reopen_project' else 'Finish'} {project_words(named.projects[0].name)}", tasks, selected) \
        if named and named.certain and len(named.projects) == 1 else None


def _project_reply(db: Database, timer: TimerService | None, message: str, tasks: Sequence[Task], selected: str | None, about: str | None) -> ProjectReply | None:
    message = " ".join(message.split())
    said = _POLITE.sub("", _END.sub("", message.replace("’", "'"))).strip()
    box = _Box(db, timer, list_projects(db), tasks, selected, message)
    pointed = _about_it(box, said, next((project for project in box.projects if project.id == about), None))
    if pointed is not None:
        return pointed
    default = _default(box, said, about)
    if default is not None:
        return default
    if asks_a_question(message):
        return _question(box, _normal(message))
    if any(_normal(task.title) == _normal(said) for task in tasks):
        return None
    listed = _listing(box, _normal(said))
    if listed is not None:
        return listed
    denied = _NOT.match(said)
    if denied:
        named = _named(box, re.sub(rf"(?:\s+as)?\s+{_DONE}$", "", denied["x"], flags=re.IGNORECASE))
        return ProjectReply(CANNOT["negated"]) if named and named.projects and named.certain else None
    said = _spelled(said)
    several = _several(box, said)
    if several is not None:
        return several
    not_done = _NOT_DONE.fullmatch(said)
    named = _named(box, not_done["x"]) if not_done else None
    if named and named.certain and len(named.projects) == 1:
        project = named.projects[0]
        return ProjectReply(_status(box, project), focus=Focus(area="projects", ids=[project.id]),
                            suggestions=_offers("reopen_project", [project]) if project.completed_at else [])
    wish = _NEED.sub("create ", _WISH.sub("", said))
    created = _create(box, wish)
    if created is not None:
        return created
    reopened = _REOPEN.fullmatch(wish)
    if reopened:
        return _reopen(box, reopened["x"])
    return _finish(box, said) or _finish_on_a_day(box, said)


def _finish_on_a_day(box: _Box, said: str) -> ProjectReply | None:
    """"finish the Essay project today" means now; another day cannot be saved, so it is not dropped silently."""
    said = re.sub(r"^i\s(?:need|have|want)\sto\s", "", said, flags=re.IGNORECASE)
    now = _RIGHT_NOW.sub("", said)
    if now != said:
        return _change(box, "finish_project", _finish_words(box, now))
    later = _LATER.fullmatch(said)
    named = _finish_words(box, later["head"]) if later and (find_day(later["day"], _today()) or _SOME_WEEK.fullmatch(later["day"])) else None
    if named is None or not named.certain or len(named.projects) != 1:
        return None
    return ProjectReply(f"A project can be finished now, but not planned for a day. {_status(box, named.projects[0])} Nothing was changed.", "unsupported",
                        suggestions=_offers("finish_project", [project for project in named.projects if not project.completed_at]))


def _about_it(box: _Box, said: str, project: Project | None) -> ProjectReply | None:
    """"finish it", "reopen it" and "is it done?" after a reply about one project."""
    if project is None:
        return None
    asked = next((found for pattern in _STATUS if (found := pattern.fullmatch(_normal(said)))), None)
    if asked and _IT.fullmatch(asked["x"]):
        return ProjectReply(_status(box, project), sources=_records(box, [project]), focus=Focus(area="projects", ids=[project.id]))
    for kind, patterns in (("reopen_project", (_REOPEN,)), ("finish_project", (*_FINISH, _IS_DONE))):
        if any((found := pattern.fullmatch(said)) and _IT.fullmatch(found["x"]) for pattern in patterns):
            return _change(box, kind, _Named(_normal(project.name), [project]))
    return None


def _default(box: _Box, said: str, about: str | None) -> ProjectReply | None:
    """Which project is the default, and where to change it. Chat does not change it."""
    current = next((project for project in box.projects if project.is_default), None)
    if current is None or any("default" in _key(project.name) for project in box.projects) or any(_normal(task.title) == _normal(said) for task in box.tasks):
        return None  # The words may name that project or task instead.
    said = _LEADS_IN.sub("", _CHANGE_WORD.sub("change", _MISSPELLED.sub("default", said)))
    refused = _WHY_NOT.fullmatch(said)
    if refused and _project_key(refused["x"]) == _key(current.name):
        return _default_reply(box, current, f"{_quote(current.name)} can't be finished while it is the default project, where tasks without a project are saved.")
    if about == current.id and (found := _TO_ANOTHER.fullmatch(said)) and any(_key(project.name) == _project_key(found["x"]) for project in box.projects):
        said = f"make {found['x']} the default project"
    then = _THEN_FINISH.search(said)
    said = _INSTEAD_OF.sub("", said[:then.start()] if then else said)
    left = f"\nNot included: {_quote(then['rest'])}. Send that request on its own." if then else ""
    found = next((match for pattern in _DEFAULT if (match := pattern.fullmatch(said))), None)
    if found is None:
        return None
    parts = found.groupdict()
    start = f"{_quote(current.name)} is the default project: tasks without a project are saved there."
    if parts.get("finish"):
        return _default_reply(box, current, f"{start} It can't be finished while it is the default.", left)
    words = parts.get("x")
    if not words:
        return _default_reply(box, current, start, left)
    named = [project for project in box.projects if _key(project.name) == _project_key(words)]
    if not named:
        # "make a project called Default project" creates one; "set Read notes due Friday in the default project" is about a task, and "make tea the default" about neither.
        if not re.search(r"\bdefault\sproject$", said, re.IGNORECASE) or len(words.split()) > 5 or re.search(r"\b(?:called|named|about|and|then|projects?|deadline|remind|reminder)\b", words, re.IGNORECASE) or find_day(_normal(words), _today()) or _ABOUT_WORK.search(_normal(words)) or _is_task(box, _normal(words)):
            return None
        key = _project_key(words)
        near = [project for project in box.projects if _key(project.name).replace(" ", "") == key.replace(" ", "")] or match_names(
            box.projects, key, lambda project: project.name)[0]
        close = f" Did you mean {' or '.join(_quote(project.name) for project in near[:MAX_OFFERED])}?" if near else ""
        return _default_reply(box, current, f"There is no project called {_quote(_as_said(box, words))}.{close} {start}", left)
    if all(project.completed_at for project in named):
        return _default_reply(box, current, f"{_quote(named[0].name)} is finished, so it can't be the default project. {start}", left)
    return _default_reply(box, current, start, left)


def _project_key(words: str) -> str:
    return _key(re.sub(r"\sproject$", "", words, flags=re.IGNORECASE))


def _default_reply(box: _Box, project: Project, answer: str, left: str = "") -> ProjectReply:
    return ProjectReply(f"{answer} To use another one, press Change default in Projects. Nothing was changed.{left}",
                        sources=_records(box, [project]), focus=Focus(area="projects", ids=[project.id]))


def _reopen(box: _Box, words: str) -> ProjectReply | None:
    """One project, and any second request offered as a message of its own."""
    whole = _named(box, words) or _only_finished(box, words)
    if whole is None or not (whole.this or whole.projects and whole.certain):
        for head, rest in _divided(words):
            named = _named(box, head) or _only_finished(box, head)
            if named is not None and (named.this or named.projects and named.certain):
                return _and_then(box, _change(box, "reopen_project", named), rest)
    return _change(box, "reopen_project", whole)


def _spelled(said: str) -> str:
    """Correct a mistyped first word, as in "finsh the Essay project"."""
    first, _, rest = said.partition(" ")
    verbs = ("finish", "finished", "complete", "completed", "reopen", "unfinish", "create")
    close = get_close_matches(first.lower(), verbs, 1, 0.83) if len(first) > 4 and first.lower() not in verbs and not _REAL_WORD.fullmatch(first) and re.search(r"\bproject\b", rest, re.IGNORECASE) else []
    return f"{close[0]} {rest}" if close else said


def _several(box: _Box, said: str) -> ProjectReply | None:
    """"finish all projects" and "create projects Art and Music": each one goes on a card of its own."""
    changed = _CHANGE_SEVERAL.fullmatch(said)
    if changed:
        kind = "reopen_project" if changed["reopen"] else "finish_project"
        fitting = [project for project in box.projects if project.completed_at] if changed["reopen"] else _open(box)
        verb = "reopen" if changed["reopen"] else "finish"
        if not fitting:
            return ProjectReply(f"There is no {'finished' if changed['reopen'] else 'open'} project to {verb}.", "unsupported")
        return ProjectReply(f"I can {verb} one project at a time, so you can review each one. Nothing was changed.", "unsupported",
                            suggestions=_offers(kind, fitting))
    created = _CREATE_SEVERAL.fullmatch(said)
    if created is None or _is_task(box, re.sub(r"^(?:create|make|add|start|set up) ", "", _normal(said))):
        return None
    names = [_as_said(box, name.strip(" \"“”'‘’")) for name in re.split(r"\s?,\s?(?:and\s)?|\sand\s", created["names"])]
    names = [name for name in dict.fromkeys(names) if name]
    names = names[:next((place for place, name in enumerate(names) if _ORDER.match(name)), len(names))]
    # "add projects section to portfolio and resume" is a task.
    if len(names) < 2 or not _SAYS_SEVERAL.search(said) and not all(name[0].isupper() for name in names):
        return None
    return ProjectReply("I can create one project at a time. Nothing was changed.", "unsupported",
                        suggestions=[say(f"Create a project called {name}") for name in names[:MAX_OFFERED]])


def _only_finished(box: _Box, words: str) -> _Named | None:
    """"reopen Essay" is about a task, unless no task fits and exactly one finished project has that name."""
    if match_names(list(box.tasks), words, lambda task: task.title)[0]:
        return None
    named = [project for project in box.projects if project.completed_at and _key(project.name) == _key(words)]
    return _Named(words, named) if len(named) == 1 else None


# ------------------------------------------------------------------ which project


def _key(name: str) -> str:
    return _LEAD.sub("", _normal(name))


def _named(box: _Box, phrase: str) -> _Named | None:
    """The projects a phrase with the word "project" names; None when it does not name one, or names a task."""
    said = _normal(phrase)
    if not re.search(r"\bprojects?\b", said) or _is_task(box, said):
        return None
    if _THIS.fullmatch(said):
        if not re.match(r"this\b|.*\b(?:whole|entire)\b", said) and match_names(list(box.tasks), said, lambda task: task.title)[0]:
            return None
        return _Named("", [project for project in box.projects if project.id == box.selected], this=True)
    plain = _LEAD.sub("", said)
    part = _PROJECT_FIRST.fullmatch(plain) or _PROJECT_LAST.fullmatch(plain)
    if part is None and not any(_key(project.name) == plain for project in box.projects):
        return None
    words = part["x"] if part else plain
    for name in dict.fromkeys((plain, _LEAD.sub("", words))):
        exact = [project for project in box.projects if _key(project.name) == name]
        if exact:
            return _Named(name, exact)
    if _ABOUT_WORK.search(words) or find_day(words, _today()):
        return None
    found, certain = match_names(list(box.tasks), said, lambda task: task.title)
    if found and certain:
        return None
    found, certain = match_names(box.projects, words, lambda project: project.name)
    if not found and not _PROJECT_LAST.fullmatch(plain) and not _GIVES_NAME.search(box.message):
        return None
    return _Named(words, found, certain)


def _as_said(box: _Box, words: str) -> str:
    """The user's own capitals and apostrophes for words read from a normalized copy of the message."""
    typed = box.message.replace("’", "'")
    found = list(re.finditer(rf"(?<!\w){re.escape(words)}(?!\w)", typed, re.IGNORECASE)) if words else []
    found = [match for match in found if match[0] == words] or found  # "called Art and add art supplies" keeps "Art".
    return box.message[found[-1].start():found[-1].end()] if found else words


def _is_task(box: _Box, said: str) -> bool:
    return any(_key(task.title) == _LEAD.sub("", said) for task in box.tasks)


def _today() -> date:
    from backend.domain.calendar import application_today

    return application_today()[0]


# ------------------------------------------------------------------ finishing and reopening


def _finish(box: _Box, said: str) -> ProjectReply | None:
    said = _NO_NEW_ONE.sub("", said)
    whole = _finish_words(box, said)
    if whole is not None and whole.projects and whole.certain or whole is not None and whole.this:
        return _change(box, "finish_project", whole)
    for head, rest in _divided(said):
        named = _finish_words(box, head)
        if named is not None and (named.this or named.projects and named.certain):
            return _and_then(box, _change(box, "finish_project", named), rest)
        if _creation(_MOVE_ON.sub("create ", rest), one=named is not None) is not None:
            # The rest creates a project, so "finish Essay" is about one too.
            reply = _change(box, "finish_project", named) if named else _beside_a_new_one(box, head)
            return _and_then(box, reply, rest) if reply else None
    if whole is not None:
        return _change(box, "finish_project", whole)
    return _several_projects(box, said) or _bare(box, said)


def _finish_words(box: _Box, said: str) -> _Named | None:
    """The project these words say is finished."""
    for pattern in _FINISH:  # "finished with X" before "finished X".
        found = pattern.fullmatch(said)
        if found:
            named = _named(box, found["x"])
            if named is not None:
                return named
    stated = _IS_DONE.fullmatch(said)
    named = _named(box, stated["x"]) if stated else None
    return named if named and (named.this or named.projects and named.certain) else None


def _divided(said: str) -> Iterator[tuple[str, str]]:
    for cut in islice(_JOIN.finditer(said), MAX_JOINS):
        head, rest = said[:cut.start()].strip(), said[cut.end():].strip()
        if head and rest:
            yield head, rest


def _and_then(box: _Box, reply: ProjectReply, rest: str) -> ProjectReply:
    """The finish card, and the second change offered as a message of its own."""
    created = _creation(_MOVE_ON.sub("create ", rest), one=True)
    if created is None and reply.proposal is None:
        return reply
    if created is not None:
        name, left = _divide_name(created)
        name = _as_said(box, name)
        if not name:
            return ProjectReply(f"{reply.answer} Then say “Create a project called NAME” to start the next one.", reply.kind, reply.proposal,
                                suggestions=reply.suggestions)
        more = f"\nNot included: {_quote(left)}." if left else ""
        return ProjectReply(f"{reply.answer} Then create {_quote(name)} on a card of its own.{more}", reply.kind, reply.proposal,
                            suggestions=[*reply.suggestions, say(f"Create a project called {name}")])
    other = _named(box, rest)
    if other and len(other.projects) == 1 and other.certain:
        rest = f"Finish {project_words(other.projects[0].name)}"
    elif not re.match(rf"(?:{_VERBS})\b", rest, re.IGNORECASE):
        # "but keep the draft open" may limit the change, so nothing is prepared.
        return ProjectReply(f"I couldn't use {_quote(rest)}. A project is finished as a whole, with all its tasks. Send that request on its own. Nothing was changed.",
                            "unsupported")
    offered = [] if _POINTS_BACK.search(rest) else [say(rest[0].upper() + rest[1:])]
    return ProjectReply(f"{reply.answer}\nNot included: {_quote(rest)}. Each project change goes on a card of its own.", reply.kind, reply.proposal, suggestions=offered)


def _several_projects(box: _Box, said: str) -> ProjectReply | None:
    """"finish the Essay and Biology projects"."""
    found = next((match for pattern in _FINISH if (match := pattern.fullmatch(said))), None)
    words = _normal(found["x"]) if found else ""
    if not words.endswith("projects") or _is_task(box, words) or re.search(r"\b(?:in|from|for|tasks?)\b", words) or match_names(
            list(box.tasks), words, lambda task: task.title)[0]:
        return None
    named = [project for project in _open(box) if f" {_key(project.name)} " in f" {words} "]
    return ProjectReply("I can finish one project at a time, so you can review each one. Nothing was changed.", "unsupported",
                        suggestions=_offers("finish_project", named or _open(box)))


def _bare(box: _Box, said: str) -> ProjectReply | None:
    """"finish Essay" is about a task, unless no task fits and exactly one open project has that name."""
    found = next((match for pattern in _FINISH if (match := pattern.fullmatch(said))), None)
    if found is None or match_names(list(box.tasks), found["x"], lambda task: task.title)[0]:
        return None
    # The default is included, so that the answer says why it can't be finished.
    named = [project for project in box.projects if project.completed_at is None and _key(project.name) == _key(found["x"])]
    return _change(box, "finish_project", _Named(found["x"], named)) if len(named) == 1 else None


def _beside_a_new_one(box: _Box, said: str) -> ProjectReply | None:
    """"finish Essay" in a message that also starts a new project. A task with that name makes it a question."""
    found = next((match for pattern in (*_FINISH, _IS_DONE) if (match := pattern.fullmatch(said))), None)
    if found is None:
        return None
    exact = [project for project in box.projects if _key(project.name) == _key(found["x"])]
    named, certain = (exact, True) if exact else match_names(_open(box), found["x"], lambda project: project.name)
    if not named or not certain:
        return None
    waiting = [task for task in box.tasks if not task.completed]
    tasks = [task for task in waiting if _key(task.title) == _key(found["x"])] if exact else match_names(waiting, found["x"], lambda task: task.title)[0]
    if tasks:
        return ProjectReply(f"{_quote(found['x'])} could be the project {_quote(named[0].name)} or the task {_quote(tasks[0].title)}. Which one is finished? Nothing was changed.",
                            "unsupported", suggestions=[*_offers("finish_project", named), say(f"Mark the {tasks[0].title} task as done")])
    return _change(box, "finish_project", _Named(_normal(found["x"]), named))


def _open(box: _Box) -> list[Project]:
    return [project for project in box.projects if project.completed_at is None and not project.is_default]


def _change(box: _Box, kind: str, named: _Named | None) -> ProjectReply | None:
    if named is None:
        return None
    finishing = kind == "finish_project"
    fitting = [project for project in box.projects if (project.completed_at is None) == finishing and not (finishing and project.is_default)]
    if named.this and not finishing:
        named = replace(named, projects=[project for project in named.projects if project in fitting])  # An open one is not what "reopen this" means.
    if named.this and not named.projects:
        verb = "finish" if finishing else "reopen"
        if not fitting:
            return ProjectReply(f"There is no {'open' if finishing else 'finished'} project to {verb}.", "unsupported")
        return ProjectReply(f"Which project should I {verb}? {_names(fitting)}", "unsupported", suggestions=_offers(kind, fitting))
    found = named.projects
    if not named.certain:
        found = [project for project in found if project in fitting]
    elif len(found) > 1:
        able = [project for project in found if project in fitting]  # "the bio project" means the one that can still change.
        if not able and len({_key(project.name) for project in found}) > 1:
            return ProjectReply(f"Every project that matches {_quote(_as_said(box, named.words))} is already {'finished' if finishing else 'open'}. {_names(found)}", "blocked",
                                suggestions=_offers("reopen_project" if finishing else "finish_project", found))
        found = able or found[:1]
    if not found or not named.certain:
        close = f" Did you mean {' or '.join(_quote(project.name) for project in found[:MAX_OFFERED])}?" if found else f" {_names(fitting)}" if fitting else ""
        return ProjectReply(f"There is no project called {_quote(_as_said(box, named.words))}.{close}", "unsupported", suggestions=_offers(kind, found or fitting))
    if len(found) > 1:
        if len({_key(project.name) for project in found}) == 1:
            return ProjectReply(f"{len(found)} projects are called {_quote(found[0].name)}. Rename one in Projects, or {'finish' if finishing else 'reopen'} it there.", "unsupported")
        return ProjectReply(f"Several projects match {_quote(_as_said(box, named.words))}. {_names(found)}", "unsupported", suggestions=_offers(kind, found))
    project = found[0]
    if finishing and project.completed_at is not None:
        return ProjectReply(f"{_quote(project.name)} is already finished, since {_finished_on(project)}. Nothing needs to change.", "blocked",
                            suggestions=[say(f"Reopen {project_words(project.name)}")])
    return _card(box, kind, {"project_id": project.id})


def _card(box: _Box, kind: str, arguments: dict[str, Any], note: str = "") -> ProjectReply:
    try:
        proposal = propose_action(box.db, box.timer, kind, arguments)
    except InvalidInput as exc:
        return ProjectReply(f"I can't prepare that change: {exc.message}", "blocked")
    return ProjectReply(f"Ready to apply: {proposal['summary']}. Review it, then choose Apply. Nothing has changed yet.{note}", "proposal", proposal)


def project_words(name: str) -> str:
    """The name as the user would say it in a message that is read back."""
    said = _normal(name)
    return name if said != "project" and re.search(r"\bproject$|^project\b", said) else f"the {name} project"


def _names(projects: list[Project]) -> str:
    more = f" and {len(projects) - MAX_SHOWN} more" if len(projects) > MAX_SHOWN else ""
    return f"Projects: {', '.join(_quote(project.name) for project in projects[:MAX_SHOWN])}{more}."


def _offers(kind: str, projects: list[Project]) -> list[dict[str, str]]:
    verb = "Reopen" if kind == "reopen_project" else "Finish"
    names = list(dict.fromkeys(project.name for project in projects if not project.is_default))
    return [say(f"{verb} {project_words(name)}") for name in names[:MAX_OFFERED]]


# ------------------------------------------------------------------ creating


def _creation(said: str, *, one: bool = False) -> str | None:
    """The words after "create a project called"; empty when no name was given."""
    said = re.sub(r"\banother$", "another one", said, flags=re.IGNORECASE) if one else said
    for number, pattern in enumerate(_CREATE):
        found = pattern.fullmatch(said)
        if found is None or (found["one"] and not one):
            continue
        name = (found["name"] or "").strip()
        starts = re.match(r"(?:create|make|add|start|begin|set\s+up|new|another)\b", said, re.IGNORECASE)
        if not starts or number and (not _typed_as_a_name(said, name) or _NOT_A_NAME.match(name) or find_day(name, _today()) or re.search(r"\bdue\b", name, re.IGNORECASE)):
            continue
        return name
    return None


def _typed_as_a_name(said: str, name: str) -> bool:
    """"new project Biology", not "new project idea". Capitals say nothing in "New Project Idea"."""
    return "project" in said and any(letter.isupper() for letter in name.split()[0])


def _divide_name(words: str) -> tuple[str, str]:
    """The project's name, and any second change after it. A quoted name is taken whole."""
    quoted = re.match(r"(?:[\"“](?P<name>[^\"”]+)[\"”]|['‘](?P<single>.+?)'(?!\w))\s*(?P<rest>.*)$", words, re.DOTALL)
    if quoted:
        return (quoted["name"] or quoted["single"]).strip(), re.sub(r"^[\s,;.]*(?:(?:and|then)\s+)*", "", quoted["rest"])
    cut = next((cut for cut in _THEN_CHANGE.finditer(words) if _is_order(cut[0], words[cut.end():])), None)
    return (words[:cut.start()].strip(), words[cut.end():].strip()) if cut else (words.strip(), "")


def _is_order(joined: str, rest: str) -> bool:
    """Whether the words after a name ask for something else, so "Research and Plan trips" stays whole."""
    rest = rest[:120]  # Read once per comma or "and", so a very long message stays quick.
    if rest[:1].isupper() and not re.search(r"[.;]|\bthen\b", joined, re.IGNORECASE):
        return False
    return bool(re.match("with ", rest, re.IGNORECASE) or re.search(r"\bthen\b", joined, re.IGNORECASE) or _ORDER.match(rest)
                or _POINTS_BACK.search(rest) or find_day(rest, _today()))


def _create(box: _Box, said: str) -> ProjectReply | None:
    words = _creation(said)
    if words is None or _is_task(box, re.sub(r"^(?:create|make|add|start|begin|set up) ", "", _normal(said))):
        return None
    name, rest = _divide_name(words)
    name = _as_said(box, name)
    if not name.strip(" \"“”'‘’"):
        return ProjectReply("What should the project be called? Say “Create a project called NAME”.", "unsupported")
    same = next((project for project in box.projects if _normal(project.name) == _normal(name)), None)
    note = f" You already have {'a finished' if same.completed_at else 'a'} project called {_quote(same.name)}; this would be another one." if same else ""
    if rest:
        note += f"\nNot included: {_quote(rest)}. Creating a project goes on a card of its own, so send that after you apply it."
    return _card(box, "create_project", {"name": name}, note)


# ------------------------------------------------------------------ questions


def _question(box: _Box, said: str) -> ProjectReply | None:
    listed = _listing(box, said)
    if listed is not None:
        return listed
    advice = _ADVICE.match(said)
    whether = _WHETHER.fullmatch(advice["rest"]) if advice else None
    for found in (whether, *(pattern.fullmatch(said) for pattern in _STATUS)):
        named = _named(box, found["x"]) if found else None
        if named is None:
            continue
        if not named.projects or not named.certain:
            known = box.projects if not named.projects else named.projects
            asked = "Which project do you mean?" if named.this else f"There is no project called {_quote(_as_said(box, named.words))}."
            return ProjectReply(f"{asked} {_names(known)}")
        lines = [_status(box, project) for project in named.projects[:MAX_SHOWN]]
        only = named.projects[0] if len(named.projects) == 1 else None
        if advice and only and only.completed_at is None and not only.is_default:
            lines.append(f"Finishing it is your decision, so nothing was changed. If you want it, say “Finish {project_words(only.name)}”.")
        return ProjectReply("\n".join(lines), sources=_records(box, named.projects), focus=Focus(area="projects", ids=[only.id]) if only else None)
    return None


def _listing(box: _Box, said: str) -> ProjectReply | None:
    found = next((match for pattern in _LIST if (match := pattern.fullmatch(said))), None)
    if found is None:
        return None
    done = bool(found["done"])
    shown = [project for project in box.projects if (project.completed_at is not None) == done]
    others = len(box.projects) - len(shown)
    if done:
        shown.sort(key=lambda project: str(project.completed_at), reverse=True)
        if not shown:
            return ProjectReply("You haven't finished a project yet.", sources=_records(box, []))
        head = f"You have finished {_count(len(shown))}."
    else:
        head = f"You have {_count(len(shown), 'open ')}."
    lines = "".join(f"\n• {project.name} — {_detail(box, project)}" for project in shown[:MAX_SHOWN])
    more = f"\nShowing {MAX_SHOWN} of {len(shown)}; Projects has the rest." if len(shown) > MAX_SHOWN else ""
    finished = f"\n{others} more {'is' if others == 1 else 'are'} finished." if others and not done else ""
    return ProjectReply(f"{head}{lines}{more}{finished}", sources=_records(box, shown),
                        suggestions=[say("Show my finished projects")] if finished else [])


def _status(box: _Box, project: Project) -> str:
    done, total = _progress(box, project)
    if project.completed_at is not None:
        counted = f"with {done} of {total} {_tasks(total)} done" if total else "with no tasks"
        return f"{_quote(project.name)} was finished on {_finished_on(project)}, {counted}."
    return f"{_quote(project.name)} is still open. {f'{done} of {total} {_tasks(total)} done.' if total else 'It has no tasks yet.'}"


def _detail(box: _Box, project: Project) -> str:
    done, total = _progress(box, project)
    counted = f"{done} of {total} {_tasks(total)} done" if total else "no tasks" if project.completed_at else "no tasks yet"
    return f"finished {_finished_on(project)}, {counted}" if project.completed_at else counted


def _progress(box: _Box, project: Project) -> tuple[int, int]:
    progress = completion_progress([task for task in box.tasks if task.project_id == project.id])
    return progress.completed, progress.total


def _finished_on(project: Project) -> str:
    day = ApplicationCalendar.from_environment().localize(project.completed_at).date()
    return f"{day:%a} {day}"


def _tasks(count: int) -> str:
    return "task" if count == 1 else "tasks"


def _count(number: int, kind: str = "") -> str:
    return f"{number} {kind}project{'' if number == 1 else 's'}"


def _records(box: _Box, projects: list[Project]) -> list[dict[str, Any]]:
    lines = [{"id": project.id, "title": project.name, "detail": _detail(box, project)[:1].upper() + _detail(box, project)[1:]} for project in projects[:MAX_SHOWN]]
    return [{"tool": "list_projects", "arguments": {}, "data": {"lines": lines, "empty": "No projects."}}]
