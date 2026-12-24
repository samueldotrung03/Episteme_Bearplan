"""The user's own words for days, times, durations, names and short replies.

Pure functions: no database and no model. Each one answers only when the wording
has a single meaning. Anything ambiguous returns None (or a question from
day_question), so the caller asks instead of guessing.
"""
from __future__ import annotations

from calendar import monthrange
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from difflib import SequenceMatcher
from fractions import Fraction
import re
from typing import Any

_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
_WEEKDAY_NAMES = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_WEEKDAYS = {name: index for index, names in enumerate((
    ("monday", "mon"), ("tuesday", "tue", "tues"), ("wednesday", "wed"), ("thursday", "thu", "thur", "thurs"),
    ("friday", "fri"), ("saturday", "sat"), ("sunday", "sun"))) for name in names}
_MONTHS = {name: index + 1 for index, names in enumerate((
    ("january", "jan"), ("february", "feb"), ("march", "mar"), ("april", "apr"), ("may",), ("june", "jun"),
    ("july", "jul"), ("august", "aug"), ("september", "sep", "sept"), ("october", "oct"), ("november", "nov"),
    ("december", "dec"))) for name in names}
_SPELLINGS = {
    **dict.fromkeys(("tmr", "tmrw", "tmw", "tommorow", "tomorow", "tommorrow", "tomorrrow"), "tomorrow"),
    **dict.fromkeys(("wendesday", "wensday", "wednsday", "wednesay"), "wednesday"),
    **dict.fromkeys(("thrusday", "thursaday", "thurday"), "thursday"),
    **dict.fromkeys(("teusday", "tuseday", "tusday"), "tuesday"),
    **dict.fromkeys(("saterday", "saturaday", "satuday"), "saturday"),
}
_COUNTS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
           "eight": 8, "nine": 9, "ten": 10, "a couple of": 2, "couple of": 2, "a couple": 2}


def _any(words) -> str:
    """A regex group of alternatives, longest first."""
    return "(?:" + "|".join(re.escape(word) for word in sorted(words, key=len, reverse=True)) + ")"


_W = _any([*_WEEKDAYS, *(key for key, value in _SPELLINGS.items() if value != "tomorrow")])
_TOMORROW = _any(["tomorrow", *(key for key, value in _SPELLINGS.items() if value == "tomorrow")])
_MONTH = _any(_MONTHS) + r"\.?"
_COUNT = r"(?:\d{1,3}|" + _any(_COUNTS) + ")"
_CLOCK = r"(?:(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(?:am|pm|a\.m\.?|p\.m\.?)|(?:[01]?\d|2[0-3]):[0-5]\d|noon|midnight)"
_PART = r"(?:(?:early|late)\s+)?(?:morning|afternoon|evening|night)"
_EOD = r"(?:eod|end\s+of\s+(?:the\s+)?day)"


def _normal(text: str) -> str:
    # Keep decimal points ("1.5 hours"); drop other punctuation.
    return " ".join(re.sub(r"[\"'“”‘’,!?;:()]|(?<!\d)\.|\.(?!\d)", " ", text.casefold()).split())


# --------------------------------------------------------------------------- days


def _day_words(text: str) -> list[str]:
    return re.sub(r"[,.]|\b(on|the|of|by|due)\b|(?<=\d)(st|nd|rd|th)\b", " ", text.strip().casefold()).split()


def _next_date(month: int, day: int, today: date) -> date:
    """The next occurrence, today included. ValueError when that year has no such date."""
    found = date(today.year, month, day)
    return found if found >= today else date(today.year + 1, month, day)


def _calendar_day(text: str, today: date) -> date | None:
    """ISO dates, today/tomorrow, weekdays and month-name dates."""
    words = _day_words(text)
    phrase = " ".join(words)
    if _DATE.fullmatch(phrase):
        return date.fromisoformat(phrase)
    if phrase in ("today", "tomorrow"):
        return today + timedelta(days=phrase == "tomorrow")
    if len(words) in (1, 2) and words[-1] in _WEEKDAYS and (len(words) == 1 or words[0] in ("this", "next")):
        target = _WEEKDAYS[words[-1]]
        if words[0] == "next":
            following_monday = today + timedelta(days=7 - today.weekday())
            return following_monday + timedelta(days=target)
        return today + timedelta(days=(target - today.weekday()) % 7)
    stated_weekday = None
    if len(words) > 1 and words[0] in _WEEKDAYS:
        stated_weekday, words = _WEEKDAYS[words[0]], words[1:]
    month = day = year = None
    for word in words:
        if word in _MONTHS and month is None:
            month = _MONTHS[word]
        elif word.isdecimal() and len(word) <= 2 and day is None:
            day = int(word)
        elif word.isdecimal() and len(word) == 4 and year is None:
            year = int(word)
        else:
            return None
    if month is None or day is None:
        return None
    found = date(year, month, day) if year else _next_date(month, day, today)
    return found if stated_weekday is None or found.weekday() == stated_weekday else None


def _spoken(text: str) -> str:
    """Day words in one spelling, without punctuation or a leading on/by/due/for."""
    said = re.sub(r"\b([ap])\.m\b\.?", r"\1m", text.replace("’", "'").strip().casefold())
    said = re.sub(r"'s\b|[,!?;]|(?<!\d)\.|\.(?!\d)", " ", said)
    said = " ".join(_SPELLINGS.get(word, word) for word in said.split())
    return re.sub(r"^(?:(?:on|by|due|for)\s+)+", "", said)


def _slash_dates(said: str, today: date) -> list[date]:
    """Every valid reading of M/D or D/M, with or without a year."""
    found = re.fullmatch(r"(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?", said)
    if not found:
        return []
    first, second, year = int(found[1]), int(found[2]), found[3]
    readings: list[date] = []
    for month, day in ((first, second), (second, first)):
        try:
            value = date(int(year) + (2000 if len(year) == 2 else 0), month, day) if year \
                else _next_date(month, day, today)
        except ValueError:
            continue
        if value not in readings:
            readings.append(value)
    return readings


