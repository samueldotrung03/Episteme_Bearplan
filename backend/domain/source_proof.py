"""Offline Phase C proof contract. Not registered with the application.

Neither a matching quote nor a provider record authorizes an action.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import re
import unicodedata


MAX_BODY_BYTES = 32_768
MAX_VISIBLE_CHARS = 8_192
MAX_ITEMS = 5
MAX_TITLE = 120
MAX_QUOTE = 300
_HOST = "https://bcourses.berkeley.edu"
_ID = re.compile(r"[1-9][0-9]{0,18}")
_KEY = re.compile(r"[A-Za-z0-9_-]{1,96}")
_POSTED = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")
_SOURCE_FIELDS = {"provider", "account_key", "context_code", "message_id", "posted_at", "source_link", "body_html"}
_ITEM_FIELDS = {"kind", "title", "date_text", "course_hint", "evidence_quote"}
_MONTHS = ("January", "February", "March", "April", "May", "June", "July",
           "August", "September", "October", "November", "December")
_WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
_MONTH = "|".join(_MONTHS)
_WEEKDAY = "|".join(_WEEKDAYS)
_DAY = "[0-9]{1,2}"
_ISO = r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
_NAMED_DATE = rf"(?:(?P<weekday>{_WEEKDAY}),? )?(?P<month>{_MONTH}) (?P<day>{_DAY})(?:,? (?P<year>[0-9]{{4}}))?"
_UNCLEAR = rf"(?:(?:next|this) (?:{_WEEKDAY}|class)|week [0-9]{{1,2}}|(?:{_MONTH}) {_DAY}[–-]{_DAY})"
_NUMBER = r"[0-9]{1,3}"
_PATTERNS = {
    "exam_date": (rf"(?:Midterm|Final Exam|Quiz)(?: {_NUMBER})?", "is on"),
    "deadline": (rf"(?:Assignment|Problem Set) {_NUMBER}", "is due"),
    "reading": (rf"Read Chapter {_NUMBER}", "by"),
}
_FLAGS = re.ASCII | re.IGNORECASE
_LINES = {
    kind: re.compile(
        rf"(?P<title>{title}) {verb} (?P<date>{_ISO}|{_NAMED_DATE}|{_UNCLEAR})\.?",
        _FLAGS,
    )
    for kind, (title, verb) in _PATTERNS.items()
}
_NAMED = re.compile(_NAMED_DATE, _FLAGS)
_VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
_BLOCK = frozenset("address article aside blockquote br div h1 h2 h3 h4 h5 h6 hr li ol p pre section table td ul".split())
_DROP = frozenset("iframe noscript object script style svg template title".split())
_HIDDEN_STYLE = re.compile(
    r"(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0(?:\.0*)?)\s*(?:!important\s*)?(?:;|$)",
    re.IGNORECASE,
)


class SourceProofError(ValueError):
    """Fixed error codes; never include arbitrary source or candidate values."""


@dataclass(frozen=True, slots=True)
class SourceScope:
    account_key: str
    followed_course_ids: frozenset[str]
    term_start: date | None = None
    term_end: date | None = None


@dataclass(frozen=True, slots=True)
class _Suggestion:
    kind: str
    title: str
    due_date: str | None
    evidence_quote: str


@dataclass(frozen=True, slots=True)
class SourceProof:
    account_key: str
    course_id: str
    message_id: str
    posted_at: str
    source_link: str
    content_hash: str
    items: tuple[_Suggestion, ...]
    discarded: int

    def as_record(self) -> dict:
        """Explicitly allowlisted derived data; no source body or model response."""
        return {
            "provider": "bcourses",
            "account_key": self.account_key,
            "course_id": self.course_id,
            "message_id": self.message_id,
            "posted_at": self.posted_at,
            "source_link": self.source_link,
            "content_hash": self.content_hash,
            "extractor_version": "source-proof-v1",
            "items": [
                {"kind": item.kind, "title": item.title, "due_date": item.due_date,
                 "evidence_quote": item.evidence_quote, "untrusted": True}
                for item in self.items
            ],
            "discarded": self.discarded,
        }


class _VisibleText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._stack: list[tuple[str, bool]] = []
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        inherited = bool(self._stack and self._stack[-1][1])
        hidden = inherited or tag in _DROP or any(
            name == "hidden"
            or (name == "aria-hidden" and (value or "").strip().lower() == "true")
            or (name == "style" and _HIDDEN_STYLE.search(value or "") is not None)
            for name, value in attrs
        )
        if tag in _BLOCK and not hidden:
            self.parts.append("\n")
        if tag not in _VOID:
            if len(self._stack) >= 64:
                raise SourceProofError("html_nesting")
            self._stack.append((tag, hidden))

    def handle_endtag(self, tag: str) -> None:
        for index in range(len(self._stack) - 1, -1, -1):
            opened, hidden = self._stack[index]
            if opened == tag:
                del self._stack[index:]
                if tag in _BLOCK and not hidden:
                    self.parts.append("\n")
                break

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in _VOID:
            self.handle_endtag(tag)

    def handle_data(self, data: str) -> None:
        if not self._stack or not self._stack[-1][1]:
            self.parts.append(re.sub(r"\s+", " ", data))


def _plain_lines(raw: str) -> tuple[str, ...]:
    parser = _VisibleText()
    parser.feed(raw)
    parser.close()
    plain = "".join(parser.parts)
    plain = "".join(
        c if c in "\n\r\t" or not unicodedata.category(c).startswith("C") else " "
        for c in plain
    )
    if len(plain) > MAX_VISIBLE_CHARS:
        raise SourceProofError("visible_size")
    return tuple(line for row in plain.splitlines() if (line := " ".join(row.split())))


def _due(value: str, scope: SourceScope) -> str | None:
    if re.fullmatch(_ISO, value):
        try:
            return date.fromisoformat(value).isoformat()
        except ValueError:
            return None
    match = _NAMED.fullmatch(value)
    if match is None:
        return None
    names = match.groupdict()
    start, end = scope.term_start, scope.term_end
    if names["year"]:
        years = [int(names["year"])]
    elif start is not None and end is not None:
        years = range(start.year, end.year + 1)
    else:
        return None
    month = _MONTHS.index(names["month"].capitalize()) + 1
    possible = []
    for year in years:
        try:
            day = date(year, month, int(names["day"]))
        except ValueError:
            continue
        if not names["year"] and (start is None or end is None or not start <= day <= end):
            continue
        if names["weekday"] and names["weekday"].capitalize() != _WEEKDAYS[day.weekday()]:
            continue
        possible.append(day)
    return possible[0].isoformat() if len(possible) == 1 else None


def _envelope(source: object, scope: SourceScope) -> tuple[str, str, str, str, bytes, tuple[str, ...]]:
    if type(source) is not dict or source.keys() != _SOURCE_FIELDS:
        raise SourceProofError("source_shape")
    if not isinstance(scope, SourceScope) or type(scope.account_key) is not str or not _KEY.fullmatch(scope.account_key):
        raise SourceProofError("scope")
    if type(scope.followed_course_ids) is not frozenset or any(
        type(value) is not str or not _ID.fullmatch(value) for value in scope.followed_course_ids
    ):
        raise SourceProofError("scope")
    start, end = scope.term_start, scope.term_end
    if (start is not None or end is not None) and (
        type(start) is not date or type(end) is not date or not 0 <= (end - start).days <= 366
    ):
        raise SourceProofError("scope_term")
    if source["provider"] != "bcourses" or source["account_key"] != scope.account_key:
        raise SourceProofError("source_scope")
    context, message = source["context_code"], source["message_id"]
    if (type(context) is not str or len(context) > 26
            or not context.startswith("course_") or type(message) is not str):
        raise SourceProofError("source_identity")
    course = context[7:]
    if not _ID.fullmatch(course) or not _ID.fullmatch(message) or course not in scope.followed_course_ids:
        raise SourceProofError("source_identity")
    link = f"{_HOST}/courses/{course}/discussion_topics/{message}"
    if source["source_link"] != link:
        raise SourceProofError("source_link")
    raw, posted = source["body_html"], source["posted_at"]
    if type(raw) is not str or len(raw) > MAX_BODY_BYTES:
        raise SourceProofError("body_size")
    if type(posted) is not str or not _POSTED.fullmatch(posted) or posted.endswith("-00:00"):
        raise SourceProofError("posted_at")
    try:
        body = raw.encode("utf-8")
    except UnicodeError:
        raise SourceProofError("body_encoding") from None
    if len(body) > MAX_BODY_BYTES:
        raise SourceProofError("body_size")
    try:
        stamp = datetime.fromisoformat(posted).astimezone(timezone.utc).isoformat()
    except (ValueError, OverflowError):
        raise SourceProofError("posted_at") from None
    return course, message, stamp, link, body, _plain_lines(raw)


def prove_suggestions(source: object, extraction: object, scope: SourceScope) -> SourceProof:
    """Validate untrusted candidates against an independently scoped source.

    V1 proves only three narrow standalone sentence forms. Unknowns do not
    resolve from a model guess. Nothing here loads an account or applies data.
    """
    if type(extraction) is not dict or extraction.keys() != {"items"}:
        raise SourceProofError("candidate_shape")
    candidates = extraction["items"]
    if type(candidates) is not list or len(candidates) > MAX_ITEMS:
        raise SourceProofError("candidate_count")
    course, message, stamp, link, body, lines = _envelope(source, scope)
    # Index every supported line, including conflicting evidence the model omits.
    matches: dict[str, tuple[str, str, str]] = {}
    dates: dict[tuple[str, str], set[str | None]] = {}
    for line in set(lines):
        if len(line) > MAX_QUOTE:
            continue
        for kind, pattern in _LINES.items():
            match = pattern.fullmatch(line)
            if match:
                title, when = match["title"], match["date"]
                matches[line] = (kind, title, when)
                dates.setdefault((kind, title.casefold()), set()).add(_due(when, scope))
                break
    items: dict[tuple[str, str], _Suggestion] = {}
    for candidate in candidates:
        if type(candidate) is not dict or candidate.keys() != _ITEM_FIELDS:
            continue
        if any(type(value) is not str for value in candidate.values()):
            continue
        limits = {"kind": 20, "title": MAX_TITLE, "date_text": 80, "course_hint": 19,
                  "evidence_quote": MAX_QUOTE}
        if any(not 0 < len(value) <= limits[key] for key, value in candidate.items()):
            continue
        quote = " ".join(candidate["evidence_quote"].split())
        claim = matches.get(quote)
        if claim is None:
            continue
        kind, title, when = claim
        if (candidate["kind"], candidate["title"], candidate["date_text"],
                candidate["course_hint"]) != (kind, title, when, course):
            continue
        key = (kind, title.casefold())
        if key in items:
            continue
        due = _due(when, scope) if len(dates[key]) == 1 else None
        # Retain only the date phrase if otherwise saving all visible content.
        excerpt = when if quote == " ".join(lines) else quote
        items[key] = _Suggestion(kind, title, due, excerpt)
    return SourceProof(scope.account_key, course, message, stamp, link,
                       sha256(body).hexdigest(), tuple(items.values()), len(candidates) - len(items))
