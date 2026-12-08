"""The single applicant profile used by the job-application helper.

One row, revision-checked. Routes and the extension call these functions;
neither writes profile SQL itself. A PUT replaces the whole profile.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import date
import re

from pydantic import BaseModel, ConfigDict, StrictBool, StrictInt

from backend.domain.errors import InvalidInput, PayloadTooLarge, RevisionConflict
from backend.domain.text import trim_invisible
from backend.storage.db import Database, StorageError, utc_now

RESUME_MAX = 50_000
OTHER_URLS_MAX = 20
EDUCATION_MAX = 20
EXPERIENCE_MAX = 30
SKILLS_MAX = 80
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}$")

# User-entered text limits. Resume size is the contract's 413 limit; the rest are 422.
_LIMITS = {
    "full_name": 200,
    "preferred_name": 200,
    "first_name": 200,
    "last_name": 200,
    "pronouns": 80,
    "email": 320,
    "phone": 40,
    "address_line": 300,
    "city": 120,
    "region": 120,
    "postal_code": 32,
    "country": 120,
    "linkedin_url": 2000,
    "github_url": 2000,
    "portfolio_url": 2000,
    "work_authorization": 500,
}
_ENTRY_LIMITS = {
    "school": 200, "degree": 200, "major": 200, "gpa": 32,
    "company": 200, "title": 200, "location": 200, "summary": 4000,
}
_URL_LIMIT = 2000
_SKILL_LIMIT = 80

_COLUMNS = (
    "id", "revision",
    "full_name", "preferred_name", "first_name", "last_name", "pronouns",
    "email", "phone", "address_line", "city", "region", "postal_code", "country",
    "linkedin_url", "github_url", "portfolio_url", "other_urls", "work_authorization",
    "requires_sponsorship", "willing_to_relocate", "earliest_start_date",
    "education", "experience", "skills", "resume_text", "updated_at",
)


class EducationEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    school: str = ""
    degree: str = ""
    major: str = ""
    gpa: str = ""
    start_date: str = ""
    end_date: str = ""


class ExperienceEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    company: str = ""
    title: str = ""
    location: str = ""
    start_date: str = ""
    end_date: str = ""
    summary: str = ""


class Profile(BaseModel):
    """Every user field is present. Empty string means not set. PUT must send them all."""

    model_config = ConfigDict(extra="forbid")

    revision: StrictInt
    full_name: str
    preferred_name: str
    first_name: str
    last_name: str
    pronouns: str
    email: str
    phone: str
    address_line: str
    city: str
    region: str
    postal_code: str
    country: str
    linkedin_url: str
    github_url: str
    portfolio_url: str
    other_urls: list[str]
    work_authorization: str
    requires_sponsorship: StrictBool | None
    willing_to_relocate: StrictBool | None
    earliest_start_date: str
    education: list[EducationEntry]
    experience: list[ExperienceEntry]
    skills: list[str]
    resume_text: str
    updated_at: str | None = None


def empty_profile() -> Profile:
    """The profile before the first save. Revision 0 is not stored."""
    return Profile(
        revision=0,
        full_name="", preferred_name="", first_name="", last_name="", pronouns="",
        email="", phone="", address_line="", city="", region="", postal_code="", country="",
        linkedin_url="", github_url="", portfolio_url="", other_urls=[],
        work_authorization="", requires_sponsorship=None, willing_to_relocate=None,
        earliest_start_date="", education=[], experience=[], skills=[], resume_text="",
        updated_at=None,
    )


def profile_filled(profile: Profile) -> bool:
    """True when any fact a form could use has been saved."""
    data = profile.model_dump()
    for key, value in data.items():
        if key in {"revision", "updated_at"}:
            continue
        if isinstance(value, bool):
            return True
        if isinstance(value, str) and value.strip():
            return True
        if isinstance(value, list) and value:
            return True
    return False


def get_profile(db: Database) -> Profile:
    with db.read() as conn:
        row = conn.execute("SELECT * FROM applicant_profile WHERE id = 1").fetchone()
    if row is None:
        return empty_profile()
    return _row_to_profile(row)


def save_profile(db: Database, incoming: Profile) -> Profile:
    """Replace the profile when revision matches. Stale edits leave the row unchanged."""
    if incoming.revision < 0:
        raise InvalidInput("revision", "Reload the profile and try again.")
    cleaned = _validate(incoming)
    with db.write() as conn:
        row = conn.execute("SELECT * FROM applicant_profile WHERE id = 1").fetchone()
        current_profile = empty_profile() if row is None else _row_to_profile(row)
        if incoming.revision != current_profile.revision:
            raise RevisionConflict(
                "This profile changed after you opened it. Reload the profile and save again.",
                current_profile,
            )
        updated_at = utc_now()
        _upsert(conn, cleaned, current_profile.revision + 1, updated_at)
        stored = conn.execute("SELECT * FROM applicant_profile WHERE id = 1").fetchone()
    return _row_to_profile(stored)


def _validate(incoming: Profile) -> dict:
    cleaned = {name: _text(getattr(incoming, name), name, _LIMITS[name]) for name in _LIMITS}
    cleaned["earliest_start_date"] = _date(incoming.earliest_start_date, "earliest_start_date")
    cleaned["resume_text"] = _resume(incoming.resume_text)
    cleaned["other_urls"] = _urls(incoming.other_urls)
    cleaned["requires_sponsorship"] = incoming.requires_sponsorship
    cleaned["willing_to_relocate"] = incoming.willing_to_relocate
    if len(incoming.education) > EDUCATION_MAX:
        raise InvalidInput("education", f"Save at most {EDUCATION_MAX} education entries.")
    if len(incoming.experience) > EXPERIENCE_MAX:
        raise InvalidInput("experience", f"Save at most {EXPERIENCE_MAX} experience entries.")
    cleaned["education"] = [_education(item) for item in incoming.education]
    cleaned["experience"] = [_experience(item) for item in incoming.experience]
    cleaned["skills"] = _skills(incoming.skills)
    return cleaned


def _text(value: str, field: str, limit: int) -> str:
    if not isinstance(value, str):
        raise InvalidInput(field, f"{_label(field)} must be text.")
    cleaned = trim_invisible(value)
    _encodable(cleaned, field)
    if len(cleaned) > limit:
        raise InvalidInput(field, f"Keep {_label(field).lower()} to {limit} characters or fewer.")
    return cleaned


def _resume(value: str) -> str:
    if not isinstance(value, str):
        raise InvalidInput("resume_text", "Resume text must be text.")
    cleaned = trim_invisible(value)
    _encodable(cleaned, "resume_text")
    if len(cleaned) > RESUME_MAX:
        raise PayloadTooLarge("resume_text", f"Keep resume text to {RESUME_MAX} characters or fewer.")
    return cleaned


def _urls(values: list[str]) -> list[str]:
    if len(values) > OTHER_URLS_MAX:
        raise InvalidInput("other_urls", f"Save at most {OTHER_URLS_MAX} other links.")
    cleaned = []
    for value in values:
        item = _text(value, "other_urls", _URL_LIMIT)
        if item:
            cleaned.append(item)
    return cleaned


def _skills(values: list[str]) -> list[str]:
    if len(values) > SKILLS_MAX:
        raise InvalidInput("skills", f"Save at most {SKILLS_MAX} skills.")
    cleaned = []
    for value in values:
        item = _text(value, "skills", _SKILL_LIMIT)
        if item:
            cleaned.append(item)
    return cleaned


def _education(item: EducationEntry) -> dict:
    return {
        "school": _text(item.school, "school", _ENTRY_LIMITS["school"]),
        "degree": _text(item.degree, "degree", _ENTRY_LIMITS["degree"]),
        "major": _text(item.major, "major", _ENTRY_LIMITS["major"]),
        "gpa": _text(item.gpa, "gpa", _ENTRY_LIMITS["gpa"]),
        "start_date": _date(item.start_date, "start_date"),
        "end_date": _date(item.end_date, "end_date"),
    }


def _experience(item: ExperienceEntry) -> dict:
    return {
        "company": _text(item.company, "company", _ENTRY_LIMITS["company"]),
        "title": _text(item.title, "title", _ENTRY_LIMITS["title"]),
        "location": _text(item.location, "location", _ENTRY_LIMITS["location"]),
        "start_date": _date(item.start_date, "start_date"),
        "end_date": _date(item.end_date, "end_date"),
        "summary": _text(item.summary, "summary", _ENTRY_LIMITS["summary"]),
    }


def _date(value: str, field: str) -> str:
    if not isinstance(value, str):
        raise InvalidInput(field, "Use a date in YYYY-MM-DD form.")
    text = value.strip()
    if not text:
        return ""
    if not _DATE.fullmatch(text):
        raise InvalidInput(field, "Use a date in YYYY-MM-DD form.")
    try:
        date.fromisoformat(text)
    except ValueError:
        raise InvalidInput(field, f"{text} is not a real date.") from None
    return text


def _encodable(value: str, field: str) -> None:
    try:
        value.encode("utf-8")
    except UnicodeEncodeError:
        raise InvalidInput(field, "That text contains characters that cannot be saved.") from None


def _label(field: str) -> str:
    return field.replace("_", " ").capitalize()


def _bit(value: bool | None) -> int | None:
    if value is None:
        return None
    return 1 if value else 0


def _json(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def _upsert(conn: sqlite3.Connection, cleaned: dict, revision: int, updated_at: str) -> None:
    payload = (
        1, revision,
        cleaned["full_name"], cleaned["preferred_name"], cleaned["first_name"], cleaned["last_name"],
        cleaned["pronouns"], cleaned["email"], cleaned["phone"], cleaned["address_line"],
        cleaned["city"], cleaned["region"], cleaned["postal_code"], cleaned["country"],
        cleaned["linkedin_url"], cleaned["github_url"], cleaned["portfolio_url"],
        _json(cleaned["other_urls"]), cleaned["work_authorization"],
        _bit(cleaned["requires_sponsorship"]), _bit(cleaned["willing_to_relocate"]),
        cleaned["earliest_start_date"], _json(cleaned["education"]), _json(cleaned["experience"]),
        _json(cleaned["skills"]), cleaned["resume_text"], updated_at,
    )
    assignments = ", ".join(f"{column} = excluded.{column}" for column in _COLUMNS if column != "id")
    placeholders = ", ".join("?" for _ in _COLUMNS)
    conn.execute(
        f"INSERT INTO applicant_profile ({', '.join(_COLUMNS)}) VALUES ({placeholders}) "
        f"ON CONFLICT(id) DO UPDATE SET {assignments}",
        payload,
    )


def _row_to_profile(row: sqlite3.Row) -> Profile:
    try:
        other_urls = _load_strings(row["other_urls"], "other_urls")
        skills = _load_strings(row["skills"], "skills")
        education = [EducationEntry(**item) for item in _load_objects(row["education"], "education")]
        experience = [ExperienceEntry(**item) for item in _load_objects(row["experience"], "experience")]
    except (TypeError, ValueError) as exc:
        raise StorageError("Saved profile data is unreadable. Your other records were not changed.") from exc
    return Profile(
        revision=int(row["revision"]),
        full_name=row["full_name"], preferred_name=row["preferred_name"],
        first_name=row["first_name"], last_name=row["last_name"], pronouns=row["pronouns"],
        email=row["email"], phone=row["phone"], address_line=row["address_line"],
        city=row["city"], region=row["region"], postal_code=row["postal_code"], country=row["country"],
        linkedin_url=row["linkedin_url"], github_url=row["github_url"], portfolio_url=row["portfolio_url"],
        other_urls=other_urls, work_authorization=row["work_authorization"],
        requires_sponsorship=_bool(row["requires_sponsorship"]),
        willing_to_relocate=_bool(row["willing_to_relocate"]),
        earliest_start_date=row["earliest_start_date"],
        education=education, experience=experience, skills=skills,
        resume_text=row["resume_text"], updated_at=row["updated_at"],
    )


def _load_strings(raw: str, field: str) -> list[str]:
    parsed = json.loads(raw)
    if not isinstance(parsed, list) or not all(isinstance(item, str) for item in parsed):
        raise StorageError(f"Saved {field} data is unreadable. Your other records were not changed.")
    return parsed


def _load_objects(raw: str, field: str) -> list[dict]:
    parsed = json.loads(raw)
    if not isinstance(parsed, list) or not all(isinstance(item, dict) for item in parsed):
        raise StorageError(f"Saved {field} data is unreadable. Your other records were not changed.")
    return parsed


def _bool(value: object) -> bool | None:
    if value is None:
        return None
    return bool(value)