def _day_of_month(day: int, which: str | None, today: date) -> date | None:
    """"the 5th": its next occurrence, or the one in this/next month when stated."""
    if not 1 <= day <= 31:
        return None
    year, month = today.year, today.month
    for offset in range(1, 14):
        possible = day <= monthrange(year, month)[1]
        if which and offset == (2 if which == "next" else 1):
            return date(year, month, day) if possible else None
        if not which and possible and date(year, month, day) >= today:
            return date(year, month, day)
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return None


def _day(said: str, today: date, past: bool) -> date | None:
    found = _calendar_day(said, today)
    if found:
        return found
    if re.fullmatch(rf"tonight|this (?:morning|afternoon|evening)|{_EOD}", said):
        return today
    if re.fullmatch(r"(?:the )?day after tomorrow", said):
        return today + timedelta(days=2)
    if said in ("yesterday", "last night"):
        return today - timedelta(days=1) if past else None

    # A part of the day or a clock time does not change which day is meant.
    timed = (re.fullmatch(rf"(?P<day>.+?)(?: (?:at|around|by|before|after|in the))? (?:{_CLOCK}|{_PART}|{_EOD})", said)
             or re.fullmatch(r"(?P<day>.+?) at \d{1,2}", said)
             or re.fullmatch(rf"(?:(?:at|by) )?(?:{_CLOCK}|{_PART}|{_EOD})(?: (?:on|of))? (?P<day>.+)", said))
    if timed:
        found = _day(timed["day"], today, past)
        if found:
            return found

    week_on = re.fullmatch(rf"(?:a|one) week (?:on )?({_W})", said)
    if week_on:
        return _calendar_day(week_on[1], today) + timedelta(days=7)
    ahead = re.fullmatch(rf"in ({_COUNT}) (day|week)s?(?: time)?", said)
    after = re.fullmatch(rf"({_COUNT}) (day|week)s? (?:from|after) (.+)", said)
    if ahead or after:
        count, unit = (ahead or after).group(1, 2)
        amount = int(count) if count.isdecimal() else _COUNTS[count]
        base = today if ahead or after[3] == "now" else _day(after[3], today, past)
        return base + timedelta(days=amount * (7 if unit == "week" else 1)) if base and amount else None

    coming = re.fullmatch(rf"(?:this )?(?:coming|upcoming) ({_W})", said)
    if coming:
        return _calendar_day(coming[1], today)
    before = re.fullmatch(rf"(?:this )?(?:last|past|previous) ({_W})", said)
    if before:
        return today - timedelta(days=(today.weekday() - _WEEKDAYS[before[1]]) % 7 or 7) if past else None
    in_week = (re.fullmatch(rf"(?P<w>{_W})(?: of| on)? (?P<which>this|next|last) (?P<span>week|weekend)", said)
               or re.fullmatch(rf"(?P<which>this|next|last) (?P<span>week)(?: on)? (?P<w>{_W})", said))
    if in_week:
        target, which = _WEEKDAYS[in_week["w"]], in_week["which"]
        if in_week["span"] == "weekend" and target < 5:
            return None
        found = today + timedelta(days=target - today.weekday() + {"this": 0, "next": 7, "last": -7}[which])
        return found if past or found >= today else None

    if re.fullmatch(r"(?:the )?end of (?:the |this )?month|eom", said):
        return today.replace(day=monthrange(today.year, today.month)[1])
    if re.fullmatch(r"(?:the )?end of next month", said):
        following = today.replace(day=1) + timedelta(days=32)
        return following.replace(day=monthrange(following.year, following.month)[1])
    ordinal = re.fullmatch(r"(?:the )?(\d{1,2})(?:st|nd|rd|th)(?: of (this|next) month)?", said)
    if ordinal:
        found = _day_of_month(int(ordinal[1]), ordinal[2], today)
        return found if found and (past or found >= today) else None
    iso = re.fullmatch(r"(\d{4})/(\d{1,2})/(\d{1,2})", said)
    if iso:
        return date(*map(int, iso.groups()))
    readings = _slash_dates(said, today)
    if readings:
        return readings[0] if len(readings) == 1 else None
    dated = re.fullmatch(rf"({_W}) (.+)", said)
    if dated:
        found = _day(dated[2], today, past)
        return found if found and found.weekday() == _WEEKDAYS[dated[1]] else None
    return None


def parse_day(text: str, today: date, *, past: bool = False) -> date | None:
    """Turn the user's day words into a date without a model; None means ask.

    Accepted: YYYY-MM-DD; today/tomorrow (and common spellings), tonight, end of
    day; a weekday or "this/coming <weekday>" (next occurrence, today included);
    "next <weekday>" (that day in the following Monday–Sunday week); "<weekday>
    this/next week"; "<month> <day>[, year]" or "<day> <month> [year]" (without a
    year, the next occurrence), optionally after its weekday ("Wednesday, Nov
    18th 2026"); "the 5th"; "in N days/weeks"; "a week from <day>"; end of the
    month; any of these with a part of the day or clock time. A weekday that
    disagrees with the date means ask (see weekday_conflict). Numeric forms count
    only when one reading is a real date: 12/30, but not 1/5 (see day_question).

    past=True also accepts yesterday and "last <weekday>", for questions only.
    """
    try:
        return _day(_spoken(text), today, past)
    except (ValueError, OverflowError):
        return None


_SHIFT = re.compile(rf"\bby\s+(?:another\s+)?(?P<count>{_COUNT})\s+(?:more\s+)?(?P<unit>day|week)s?\b(?!\s+(?:from|after)\b)")


