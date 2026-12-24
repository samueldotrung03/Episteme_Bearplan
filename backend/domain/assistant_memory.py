"""Which task "it" means: the browser sends back the IDs the last reply was about.

Nothing is stored here or anywhere else in the service, and a message read here sends no remembered
title to a model. A message refers back only through a wording listed below, read from the user's own
words, so a wrong router guess cannot turn "add it to my list" into a change to a task.
The reference is replaced by a stand-in that holds the exact ID, and the request then takes
the same path, with the same checks, as one that names its task.

Two rules keep "it" exact. The whole message must be accounted for: a listed wording, a day, a
duration, a named project, and fillers; any other word means nothing is prepared (unread). And a
message that names a task, or tries to, replaces the memory whatever became of it (subject).
"""
from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
import re

from backend.domain.action_library import (
    _BESIDE, _DEADLINE, _FIELD_WORDS, _GENERIC, _NOTE_TEXT, _PAST_CHANGE, _PLAN_VERB, _POLITE, _RENAME, _VERBS, CANNOT, LIBRARY, Choice, Gate, Pending, Slots,
    apply_choice, asks_a_question, correct_intent, existing_work, memory_note, parse_shift, plan_time, stated_days, told_apart,
)
from backend.domain.assistant_answers import _DONE_SAID, _DUE_WORDS, _PLAIN, _PLAN_SAID, _TIME_SAID, asks_about
from backend.domain.request_words import (
    _COUNT, _DURATION, _MONTHS, _SHIFT, _SPELLINGS, _TIME, _WEEKDAYS, STAND_IN, _day_phrases, _normal, _unquoted, is_pronoun, is_singular_reference,
    match_names, parse_minutes, parse_week, stand_in,
)
from backend.domain.tasks import Task

MAX_RECENT = 5

_SINGULAR = re.compile(r"(?<![\w'-])(?P<words>(?:(?:the|that|this)\s+)?same\s+(?:one|task|thing|item)|(?:that|this)\s+(?:one|task|thing|item)"
                       r"|the\s+(?:task|same)|it|that|this)(?P<own>'s|(?<=it)s|(?<=that)s)?(?![\w-])", re.IGNORECASE)
_PLURAL = re.compile(r"(?<![\w'-])(?P<words>(?:(?:the|those|these)\s+)?(?:same\s+)?(?:ones|tasks|things|items)|them|those|these)(?P<own>'s)?(?![\w-])",
                     re.IGNORECASE)

_T = STAND_IN
_DAY_NAMES = "|".join(sorted((*_WEEKDAYS, *_MONTHS), key=len, reverse=True))
# What may follow the reference. After "that" any other word is a noun: "move that essay".
_AMOUNT = rf"{_COUNT}\s+(?:more\s+)?(?:day|week)s?\b(?:\s+(?:later|earlier|sooner|back|forward)\b)?"  # "push it 2 days": the day is asked for.
_NEXT = re.compile(rf"\s*(?:$|\d|{_AMOUNT}|(?:to|on|for|by|from|until|till|as|at|in|due|today|tonight|tomorrow|tmrw?|tmw|this|next|again|now|please|instead"
                   rf"|done|complete[d]?|finished|incomplete|unfinished|not|off|back|forward|early|earlier|later|sooner|already|and|then|with|{_DAY_NAMES})\b)")
# "finish this friday" names a day, not a task.
_DAY_NEXT = re.compile(rf"\s*(?:morning|afternoon|evening|{_DAY_NAMES})\b")
_NOW_DONE = r"now|already|today|yesterday|tonight|finally|please|thanks|thank you|just now|last night|this morning"
_WHEN_DONE = rf"(?:\s+(?:{_NOW_DONE}|(?:on\s+)?(?:{_DAY_NAMES})))*"
_DONE = re.compile(
    _POLITE + r"(?:(?:(?:i|we)\s+)?(?:(?:ve|have|just|already|finally|now|also)\s+)*"
    rf"(?:(?:finished|completed|did|submitted|(?:turned|handed)\s+in|wrapped\s+up)\s+{_T}|(?:turned|handed)\s+{_T}\s+in|got\s+{_T}\s+done)"
    rf"|(?:(?:i|we)\s+(?:m|am|re|are)\s+)?(?:(?:all|now|finally|already)\s+)*(?:done|finished)\s+with\s+{_T}"
    rf"|{_T}\s+was(?:\s+(?:all|now|already|finally|not|yet))*\s+(?:done|finished|complete[d]?|submitted)){_WHEN_DONE}$")