def parse_shift(text: str) -> int | None:
    """Days in "by 3 days" or "by a week"; negative for an earlier day, None when the direction is unclear."""
    said = _normal(text)
    found = _SHIFT.search(said)
    if found is None:
        return None
    count = int(found["count"]) if found["count"].isdecimal() else _COUNTS[found["count"]]
    days = count * (7 if found["unit"] == "week" else 1)
    if re.search(r"\b(?:earlier|sooner|up)\b|\bbring\b.*\bforward\b", said):
        return -days or None
    return None if "forward" in said.split() else days or None


_WEEK_PHRASE = re.compile(r"\b(this|current|next|following|coming|last|previous|past)\s+week\b", re.IGNORECASE)
_WEEK_OFFSET = {"this": 0, "current": 0, "next": 7, "following": 7, "coming": 7, "last": -7, "previous": -7, "past": -7}


def parse_week(text: str, today: date) -> tuple[date, date, str] | None:
    """"this/next/last week" as a Monday–Sunday range in code (A-01), with the user's words."""
    found = _WEEK_PHRASE.search(text)
    if found is None:
        return None
    monday = today - timedelta(days=today.weekday()) + timedelta(days=_WEEK_OFFSET[found.group(1).casefold()])
    return monday, monday + timedelta(days=6), found.group(0)


def weekday_conflict(text: str, today: date) -> str | None:
    """Explain a weekday that disagrees with its date, e.g. "Wednesday, Nov 19 2026"."""
    stated, _, rest = _spoken(text).removeprefix("the ").partition(" ")
    # "friday in 2 weeks" counts from the weekday; it does not contradict it.
    if stated not in _WEEKDAYS or not rest or rest.startswith("in "):
        return None
    found = parse_day(rest, today)
    if found is None or found.weekday() == _WEEKDAYS[stated]:
        return None
    return (f"{found:%B} {found.day}, {found.year} is a {_WEEKDAY_NAMES[found.weekday()]}, "
            f"not a {_WEEKDAY_NAMES[_WEEKDAYS[stated]]}.")


# Phrases that name, or try to name, a day inside a longer message. Some never
# parse ("every friday", "next week"): recognizing them stops find_day from
# taking only the "friday" out of them.
_QUALIFIER = (r"(?:this|next|coming|upcoming|last|previous|past|every|each|other|first|second|third|fourth|fifth)")
_WHICH = r"(?:this|next|coming|following|current|last|previous|past)"
_WEEKDAY_PHRASE = (rf"(?:{_QUALIFIER}\s+)*(?P<w>{_W})(?:(?:\s+(?:of|on))?\s+(?:the\s+)?{_WHICH}\s+week(?:end)?"
                   rf"|\s+(?:after|before)\s+(?:next|last|that)\b)?")
_SIMPLE_DAY = (rf"(?:(?:the\s+)?day\s+after\s+{_TOMORROW}|{_TOMORROW}|today|now|(?:{_QUALIFIER}\s+)*{_W}"
               rf"|{_MONTH}\s+\d{{1,2}}(?:st|nd|rd|th)?|(?:the\s+)?\d{{1,2}}(?:st|nd|rd|th))")
_WITH_WEEKDAY = rf"(?:{_W}\s*,?\s+)?(?:the\s+)?"
_BEFORE_DAY = rf"(?:(?:{_CLOCK}|{_PART}|{_EOD})(?:\s+(?:on|of))?\s+)?"
_AFTER_DAY = (rf"(?:\s*,?\s+(?:(?:at|around|by|before|after|in\s+the)\s+)?(?:{_CLOCK}|{_PART}|{_EOD})(?!\w)"
              r"|\s+at\s+\d{1,2}(?![\w:]))?")


def _phrase(core: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![\w/#.-]){_BEFORE_DAY}(?P<core>{core}){_AFTER_DAY}(?![\w/])(?!-\w)", re.IGNORECASE)


_CLEAR_PHRASES = tuple(_phrase(core) for core in (
    r"\d{4}[-/]\d{1,2}[-/]\d{1,2}",
    rf"(?:the\s+)?day\s+after\s+{_TOMORROW}|{_TOMORROW}|today|tonight|yesterday|last\s+night|eod|eom",
    r"this\s+(?:morning|afternoon|evening)",
    r"(?:the\s+)?end\s+of\s+(?:(?:the|this|next)\s+)?(?:day|week|month)|eow",
    rf"in\s+{_COUNT}\s+(?:day|week)s?(?:\s+time)?",
    rf"{_COUNT}\s+(?:day|week)s?\s+(?:from|after)\s+{_SIMPLE_DAY}",
    rf"{_WHICH}\s+week\s+(?:on\s+)?{_W}",
    rf"(?:a|one)\s+week\s+(?:on\s+)?{_W}",
    rf"(?:{_WHICH}|the)\s+weekend|{_WHICH}\s+(?:week|month)",
    rf"{_W}\s*,?\s+(?:the\s+)?{_MONTH}\s+\d{{1,2}}(?:st|nd|rd|th)?(?:\s*,?\s+\d{{4}})?",
    rf"{_WITH_WEEKDAY}\d{{1,2}}(?:st|nd|rd|th)?\s+(?:of\s+)?{_MONTH}(?:\s*,?\s+(?:\d{{4}}|\d{{1,2}}(?:st|nd|rd|th)?))?",
    rf"{_MONTH}\s+\d{{1,2}}(?:st|nd|rd|th)?(?:\s*,?\s+\d{{4}})?",
    rf"(?:the\s+)?\d{{1,2}}(?:st|nd|rd|th)\s+of\s+{_WHICH}\s+month",
    rf"{_W}\s*,?\s+(?:the\s+)?(?:\d{{1,2}}(?:st|nd|rd|th)|\d{{1,2}}/\d{{1,2}}(?:/\d{{2,4}})?)",
))
_WEEKDAY_ALONE = _phrase(_WEEKDAY_PHRASE)
# "the 5th" and "12/30" also count things ("the 5th problem", "12/30 points").
_NUMBER_ALONE = _phrase(r"(?:the\s+)?\d{1,2}(?:st|nd|rd|th)|\d{1,2}/\d{1,2}(?:/\d{2,4})?")
_DAY_CUE = re.compile(r"(?:^|\b(?:on|by|for|due|until|till|to|from|is|about)\s+(?:the\s+)?)$", re.IGNORECASE)
_PHRASE_END = re.compile(r"\s*(?:$|[^\w\s]|(?:at|in|and|or|for|to|with|under|as|please|instead|then|but|if|because)\b)",
                         re.IGNORECASE)
_SHORT_CUES = {"sat": r"on|this|next|by|for|due", "sun": r"on|this|next|by|for|due",
               "mon": r"on|this|next|by|for|due|to|until|till|from|about",
               "wed": r"on|this|next|by|for|due|to|until|till|from|about"}
# "before friday" and "not friday" mention Friday without choosing it.
_NOT_THAT_DAY = re.compile(r"\b(?:before|after|since|not|except|besides|than)\s+(?:on\s+|for\s+|by\s+)?$", re.IGNORECASE)


# "Black Friday" and "Sunday school" are names, whatever stands around them.
_NAME_BEFORE = re.compile(r"\b(?:black|good|cyber|easter|ash|palm|fat|shrove|maundy|holy|super|giving|casual|taco|bloody)\s+$",
                          re.IGNORECASE)
_NAME_AFTER = re.compile(r"\s+(?:(?:night|morning)\s+)?(?:school|football|magazine|newspaper|times|roast|blues)\b", re.IGNORECASE)
# A day word inside other words is a title ("read Today magazine") unless a cue
# stands before it or the sentence goes on after it.
_DAY_BEFORE = re.compile(
    r"(?:^|[^\w\s]|\b(?:on|by|for|due|until|till|to|from|is|are|was|were|does|did|do|about|and|or|of|than|starting|through"
    r"|between|via|with|before|after|since|not|except|besides)(?:\s+the)?)\s*$", re.IGNORECASE)
_DAY_AFTER = re.compile(
    r"\s+(?:about|of|on|by|from|before|after|during|until|till|since|than|via|so|when|while|where|that|which|is|are|was|were|will"
    r"|would|should|can|could|did|do|does|have|has|had|i|i'm|i'll|we|you|it|my|the|not|no|too|also|only|again|worth|due|look|looks"
    r"|works?|plans?|planned|tasks?|to-?dos?|schedule|agenda|deadlines?|assignments?|instead|next|this|last|week)\b", re.IGNORECASE)
_PLAIN_DAY = re.compile(rf"(?:{_W}|{_TOMORROW}|today|tonight|yesterday)", re.IGNORECASE)
# "friday after christmas", "friday week" and "week of jan 5" are other days than the one named.
_OTHER_DAY_AFTER = re.compile(
    r"\s+(?:(?:after|before)\s+(?!(?:my\s+|the\s+)?(?:class|lunch|dinner|breakfast|school|work|practice|church|gym)\b)"
    r"|of\b|(?:week|fortnight)\b|in\s+(?:a|one|two)\s+fortnights?\b)", re.IGNORECASE)
_OTHER_DAY_BEFORE = re.compile(r"\b(?:weeks?|weekend|fortnight)\s+(?:(?:of|on|from)\s+)?(?:the\s+)?$", re.IGNORECASE)


def _in_title(match: re.Match[str], message: str) -> bool:
    """Whether a plain day word is part of a name or title, not a stated day."""
    core, before = match["core"], message[:match.start()]
    if not _PLAIN_DAY.fullmatch(core):
        return False
    if _NAME_BEFORE.search(message[:match.start("core")]) or _NAME_AFTER.match(message, match.end("core")):
        return True
    if re.search(_CLOCK, match[0], re.IGNORECASE) or _DAY_BEFORE.search(before):
        return False
    return not (message.startswith("'s", match.end()) or _PHRASE_END.match(message, match.end())
                or _DAY_AFTER.match(message, match.end()))


def _unquoted(message: str) -> str:
    """The same length with quoted titles blanked, so their words are never day words."""
    return re.sub(r"\"[^\"]*\"|“[^”]*”", lambda quoted: '"' + "_" * (len(quoted[0]) - 2) + '"',
                  message.replace("’", "'"))


def _is_weekday_word(match: re.Match[str], message: str) -> bool:
    """Whether "sat", "sun", "mon" or "wed" is a day here and not an ordinary word."""
    word = match["w"]
    cues = _SHORT_CUES.get(word.casefold())
    if cues is None:
        return True
    if word == "SAT" and message != message.upper():
        return False  # The exam.
    before = message[:match.start("w")]
    return bool(re.search(rf"\b(?:{cues}|{_QUALIFIER})\s+$", before, re.IGNORECASE))


def _day_phrases(message: str) -> list[tuple[int, int]]:
    """Spans of day phrases in the message; a phrase inside a longer one is dropped."""
    spans = [match.span() for pattern in _CLEAR_PHRASES for match in pattern.finditer(message)
             if not _ordinary_month(match, message) and not _in_title(match, message)]
    spans += [match.span() for match in _WEEKDAY_ALONE.finditer(message)
              if _is_weekday_word(match, message) and not _in_title(match, message)]
    spans += [match.span() for match in _NUMBER_ALONE.finditer(message)
              if _DAY_CUE.search(message[:match.start()]) and _PHRASE_END.match(message, match.end())]
    spans = sorted(set(spans))
    return [span for span in spans
            if not any(other != span and other[0] <= span[0] and span[1] <= other[1] for other in spans)]


def _ordinary_month(match: re.Match[str], message: str) -> bool:
    """"may 4 chapters" and "march 5 miles": a verb and a count, not a date."""
    before = message[:match.start()]
    return bool(re.match(r"(?:may|march|mar)\s+\d{1,2}\b", match["core"], re.IGNORECASE)
                and not (before.strip() and _DAY_CUE.search(before)) and not _PHRASE_END.match(message, match.end()))


def find_day(message: str, today: date, *, past: bool = False) -> tuple[str, date] | None:
    """The one day stated anywhere in a message, with the user's words for it.

    None when no day is stated, when two different days are, or when a day phrase
    is not a definite day ("next week", "every friday", "before friday", "the
    friday after christmas"). A day word inside a title is not a stated day.
    """
    text = _unquoted(message)
    found: list[tuple[str, date]] = []
    for start, end in _day_phrases(text):
        words = message[start:end].strip()
        day = parse_day(words, today, past=past)
        timed = re.match(rf"(?:{_CLOCK}|{_PART}|{_EOD})(?!\w)", words, re.IGNORECASE)
        if day is None or (not timed and _NOT_THAT_DAY.search(text[:start])):
            return None
        if _OTHER_DAY_BEFORE.search(text[:start]) or (
                re.search(rf"\b{_W}$", words, re.IGNORECASE) and _OTHER_DAY_AFTER.match(text, end)) or (
                re.match(r"(?:a|one)\s+week\b", words, re.IGNORECASE)
                and re.search(r"\b(?:\w+s|once|twice)\s+$", text[:start], re.IGNORECASE)):  # "5 hours a week"
            return None
        found.append((words, day))
    if len({day for _, day in found}) != 1:
        return None
    return max(found, key=lambda item: len(item[0]))


def _named(day: date, today: date) -> str:
    year = f", {day.year}" if day.year != today.year else ""
    return f"{_WEEKDAY_NAMES[day.weekday()]}, {day:%B} {day.day}{year}"


def _which_of(days: list[date], today: date) -> str:
    if len(days) == 1:
        return f"Do you mean {_named(days[0], today)}, or another day?"
    return f"Do you mean {_named(days[0], today)}, or {_named(days[1], today)}?"


def _day_choices(text: str, today: date) -> tuple[list[date], list[date]] | None:
    """The days an ambiguous phrase can mean, and those day_question offers by name (none for a whole week)."""
    if find_day(text, today, past=True) or parse_day(text, today, past=True):
        return None
    said = _unquoted(text).casefold()
    monday = today - timedelta(days=today.weekday())

    def span(first: int, last: int, *, past: bool = False) -> list[date]:
        days = [monday + timedelta(days=offset) for offset in range(first, last + 1)]
        return [day for day in days if past or day >= today]

    weekend = re.search(rf"\b({_WHICH}|the)\s+weekend\b", said)
    if weekend:
        offset = _WEEK_OFFSET.get(weekend[1], 0) if weekend[1] != "coming" else 0
        days = span(5 + offset, 6 + offset, past=offset < 0)
        return days, days
    ending = re.search(r"\bend\s+of\s+(?:(the|this|next)\s+)?week\b|\beow\b", said)
    if ending:
        offset = 7 if ending[1] == "next" else 0
        days = span(4 + offset, 6 + offset)
        return days, [day for day in days if day.weekday() != 5]
    week = re.search(r"\b(this|next)\s+week\b", said)
    if week:
        return (span(7, 13) if week[1] == "next" else span(0, 6)), []
    for match in re.finditer(r"(?<![\w/.-])\d{1,2}/\d{1,2}(?:/(?:\d{4}|\d{2}))?(?![\w/])", said):
        readings = _slash_dates(match[0], today)
        if len(readings) == 2 and _DAY_CUE.search(said[:match.start()]) and _PHRASE_END.match(said, match.end()):
            return readings, readings
    return None


def day_question(text: str, today: date) -> str | None:
    """A specific question when the day words are understood but name more than one day."""
    choices = _day_choices(text, today)
    if choices is None:
        return None
    days, offered = choices
    if offered or len(days) == 1:
        return _which_of(offered or days, today)
    which = "this" if days[0] == today else "next"
    return f"Which day {which} week, from {_named(days[0], today)} to {_named(days[-1], today)}?"


_REPLY_OPENING = re.compile(r"^(?:(?:yes|ok|okay|i\s+mean|i\s+meant|make\s+it|let\s+do|on|in|by|for)\s+)+")
_REPLY_TIME = rf"(?:\s+(?:(?:at|around|by|in\s+the)\s+)?(?:{_CLOCK}|{_PART}|{_EOD}))?"


def resolve_day_reply(reply: str, asked_phrase: str, today: date) -> date | None:
    """The day a reply picks inside the ambiguous phrase that day_question asked about.

    "saturday" after "next weekend" is that weekend's Saturday, not the next one.
    None when the reply does not pick exactly one of those days; the caller then
    reads it as an ordinary day.
    """
    choices = _day_choices(asked_phrase, today)
    if choices is None:
        return None
    days, offered = choices
    said = " ".join(re.sub(r"[()\"“”]|\bplease\b|\bthanks\b", " ", _spoken(reply)).replace("'", " ").split())
    said = _REPLY_OPENING.sub("", said)
    weekday = re.fullmatch(rf"(?:the\s+)?({_W})(?:\s+one)?{_REPLY_TIME}", said)
    month = re.fullmatch(rf"(?:the\s+)?(?:one\s+in\s+)?({_MONTH})(?:\s+one)?", said)
    number = re.fullmatch(r"(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?", said)
    if weekday:
        found = {day for day in days if day.weekday() == _WEEKDAYS[weekday[1]]}
    elif month:
        found = {day for day in days if day.month == _MONTHS[month[1].rstrip(".")]}
    else:
        found = {day for day in days if number and day.day == int(number[1])}
        # A bare "2" can be a date or the second choice; the two must agree.
        picked = None if number and not said.isdecimal() else ordinal_choice(said, len(offered))
        if picked is not None:
            found.add(offered[picked])
        if not found:
            found = {parse_day(said, today, past=True)} & set(days)
    return found.pop() if len(found) == 1 else None


_TIME = re.compile(rf"(?<![\w:./-])(?:{_CLOCK}|(?:1[0-2]|[1-9])\s+o'?clock)(?![\w:/])(?!-\w)", re.IGNORECASE)


def find_time(message: str) -> str | None:
    """The one clock time stated in the message, in the user's words.

    A bare "3:16" may be a verse or a ratio, so below 13:00 it needs at/by/from.
    """
    text = _unquoted(message)
    found: list[str] = []
    for match in _TIME.finditer(text):
        words = match[0]
        if re.fullmatch(r"[1-9]:\d\d|1[0-2]:\d\d", words) and not re.search(
                r"\b(?:at|by|from|until|till|around|before|after)\s+$|@\s*$|^$", text[:match.start()], re.IGNORECASE):
            continue
        if words not in found:
            found.append(words)
    # "2-4pm" and "2 to 4pm" are ranges, not one time.
    if len(found) != 1 or re.search(rf"\d\s*(?:-|–|to)\s*{re.escape(found[0])}", text, re.IGNORECASE):
        return None
    return found[0]


_AT_HOUR = re.compile(r"\bat\s+(1[0-2]|[1-9])(?=\s*(?:$|[.!?,;]|(?:on|please|today|tomorrow|for|and|then|instead)\b))", re.IGNORECASE)


def clock_time(words: str) -> tuple[str, bool] | None:
    """"3pm" as ("15:00", False). True when the half of the day was not said and the likelier one was taken."""
    said = words.strip().casefold().replace(".", "").replace("o'clock", "").strip()
    if said in ("noon", "midnight"):
        return ("12:00" if said == "noon" else "00:00"), False
    found = re.fullmatch(r"(\d{1,2})(?::(\d\d))?\s*(am|pm)?", said)
    if not found:
        return None
    hour, minute, half = int(found[1]), int(found[2] or 0), found[3]
    if hour > 23 or minute > 59 or half and not 1 <= hour <= 12:
        return None
    if half:
        return f"{hour % 12 + (12 if half == 'pm' else 0):02d}:{minute:02d}", False
    if found[1].startswith("0") or hour == 0 or hour > 12:
        return f"{hour:02d}:{minute:02d}", False
    # Study hours: 1 to 6 is the afternoon, 7 to 12 is as written.
    return f"{hour + 12 if hour <= 6 else hour:02d}:{minute:02d}", True


def clock_words(value: str) -> str:
    """"15:00" as "3:00 PM"."""
    hour = int(value[:2])
    return f"{hour % 12 or 12}:{value[3:]} {'PM' if hour >= 12 else 'AM'}"


def stated_time(message: str) -> str | None:
    """The one clock time in a message, also "at 5"."""
    found = find_time(message)
    if found:
        return found
    hours = [] if _TIME.search(_unquoted(message)) else _AT_HOUR.findall(_unquoted(message))
    return hours[0] if len(hours) == 1 else None


# --------------------------------------------------------------------------- durations

_UNITS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9}
_TEENS = {"ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
          "seventeen": 17, "eighteen": 18, "nineteen": 19}
_TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fourty": 40, "fifty": 50, "sixty": 60, "seventy": 70,
         "eighty": 80, "ninety": 90}