# "it is finished saturday" may be a plan, so the present tense takes no weekday.
_IS_DONE = re.compile(_POLITE + rf"{_T}\s+(?:is|s)(?:\s+(?:all|now|already|finally|not|yet))*\s+(?:done|finished|complete[d]?|submitted)(?:\s+(?:{_NOW_DONE}))*$")

_FIELD = r"(?P<field>deadline|due\s+(?:date|day)|notes?|title|(?:time\s+)?estimate)"
_EDIT = (r"(?:change|set|update|edit|modify|move|push|extend|make|adjust|shift|delay|postpone|bring|clear|remove|delete|erase|drop|get\s+rid\s+of"
         r"|cancel|add|write|put|leave|append|jot(?:\s+down)?|replace|rewrite|no)")
_FIELD_OF = tuple(re.compile(_POLITE + pattern) for pattern in (
    rf"{_EDIT}\s+(?:(?:the|a|an|another|any|some|my|new)\s+)*{_FIELD}\s+(?:of|for|on|from|to)\s+{_T}(?P<tail>.*)$",
    rf"{_EDIT}\s+(?:to\s+)?{_T}\s+s\s+{_FIELD}(?P<tail>.*)$",
    rf"{_T}\s+s\s+{_FIELD}(?P<tail>\s+(?:is|should\s+be)\b.*)$",
))
_DUE_ON = re.compile(_POLITE + rf"(?:(?:make|set)\s+{_T}|{_T}\s+(?:is|s|should\s+be)(?:\s+now)?)\s+due\b(?P<tail>.*)$")
_RETITLE = re.compile(_POLITE + rf"(?:rename|retitle)\s+{_T}(?P<tail>(?:\s+(?:to|as)\b.*)?)$")
_CHANGE = re.compile(_POLITE + rf"(?:change|edit|update|modify|extend)\s+{_T}(?P<tail>.*)$")
_COMPLETE = re.compile(_POLITE + rf"(?:complete|finish|reopen|uncheck|unmark)\s+{_T}(?P<tail>.*)$")
_MARK = re.compile(_POLITE + rf"(?:mark|(?:check|tick|cross)(?=.*\boff\b))\s+(?:off\s+)?{_T}(?P<tail>.*)$")
_MARKED = re.compile(r"\b(?:done|complete[d]?|finished|incomplete|unfinished|off)\b")
_START = re.compile(_POLITE + r"(?:let me\s+)?(?:(?:start|begin)\s+(?:work(?:ing)?\s+on\s+)?|(?:work|focus)\s+on\s+|study\s+|track\s+|do\s+"
                    rf"|(?:start|begin|set|run)\s+(?:an?\s+|the\s+)?(?:.*\s)?(?:timer|countdown|session|pomodoro)\s+(?:for\s+(?:\S+\s+){{1,4}}?)?(?:on|for|with)\s+){_T}(?P<tail>.*)$")
_PLAN = re.compile(_POLITE + rf"(?P<verb>{_PLAN_VERB})\s+{_T}(?P<tail>.*)$")
_PLAN_LATER = re.compile(r"\b(?:day|date|later|sooner|earlier|week|weekend|month)\b")
_PLAN_ALONE = re.compile(r"(?:\s+(?:again|instead|now|please|back|forward|off))*$")
# "make it friday" could move the planned day or the deadline.
_SOME_DAY = re.compile(_POLITE + rf"(?:make|set|change|switch)\s+{_T}(?P<tail>.*)$")