_NUMBER = rf"(?:\d+(?:\.\d+)?|{_any(_TENS)}(?:\s+{_any(_UNITS)})?|{_any(_TEENS)}|{_any(_UNITS)})"
_HOUR = r"(?:hours?|hrs?|h)"
_MINUTE = r"(?:(?:minutes?|mins?|m)(?!\w)|'(?!['\w]))"
_FRACTION = r"(?:a\s+)?(?P<{}>half|quarter)"
_DURATION = re.compile(
    rf"(?<![\w.:/#–-])(?<!\d,)(?:"
    rf"(?P<whole>{_NUMBER}|an?)\s+and\s+{_FRACTION.format('part')}\s+{_HOUR}(?!\w)"
    rf"|(?:(?:a\s+)?(?P<of>half|quarter)|(?P<quarters>three\s+quarters))\s+(?:of\s+)?(?:an?\s+)?hour(?!\w)"
    rf"|(?:(?P<h>{_NUMBER})\s*{_HOUR}|(?P<one>an?\s+hour|hour(?=\s+and\s+(?:a\s+)?(?:half|quarter)\b)))"
    rf"(?:(?!\w)\s+and\s+{_FRACTION.format('more')}(?!\w)"
    rf"|(?:\s*,)?(?:\s+and)?\s*(?P<hm>{_NUMBER})\s*{_MINUTE}"
    rf"|(?<=h)(?P<tight>\d{{1,2}})(?!\w)"
    rf"|(?!\w)(?:\s+and)?\s+(?P<loose>{_NUMBER})\s*[.!?]*$"
    rf"|(?!\w))"
    rf"|(?P<m>{_NUMBER})\s*{_MINUTE})")