# ---- the words a request about "it" may hold besides the wording above; see unread()
_VERB = re.compile(rf"\b(?:{_VERBS})\b")
_FIELD_LEFT = re.compile(rf"\b(?:{_FIELD_WORDS}|title)\b")
# Only a new title and note text are free; refusal() looks for a second change after a new title.
_FREE = re.compile(r"^\s*(?:(?:title|notes?)\b\s*)?(?::|(?:to|as|saying|that\s+says)\b)\s*\S", re.IGNORECASE)
_COURTESY = re.compile(r"\b(?:please|ok|okay|now|instead|thanks|thank you|then|just|for me|for now|if possible|if you can)\b")
_FILLER = frozenset("please ok okay now instead for me thanks thank you then just "
                    "to on by from in at the of as is be should until till or".split())
# Linking words count only in front of something accounted for: "until friday", never "mark it done or".
_LINKS = {"complete_task": "as is s to be by on from of the for", "assign_task_date": "to on for by from at the until till or",
          "update_task": "to on by from at the of for is be should as or until till", "start_timer": "for at on from the in"}
_STATUS_SAID = re.compile(r"\b(?:not\s+(?:yet\s+)?)?(?:done|complete[d]?|finished)\b|\b(?:incomplete|unfinished)\b"
                          r"|(?<!\bnot )\boff(?:\s+(?:of\s+)?(?:my|the)\s+(?:to-?\s?do\s+)?list)?\b")
_MOVE_TAIL = r"\b(?:back|forward|again|up|over)\b"
_NO_DAY_TAIL = r"\b(?:an?|another|other|different|day|date|later|sooner|earlier|week|weekend|month)\b"  # These lead to a question.
_START_HEAD = frozenset("start begin set run work working focus study track do timer countdown session pomodoro a an with on for the to can could would will we i "
                        "you me want need let s d like go ahead minute please now just".split())
_WORK_NOUNS = frozenset("task tasks todo todos to-do to-dos assignment assignments homework thing things item items stuff project projects".split())
_ASKING = (_PLAIN - _WORK_NOUNS) | frozenset("when how long until till before past overdue incomplete unfinished open marked ever total far overall altogether "
                                             "need submit turn hand s ve m re d not or".split())

# ---- words that never name a task, for subject()
_PEOPLE = frozenset("professor prof teacher ta instructor lecturer tutor boss manager mom dad friend roommate classmate".split())
_CHAT = frozenset(
    "help commands examples thanks thank thx ty cheers great perfect cool nice good fine awesome cancel cancelled never nevermind nvm mind forget scratch "
    "undo revert last action nope nah hello hi sorry wait hmm um uh oh lol wow really maybe mean meant think guess know say said says tell told ask asked "
    "sure right wrong correct yep yeah yup don won didn haven hasn couldn shouldn wasn doesn ain t re d ll he she they them his her him who why where whose "
    "someone somebody everyone possible alright days weeks two three four five six seven eight nine ten "
    "moved pushed postponed delayed rescheduled shifted changed extended bumped planned scheduled added assigned canceled started paused marked wants "
    "reopened renamed deleted removed deleting removing changing adding saved saving spent spend erase trash rid recommend suggest better best both all "
    "its actually those these same ones everything nothing any soon sooner".split()) | frozenset(_SPELLINGS) | frozenset("tmrw eod eow eom fortnight couple few".split())
_KNOWN = _BESIDE | _PLAIN | _CHAT | _PEOPLE
# "my homework" and "the first one" mean something, but not certainly the remembered task.
_SOMETHING_ELSE = re.compile(r"\b(?:my|our|the)\s+(?:homework|assignments?|projects?)\b|\bthe\s+(?:(?!same\b)\w+\s+)?ones?\b"
                             r"|\b(?:the|that|this)\s+(?!same\b)\w+\s+(?:ones?|task|thing|item|to-?do|assignment|project)\b")
# "should I move it to friday?", "my prof moved it"
_ACTED_ON = re.compile(rf"(?:\b(?:{_VERBS})\b|{_PAST_CHANGE.pattern})\s+(?:it|that|this)\b")


@dataclass(frozen=True)
class Reference:
    """A message about a remembered task, ready for the checks every named task goes through."""
    words: str  # The user's own words, such as "it".
    intent: str  # A change from the library, or "question".
    message: str  # With the stand-in where those words were. For code only.
    name: str  # The stand-in.
    possible: tuple[Task, ...]
    tasks: tuple[Task, ...]  # Every task, and the remembered one again under the stand-in.
    answer: str | None = None  # Said instead of preparing a change.
    unclear: bool = False  # Words were left over, so the message may be about something else.

    @property
    def task(self) -> Task | None:
        return self.possible[0] if len(self.possible) == 1 else None

    def readable(self, text: str) -> str:
        return text.replace(self.name, self.task.title if self.task else self.words)

    def slots(self, extracted: Slots, today: date) -> tuple[str, Slots]:
        """The change and its details. Of the router's details only those the wording cannot settle are kept."""
        intent = correct_intent(self.intent, self.message, list(self.tasks), today)
        found = existing_work(self.message, None, list(self.tasks), today, intent) if intent == "complete_task" else None
        if found:
            intent, details = found  # "finish it by friday" sets a deadline.
            return intent, self._pointed(details)
        notes = None if extracted.notes and is_pronoun(extracted.notes) else extracted.notes
        return intent, self._pointed(Slots(date=extracted.date, duration_minutes=extracted.duration_minutes, complete=extracted.complete, notes=notes))

    def _pointed(self, details: Slots) -> Slots:
        return details.model_copy(update={"task": self.words, "task_id": self.task.id if self.task else None})


def remembered(recent: Sequence[str], tasks: list[Task]) -> list[Task]:
    """The tasks the browser sent back that still exist, in its order."""
    by_id = {task.id: task for task in tasks}
    return [by_id[task_id] for task_id in dict.fromkeys(recent) if task_id in by_id]


def bounded(task_ids: Sequence[str]) -> list[str]:
    """Too many tasks to mean one of them are not remembered at all."""
    found = list(dict.fromkeys(task_ids))
    return found if len(found) <= MAX_RECENT else []


def about(gate: Gate, unchanged: list[str]) -> list[str]:
    """The tasks a change request's reply is about. One that is only a guess waits until the user confirms it."""
    intent, slots = gate.pending.intent, gate.pending.slots
    if intent == "create_task" or (intent == "carry_over_week" and gate.proposal):
        return []
    if slots.task_id:
        return [slots.task_id]
    session = gate.proposal["preview"].get("session") if gate.proposal else None
    if session:
        return [session["task_id"]]
    if gate.guessed:
        return []
    offered = (gate.choices or {}).get("task_id")
    return bounded([option["value"] for option in offered]) if offered else unchanged


def answers_task_question(pending: Pending, gate: Gate, message: str, recent: list[Task]) -> tuple[Pending, list[str]] | None:
    """"that one" after "Which task do you mean?": the remembered task, if the open question allows it."""
    if "task" not in LIBRARY[pending.intent].required or gate.pending.slots.task_id or not is_singular_reference(message):
        return None
    offered = {option["value"] for option in (gate.choices or {}).get("task_id", [])}
    possible = [task.id for task in recent if not gate.choices or task.id in offered]
    if not possible:
        return None
    # As if chosen: an exact task needs no project to locate it.
    chosen = apply_choice(pending, Choice(slot="task_id", value=possible[0]))
    slots = chosen.slots.model_copy(update={"task": _normal(message), "task_id": possible[0] if len(possible) == 1 else None, "task_label": None})
    return chosen.model_copy(update={"slots": slots}), possible