_PARTS = {"half": Fraction(1, 2), "quarter": Fraction(1, 4)}


def _amount(words: str) -> Fraction:
    if words in ("a", "an"):
        return Fraction(1)
    if words[0].isdigit():
        return Fraction(words)
    values = {**_UNITS, **_TEENS, **_TENS}
    return Fraction(sum(values[word] for word in words.split()))


def parse_minutes(text: str) -> int | None:
    """Whole minutes from the one duration stated; None for none, a range or two durations."""
    said = " ".join(re.sub(r"(?<=[a-z])-(?=\w)|(?<=\d)-(?=[a-z])", " ", text.replace("’", "'").casefold()).split())
    if re.search(rf"{_NUMBER}\s*(?:seconds?|secs?)\b", said):
        return None  # Dropping the seconds would change the duration.
    found = list(_DURATION.finditer(said))
    if len(found) != 1:
        return None
    match = found[0]
    before = said[:match.start()]
    spread = re.search(rf"(?<!\w){_NUMBER}\s*{_HOUR}?{_MINUTE}?\s*(to|or|and|-|–)\s*$", before)
    if spread:
        joined = spread[1]
        # "set Test 2 to 45 minutes" changes a value; "1 to 2 hours" is a range.
        changes = re.search(r"\b(?:set|change|update|make|extend|adjust|increase|reduce|shorten|raise|lower)\b", before)
        values = re.search(rf"\b(?:to|for|from|about|around|is|takes?)\s+{_NUMBER}\s*\S*\s*\S+\s*$", before)
        if joined == "or" or (joined == "and" and "between" in before) or (joined not in ("or", "and") and (
                values or not changes)):
            return None
    if re.search(r"\b(?:hundred(?:\s+and)?|few|couple(?:\s+of)?)\s+$", before) or said[match.end():].startswith(" ago"):
        return None
    part = match.groupdict()
    if part["m"]:
        total = _amount(part["m"])
    elif part["whole"]:
        total = 60 * (_amount(part["whole"]) + _PARTS[part["part"]])
    elif part["of"] or part["quarters"]:
        total = 60 * _PARTS[part["of"]] if part["of"] else Fraction(45)
    else:
        extra = part["hm"] or part["tight"] or part["loose"]
        minutes = _amount(extra) if extra else 60 * _PARTS[part["more"]] if part["more"] else Fraction(0)
        if minutes >= 60:
            return None
        total = 60 * (_amount(part["h"]) if part["h"] else 1) + minutes
    return int(total) if total > 0 and total.denominator == 1 else None