def subject(message: str, tasks: list[Task]) -> list[str] | None:
    """The tasks a message names, whatever is done about it; None when it names none, so "it" keeps its meaning.

    Empty when something is named that is not certainly one of the tasks: "it" then means nothing.
    """
    message = message.replace("’", "'").replace("‘", "'")
    free = [found.start(group) for found in (_NOTE_TEXT.search(message), _RENAME.search(message)) if found
            for group, text in found.groupdict().items() if text]
    said = f" {_normal(message[:min(free)] if free else message)} "
    named: list[str] = []
    vague = False
    for title in sorted({_normal(task.title) for task in tasks}, key=len, reverse=True):
        if not title or _GENERIC.fullmatch(title) or f" {title} " not in said:
            continue
        said = said.replace(f" {title} ", " | ")
        vague = vague or set(title.split()) <= _KNOWN  # A task called "Study": the word may only be a verb.
        named += [task.id for task in tasks if _normal(task.title) == title]
    # "I called mom" may be about the task "Call mom".
    if _SOMETHING_ELSE.search(said) or set(said.split()) & _PEOPLE & {word for task in tasks for word in _normal(task.title).split()}:
        return []
    # Whatever else is not a known word is an attempt to name something.
    said = re.sub(r"[/&+–—]|(?<!\w)-|-(?!\w)", " ", said)
    runs = " ".join("|" if word in _KNOWN or re.match(r"\W*\d|\W+$", word) else word for word in said.split()).split("|")
    for run in filter(None, map(str.strip, runs)):
        found, certain = match_names(tasks, run, lambda task: task.title)
        if not found or not certain:
            return []
        named += [task.id for task in found]
    if named:
        return [] if vague else bounded(named)
    # "delete notes" may mean the task "Lecture notes".
    command = re.match(_POLITE + rf"(?:{_VERBS})\s+(?:(?:the|my)\s+)?(?P<object>[^\s|]+)$", said.strip())
    if command and not is_pronoun(command["object"]) and not _GENERIC.fullmatch(command["object"]) and match_names(
            tasks, command["object"], lambda task: task.title)[0]:
        return []
    return None


def acts_on_it(message: str) -> bool:
    """Whether a message that got no direct answer is still about changing "it"."""
    return bool(_ACTED_ON.search(_normal(message)))


def refer(message: str, recent: list[Task], tasks: list[Task], projects: dict[str, str], today: date) -> Reference | None:
    """The remembered task a message points back to; None when no listed wording does."""
    message = message.replace("’", "'").replace("‘", "'")
    if recent:
        name = stand_in(recent[0].id)
        for found in _SINGULAR.finditer(_unquoted(message)):
            read = _read(message, found, name, today)
            if read is None:
                continue
            intent, said, rest = read
            possible = _in_named_project(rest, recent, projects)
            if not possible:
                return None
            alias = possible[0].model_copy(update={"title": name})
            words = _normal(found["words"])
            shown = " or ".join(_named(task, tasks, projects) for task in possible)
            left = unread(intent, message[:found.start()], message[found.end():], projects)
            answer = None
            if left and intent != "question" and (_VERB.search(left) or intent == "update_task" and _FIELD_LEFT.search(left)):
                answer = CANNOT["together"]
            elif left:
                answer = f"I'm not sure what all of that means, so nothing was changed. Do you mean {shown}, or another task? Ask again with the task's title."
            elif intent == "either":
                answer = _which_change(said, words, rest, possible, projects, today)
            elif intent == "question" and len(possible) > 1:
                answer = f"Which task do you mean by “{words}”: {shown}? Ask again with its title."
            return Reference(words, intent, said, name, tuple(possible), (*tasks, alias), answer, bool(left))
    for found in _SINGULAR.finditer(_unquoted(message)) if not recent else ():
        # Measured Dec 22: with nothing remembered, "how much time did I spend on it?" got the total for every task.
        name = stand_in("unknown")
        read = _read(message, found, name, today)
        if read and read[0] == "question" and not unread("question", message[:found.start()], message[found.end():], projects):
            words = _normal(found["words"])
            return Reference(words, read[0], read[1], name, (), tuple(tasks), f"I can't tell which task “{words}” means. Ask again with its title.")
    for found in _PLURAL.finditer(_unquoted(message)):
        name = stand_in("several")
        read = _read(message, found, name, today)
        if read and read[0] != "question":
            return Reference(_normal(found["words"]), read[0], read[1], name, (), tuple(tasks), CANNOT["many"])
    return None


def _named(task: Task, tasks: list[Task], projects: dict[str, str]) -> str:
    details = ", ".join(filter(None, (projects.get(task.project_id), told_apart(task, tasks))))
    return f"“{task.title}”" + (f" ({details})" if details else "")


def unread(intent: str, before: str, after: str, projects: dict[str, str]) -> str:
    """The words around the reference that no rule accounts for. While any is left, the memory prepares and answers nothing.

    The listed wording already fixed the words before the reference, except in a question or "start a ... timer for it".
    """
    clock = plan_time(after) if intent in ("assign_task_date", "start_timer") else None
    if clock:  # "move it to friday at 3pm": the time is saved with the day.
        after = re.sub(rf"(?:\b(?:at|to|for)\s+|@\s*)?{re.escape(clock)}", " ", after, count=1, flags=re.IGNORECASE)
    around = _normal(f"{before} | {after}")
    if intent == "update_task" and re.search(r"\b(?:rename|retitle|title|notes?)\b", around) and _FREE.match(after):
        return ""
    if intent == "question":
        rest, _ = _plain_words(f"{before} | {after}", projects)
        for words in (_DUE_WORDS, _TIME_SAID, _DONE_SAID, _PLAN_SAID):
            rest = words.sub(" ", rest)
        return _outside(rest, _FILLER | _ASKING)
    rest, dated = _plain_words(after, projects)
    head = ""
    number = r"\b\d{1,3}\b"  # "start it for 25", but not "for 25 minutes or 30".
    if intent == "start_timer":
        head = re.sub(_POLITE, "", _plain_words(before, projects)[0].strip())
        if not _DURATION.search(" ".join(f"{before} | {after}".casefold().split())):
            head, rest = re.sub(number, "|", head, count=1), re.sub(number, "|", rest, count=1)
        head = _outside(head, _START_HEAD)
    elif intent == "complete_task":
        if re.search(r"\b(?:turned|handed)\s*$", before, re.IGNORECASE):
            rest = re.sub(r"^\s*in\b", " | ", rest)
        rest = re.sub(r"\b(?:already|again|finally|all)\b", " ", _STATUS_SAID.sub(" | ", rest, count=1))
    else:
        rest = rest if _SHIFT.search(_normal(after)) else re.sub(rf"\b{_AMOUNT}", " | ", rest, count=1)
        if intent == "assign_task_date":
            put_off = r"|^\s*off\b" if re.search(r"\bput\s*$", before, re.IGNORECASE) else ""  # "move it off friday" is something else.
            rest = re.sub(_MOVE_TAIL + put_off, " ", rest)
            rest = rest if dated else re.sub(_NO_DAY_TAIL, " | ", rest)
        else:
            rest = _FIELD_LEFT.sub(" | ", rest, count=1)
            if "estimate" in around and not _DURATION.search(after.casefold()):
                rest = re.sub(number, "|", rest, count=1)
    links = set(_LINKS.get(intent, _LINKS["update_task"]).split()) - ({"until", "till"} if intent == "update_task" and dated > 1 else set())
    rest = f"{' '.join(_COURTESY.sub(' ', rest).split())} "
    rest = re.sub(rf"(?<!\S)(?:(?:{'|'.join(links)})\s+)+(?=\|)", "", rest)
    return " ".join(filter(None, (head, _outside(rest, frozenset()))))


def _plain_words(text: str, projects: dict[str, str]) -> tuple[str, int]:
    """The text without its days, times, durations and "in PROJECT", and how many days it named."""
    rest = _unquoted(text)
    spans = _day_phrases(rest)
    for start, end in reversed(spans):
        rest = rest[:start] + " | " + rest[end:]
    rest = re.sub(r"(?<=[a-z])-(?=\w)|(?<=\d)-(?=[a-z])", " ", _TIME.sub(" | ", rest).casefold())
    rest = f" {_normal(_DURATION.sub(' | ', _SHIFT.sub(' | ', ' '.join(rest.split()))))} "
    for name in sorted(filter(None, map(_normal, projects.values())), key=len, reverse=True):
        rest = re.sub(rf" (?:in|for|from|under) (?:the |my )?{re.escape(name)}(?: project)? ", " | ", rest)
    return rest, len(spans)


def _outside(text: str, known: frozenset[str]) -> str:
    return " ".join(word for word in text.split() if word not in known and re.search(r"\w", word))