# --------------------------------------------------------------------------- names and replies

_PRONOUN = re.compile(r"(?:it|that|this|them|those|these|(?:(?:the|that|this|those|these)\s+)?(?:same\s+)?"
                      r"(?:one|ones|task|tasks|thing|things|item|items)|(?:the\s+)?same)")


def is_pronoun(text: str) -> bool:
    """Words that point at something said earlier and are never a title."""
    return bool(_PRONOUN.fullmatch(_normal(text)))


def is_singular_reference(text: str) -> bool:
    """"it" or "that task": exactly one thing named earlier."""
    return is_pronoun(text) and not re.search(r"\b(?:them|those|these|tasks|things|items|ones)\b", _normal(text))


# Stands for a remembered task inside a message, so that code never reads the words of its
# title as commands or days. It holds the exact ID and is never shown or sent to a model.
STAND_IN = r"recalledtask[0-9a-z]+"


def stand_in(task_id: str) -> str:
    return "recalledtask" + re.sub(r"[^0-9a-z]", "", task_id.casefold())


def has_stand_in(text: str) -> bool:
    return bool(re.search(rf"\b{STAND_IN}\b", text))


def _name_words(text: str) -> list[str]:
    said = re.sub(r"'s\b", "", text.replace("’", "'").replace("‘", "'").casefold()).replace("'", "")
    words = re.sub(r"[^\w\s#.]|(?<!\d)\.|\.(?!\d)", " ", said).split()
    while len(words) > 1 and words[0] in ("the", "my", "a", "an"):
        words = words[1:]
    return words[:-1] if len(words) > 1 and words[-1] == "task" else words


def _contains(words: list[str], within: list[str], same: Callable[[str, str], bool]) -> bool:
    return any(all(same(word, within[start + index]) for index, word in enumerate(words))
               for start in range(len(within) - len(words) + 1))


def _word_or_prefix(word: str, whole: str) -> bool:
    return word == whole or (len(word) >= 4 and word.isalpha() and whole.startswith(word))


def _forms(word: str) -> set[str]:
    """A word with its simple singular: groceries/grocery, classes/class, essays/essay."""
    forms = {word}
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")) and word != "news":
        forms.add(word[:-1])
        if word.endswith("ies"):
            forms.add(word[:-3] + "y")
        if word.endswith(("ses", "xes", "zes", "ches", "shes")):
            forms.add(word[:-2])
    return forms


def _same_word(first: str, second: str) -> bool:
    return bool(_forms(first) & _forms(second))


def match_names(items: list[Any], text: str, name: Callable[[Any], str]) -> tuple[list[Any], bool]:
    """Items the user's words name, and whether the match is certain.

    Exact names win over contained words. A close spelling is never certain:
    callers may offer it as a choice but must not act on it.
    """
    wanted = _name_words(text)
    if not wanted or is_pronoun(text):
        return [], True
    names = [(item, _name_words(name(item))) for item in items]
    plain = text.strip().casefold()
    stages = (
        [item for item in items if name(item).strip().casefold() == plain],
        [item for item, words in names if words == wanted],
        [item for item, words in names if _contains(wanted, words, _word_or_prefix)],
        [item for item, words in names if len(words) == len(wanted) and _contains(wanted, words, _same_word)],
        [item for item, words in names if _contains(wanted, words, _same_word)],
    )
    for found in stages:
        if found:
            return found, True
    said = " ".join(wanted)
    digits = re.findall(r"\d+", said)
    close = []
    for item, words in names:
        if len(said) < 3 or re.findall(r"\d+", " ".join(words)) != digits:
            continue
        parts = [words, *(words[start:start + len(wanted)] for start in range(len(words) - len(wanted) + 1))]
        ratio = max(SequenceMatcher(None, said, " ".join(part)).ratio() for part in parts)
        if ratio >= 0.8:
            close.append((ratio, item))
    close.sort(key=lambda pair: -pair[0])
    return [item for _, item in close], not close


# Short forms students write for words in assignment titles.
_SHORT = {"hw": ("homework",), "pset": ("problem", "set"), "ps": ("problem", "set"), "ch": ("chapter",), "chap": ("chapter",),
          "prof": ("professor",), "calc": ("calculus",), "chem": ("chemistry",), "stats": ("statistics",),
          "assn": ("assignment",), "asgn": ("assignment",), "pt": ("part",), "wk": ("week",)}


@dataclass(frozen=True)
class NameFit:
    places: frozenset[int]  # Which of the user's words fit the title.
    joined: frozenset[int]  # Of those, words that fit only together, such as "thanks giving".
    loose: frozenset[int] = frozenset()  # Of those, words that may be a different word, such as "statistics" for "Statics".


# A slip in one of these never points at another subject.
_KIND_OF_WORK = frozenset("assignment homework project report chapter problem reading worksheet essay paper quiz exam presentation week".split())
_OPPOSED = tuple(frozenset(pair) for pair in (("micro", "macro"), ("inter", "intra"), ("hyper", "hypo"), ("pre", "pro"), ("under", "over"), ("ex", "in")))


def _edits(first: str, second: str) -> int:
    """Letters added, dropped, changed or swapped."""
    rows = [list(range(len(second) + 1))]
    for i, a in enumerate(first, 1):
        rows.append([i])
        for j, b in enumerate(second, 1):
            best = min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a != b))
            if i > 1 and j > 1 and a == second[j - 2] and first[i - 2] == b:
                best = min(best, rows[i - 2][j - 2] + 1)
            rows[i].append(best)
    return rows[-1][-1]


def _slip_of(said: str, word: str) -> bool:
    """Close enough to be the same word misspelled, and not the start of a longer one or another subject."""
    if said == word or _same_word(said, word) or word in _KIND_OF_WORK or said.startswith(word) and said[len(word):] in ("s", "es", "ed", "ing"):
        return True
    if any(said.startswith(a) and word.startswith(b) for pair in _OPPOSED for a in pair for b in pair - {a}):
        return False
    return said[0] == word[0] and _edits(said, word) <= (1 if len(word) < 8 else 2)


def _close_word(said: str, word: str) -> bool:
    """The same word, its beginning or a slip of spelling. Numbers must be exact."""
    if said == word or _same_word(said, word):
        return True
    if any(character.isdigit() for character in said + word):
        return False
    if len(said) >= 3 and word.startswith(said):
        return True
    if len(word) >= 4 and said.startswith(word) and len(said) - len(word) <= 3:
        return True  # "reading" for "read"
    return min(len(said), len(word)) >= 5 and SequenceMatcher(None, said, word).ratio() >= 0.8


def name_fit(words: list[str], title: str) -> NameFit:
    """Which words of a message fit words of a title, in any order. Each title word is used once."""
    free = _name_words(re.sub(r"[-/–—_]", " ", title))
    places: set[int] = set()
    joined: set[int] = set()
    loose: set[int] = set()
    for index in range(len(words) - 1):
        pair = words[index] + words[index + 1]
        match = next((word for word in free if len(pair) >= 6 and word.isalpha() and SequenceMatcher(None, pair, word).ratio() >= 0.9), None)
        # "part 2" is two words of its own; "thanks giving" is one.
        if match and not any(words[at] in free for at in (index, index + 1)):
            free.remove(match)
            places |= {index, index + 1}
            joined |= {index, index + 1}
    for exact in (True, False):
        for index, said in enumerate(words):
            if index in places:
                continue
            wanted = (said,) if said in free else _SHORT.get(said, (said,))
            matched = [next((word for word in free if (word == part if exact else _close_word(part, word))), None) for part in wanted]
            if all(matched):
                if not all(_slip_of(part, word) for part, word in zip(wanted, matched)):
                    loose.add(index)
                for word in matched:
                    if word in free:
                        free.remove(word)
                places.add(index)
    return NameFit(frozenset(places), frozenset(joined), frozenset(loose))


def loose_matches(items: list[Any], text: str, name: Callable[[Any], str]) -> list[Any]:
    """Items sharing at least half of the user's words, best first. Only ever offered as choices."""
    words = [word for word in re.findall(r"[^\W_]+", text.casefold()) if word not in ("the", "my", "a", "an", "of", "for", "and", "one", "task")]
    if not words or is_pronoun(text):
        return []
    fits = [(len(name_fit(words, name(item)).places) / len(words), item) for item in items]
    best = max((share for share, _ in fits), default=0)
    return [item for share, item in sorted(fits, key=lambda pair: -pair[0]) if share == best] if best >= 0.5 else []


_ORDINALS = {name: index for index, name in enumerate((
    "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"))}
_CHOICE = re.compile(rf"(?:the\s+)?(?:(?P<word>{_any(_ORDINALS)}|last)|(?:(?:number|option|choice|no)\s+|#\s*)?"
                     rf"(?P<digits>\d{{1,3}})(?:st|nd|rd|th)?|(?:number|option|choice)\s+(?P<count>{_any(_UNITS)}))"
                     r"(?:\s+(?:one|option|choice|task))?(?:\s+please)?")


def ordinal_choice(text: str, count: int) -> int | None:
    """0-based index for a reply such as "2", "#2", "the second one" or "last"."""
    found = _CHOICE.fullmatch(_normal(text))
    if not found:
        return None
    if found["word"]:
        index = count - 1 if found["word"] == "last" else _ORDINALS[found["word"]]
    else:
        index = (int(found["digits"]) if found["digits"] else _UNITS[found["count"]]) - 1
    return index if 0 <= index < count else None


_CANCEL = re.compile(r"(?:(?:no|ok|okay|actually|oh)\s+)?(?:never\s*mind|nvm|cancel(?:\s+(?:that|it|this))?"
                     r"|forget\s+(?:about\s+)?(?:it|that)|scratch\s+that|stop|no|nope|no\s+thanks|no\s+thank\s+you"
                     r"|don\s?t|do\s+not)(?:\s+(?:please|thanks))?")


_NEITHER = re.compile(r"(?:no\s+)?(?:neither|none)(?:\s+of\s+(?:them|these|those|the\s+above))?(?:\s+(?:please|thanks))?")


def is_neither(text: str) -> bool:
    """A whole message that turns down every offered choice."""
    return bool(_NEITHER.fullmatch(_normal(text)))


def is_cancel(text: str) -> bool:
    """A whole message that only withdraws; "cancel groceries" is a request."""
    return bool(_CANCEL.fullmatch(_normal(text)))