def _read(message: str, found: re.Match[str], name: str, today: date) -> tuple[str, str, str] | None:
    """The intent, the message with the stand-in, and the rest of the instruction, if this wording is about a task."""
    said = message[:found.start()] + name + ("'s" if found["own"] else "") + message[found.end():]
    if asks_a_question(message) or asks_about(said, name, today):
        return ("question", said, _normal(said).replace(name, " ")) if asks_about(said, name, today) else None
    bare = _normal(found["words"]) in ("this", "that", "these", "those")
    read = _change(_normal(said), message[found.end():], bare, today)
    return (read[0], said, read[1]) if read else None


def _change(said: str, raw_tail: str, bare: bool, today: date) -> tuple[str, str] | None:
    if _DONE.match(said) or _IS_DONE.match(said):
        return "complete_task", ""
    for pattern in _FIELD_OF:
        edit = pattern.match(said)
        if edit is None:
            continue
        if edit["field"].startswith("note"):
            # The rest is the note's own text. "add a note to that essay: ..." names the essay.
            marked = re.match(r"\s*(?:$|[:,;–-]|(?:saying|that\s+says|to|notes?)\b)", raw_tail, re.IGNORECASE)
            return None if bare and not marked else ("update_task", "")
        return ("update_task", edit["tail"]) if _NEXT.match(edit["tail"]) or re.match(r"\s+(?:is|should)\b", edit["tail"]) else None
    due = _DUE_ON.match(said)
    if due:
        return ("update_task", due["tail"]) if stated_days(due["tail"], today).mentioned or parse_week(due["tail"], today) else None
    if _RETITLE.match(said):
        return "update_task", ""
    either = _SOME_DAY.match(said)
    if either and not _DEADLINE.search(either["tail"]):
        days = stated_days(either["tail"], today)
        left = _normal(either["tail"])
        for day in days.named:
            left = left.replace(_normal(day), " ")
        if days.named and set(left.split()) <= {"to", "for", "on", "be", "instead", "please", "or"}:
            return "either", either["tail"]
    for pattern, intent in ((_CHANGE, "update_task"), (_COMPLETE, "complete_task"), (_MARK, "complete_task"), (_START, "start_timer"),
                            (_PLAN, "assign_task_date")):
        command = pattern.match(said)
        if command is None:
            continue
        tail = command["tail"]
        if not _NEXT.match(tail) or (bare and _DAY_NEXT.match(tail)):
            return None
        if pattern is _MARK and not _MARKED.search(tail) and "off" not in said[:command.start("tail")].split():
            return None
        if pattern is _START and re.match(_POLITE + r"do\b", said) and parse_minutes(tail) is None:
            return None  # "do it" alone says nothing about a countdown.
        if pattern is _PLAN and command["verb"] in ("bring", "carry") and not re.search(r"\b(?:to|forward)\b", tail):
            return None  # "bring it friday" takes it somewhere.
        if pattern is _PLAN and not (stated_days(tail, today).mentioned or _PLAN_LATER.search(tail) or re.search(rf"\b{_AMOUNT}", tail) or parse_shift(tail)
                                     or _PLAN_ALONE.match(tail) and command["verb"] not in ("put", "bring", "carry", "slide")):
            return None  # "put it on my list", "move it to the top"
        return intent, tail
    return None


def _in_named_project(rest: str, recent: list[Task], projects: dict[str, str]) -> list[Task]:
    """"mark it done in biology" cannot mean a remembered task in another project."""
    said = f" {_normal(rest)} "
    named = {key for key, name in projects.items() if _normal(name) and f" {_normal(name)} " in said and not set(_normal(name).split()) <= _BESIDE}
    return [task for task in recent if not named or task.project_id in named]


def _which_change(said: str, words: str, rest: str, possible: list[Task], projects: dict[str, str], today: date) -> str:
    days = stated_days(rest, today).named
    day = days[0] if len(days) == 1 else "friday"
    note = f" {memory_note(words, possible[0], projects)}" if len(possible) == 1 else ""
    return (f"Do you mean the planned day or the deadline? Say “move {words} to {day}” or “change the deadline of {words} to {day}”. "
            f"Nothing was changed.{note}")
