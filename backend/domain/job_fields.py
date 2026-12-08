"""Deterministic mapping from an application form to the saved profile.

No model call. Labels, the control name, autocomplete and the input type pick a
profile fact. Select and radio controls receive one of the page's own options.
Demographic questions and file inputs are never filled.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from difflib import SequenceMatcher
import re
from typing import Any

_WORDS = re.compile(r"[a-z0-9]+")
_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
_NUMBER = re.compile(r"(\d+(?:\.\d+)?)(?:\s*/\s*\d+(?:\.\d+)?)?")

_SAVED_THRESHOLD = 0.9


def norm(value: object) -> str:
    """Lowercase words only, so punctuation and extra spaces do not change a match."""
    if not isinstance(value, str):
        return ""
    return " ".join(_WORDS.findall(value.casefold()))


def _compile(*patterns: str) -> tuple[re.Pattern[str], ...]:
    return tuple(re.compile(pattern) for pattern in patterns)


# More specific labels come first. Patterns run against normalized text.
_RULES: tuple[tuple[str, tuple[re.Pattern[str], ...]], ...] = (
    ("first_name", _compile(r"\bfirst name\b", r"\bgiven name\b", r"\blegal first\b", r"\bforename\b")),
    ("last_name", _compile(r"\blast name\b", r"\bfamily name\b", r"\bsurname\b", r"\blegal last\b")),
    ("preferred_name", _compile(r"\bpreferred name\b", r"\bnickname\b", r"\bchosen name\b")),
    ("full_name", _compile(r"\bfull name\b", r"\blegal name\b", r"^name$")),
    ("pronouns", _compile(r"\bpronouns\b")),
    ("email", _compile(r"\bemail\b", r"\be mail\b")),
    ("phone", _compile(r"\bphone\b", r"\bmobile\b", r"\btelephone\b", r"\bcell\b", r"\btel\b")),
    ("linkedin_url", _compile(r"\blinkedin\b", r"\blinked in\b")),
    ("github_url", _compile(r"\bgithub\b", r"\bgit hub\b")),
    ("portfolio_url", _compile(
        r"\bportfolio\b", r"\bpersonal site\b", r"\bpersonal web site\b", r"\bwebsite\b", r"\bweb site\b", r"\burl\b",
    )),
    ("requires_sponsorship", _compile(r"\bsponsorship\b", r"\bsponsor\b", r"\bsponsored\b")),
    ("work_authorization", _compile(
        r"\blegally authori[sz]ed\b", r"\bauthori[sz]ed to work\b", r"\bwork authori[sz]ation\b",
        r"\beligible to work\b", r"\bright to work\b",
    )),
    ("willing_to_relocate", _compile(r"\brelocat", r"\bwilling to move\b")),
    ("earliest_start_date", _compile(
        r"\bearliest start\b", r"\bstart date\b", r"\bwhen can you start\b",
        r"\bavailable to start\b", r"\bdate available\b",
    )),
    ("graduation_date", _compile(r"\bgraduation\b", r"\bgrad date\b")),
    ("gpa", _compile(r"\bgpa\b", r"\bgrade point\b")),
    ("degree", _compile(r"\bdegree\b")),
    ("major", _compile(r"\bdiscipline\b", r"\bmajor\b", r"\bfield of study\b", r"\barea of study\b", r"\bconcentration\b")),
    ("school", _compile(r"\bschool\b", r"\buniversity\b", r"\bcollege\b", r"\binstitution\b")),
    ("company", _compile(
        r"\bcurrent company\b", r"\bcurrent employer\b", r"\bemployer\b", r"\bcompany\b", r"\borganization\b", r"\borg\b",
    )),
    ("title", _compile(r"\bcurrent title\b", r"\bjob title\b", r"\bposition title\b", r"\byour title\b", r"^title$")),
    ("address_line", _compile(r"\bstreet\b", r"\baddress line\b", r"\baddress\b")),
    ("city", _compile(r"\bcity\b", r"\btown\b")),
    ("region", _compile(r"\bstate\b", r"\bprovince\b", r"\bregion\b")),
    ("postal_code", _compile(r"\bpostal\b", r"\bzip\b", r"\bpost code\b", r"\bpostcode\b")),
    ("country", _compile(r"\bcountry\b")),
    ("location", _compile(r"\blocation\b")),
    ("skills", _compile(r"\bskills\b")),
    ("resume_text", _compile(r"\bresume\b", r"\bcv\b")),
)

_EEO = _compile(
    r"\beeo\b", r"\bequal employment\b", r"\bself identification\b", r"\bself identify\b",
    r"\bgender\b", r"\bsexual\b", r"\brace\b", r"\bethnicity\b", r"\bhispani", r"\blatino\b", r"\blatina\b",
    r"\bveteran\b", r"\bdisability\b", r"\bdisabled\b", r"\bnational origin\b", r"\bdemographic\b",
)
_CONSENT = re.compile(r"\b(i agree|i certify|i acknowledge|i consent|terms of|privacy policy)\b")
_EDUCATION_CONTEXT = re.compile(r"\b(school|education|degree|college|university)\b")
# Essay prompts mention a fact ("why this company") without asking for the fact itself.
_OPEN_QUESTION = re.compile(r"\b(why|how|describe|explain|tell|interest|interested|motivation|cover letter)\b")
_OPEN_KEYS = frozenset({"company", "school", "title", "degree", "major", "skills", "location"})
_DECLINE = re.compile(r"\b(decline|prefer not|do not wish|don t wish|choose not|self identify|self identification)\b")
_NO = re.compile(r"\b(no|not|never|without)\b|\bdo not\b|\bdon t\b|\bwill not\b")
_YES = re.compile(r"\b(yes|true)\b")
_NEGATIVE_AUTH = re.compile(
    r"\b(not authorized|not authorised|unauthorized|unauthorised|not eligible|ineligible)\b"
)
_POSITIVE_AUTH = re.compile(
    r"\b(citizen|permanent resident|green card|authorized|authorised|eligible)\b"
)

_AUTO = {
    "given-name": "first_name",
    "family-name": "last_name",
    "additional-name": "preferred_name",
    "nickname": "preferred_name",
    "email": "email",
    "tel": "phone",
    "tel-national": "phone",
    "tel-local": "phone",
    "street-address": "address_line",
    "address-line1": "address_line",
    "address-level2": "city",
    "address-level1": "region",
    "postal-code": "postal_code",
    "country": "country",
    "country-name": "country",
    "organization": "company",
    "organization-title": "title",
    "url": "portfolio_url",
}

_DEGREE_FAMILIES = (
    ("doctor", re.compile(r"\b(doctorate|doctoral|phd|ph d|d phil|doctor)\b")),
    ("master", re.compile(r"\b(masters|master|msc|m sc|ms|m s|ma|m a|mba|meng)\b")),
    ("bachelor", re.compile(r"\b(bachelors|bachelor|b sc|bs|b s|ba|b a|beng|undergraduate)\b")),
    ("associate", re.compile(r"\b(associates|associate)\b")),
    ("high", re.compile(r"\b(high school|secondary school|ged)\b")),
)
_STOP = {
    "university", "college", "school", "institute", "institution", "technology", "science",
    "state", "national", "campus", "company", "incorporated",
}


def plan_fill(
    profile: Mapping[str, Any], answers: Sequence[Mapping[str, Any]], fields: Sequence[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    """One result per field, in the order received."""
    return [_plan_field(profile, answers, field) for field in fields]


def question_score(label: str, question: str) -> float:
    """1.0 when the normalized texts are the same. Short labels do not match long questions."""
    left, right = norm(label), norm(question)
    if not left or not right:
        return 0.0
    if left == right:
        return 1.0
    length_ratio = min(len(left), len(right)) / max(len(left), len(right))
    if length_ratio < 0.72:
        return 0.0
    left_words, right_words = set(left.split()), set(right.split())
    overlap = len(left_words & right_words) / len(left_words | right_words)
    sequence = SequenceMatcher(None, left, right).ratio()
    shorter, longer = (left, right) if len(left) <= len(right) else (right, left)
    if len(shorter) >= 32 and shorter in longer:
        return 0.95
    return max(overlap, sequence) if length_ratio >= 0.72 else 0.0


def _plan_field(
    profile: Mapping[str, Any], answers: Sequence[Mapping[str, Any]], field: Mapping[str, Any],
) -> dict[str, Any]:
    field_id = str(field.get("field_id") or "")
    field_type = str(field.get("type") or "")
    label = field.get("label") if isinstance(field.get("label"), str) else ""
    if field_type == "file":
        return _result(field_id, None, "none", None, False, "Attach manually")
    if _is_eeo(field):
        return _result(field_id, None, "none", None, False, "Answer yourself")
    if field_type == "checkbox" and _CONSENT.search(norm(label)):
        return _result(field_id, None, "none", None, False, None)

    key = _identify(field)
    fact: Any = None
    matched: str | None = None
    value: Any = None
    if key is not None:
        fact, matched = _lookup(key, profile, field)
        if fact is not None:
            value = _shape(key, fact, field)
    if value is not None:
        return _result(field_id, value, "profile", matched, False, None)

    saved = _best_answer(_question_text(field), answers)
    if saved is not None:
        shaped = _shape(key or "saved", saved.get("answer") or "", field)
        if shaped is not None:
            return _result(field_id, shaped, "saved_answer", str(saved.get("id") or ""), False, None)

    needs_ai = key is None and field_type in {"text", "textarea"}
    note = None
    if not needs_ai and key is not None:
        note = "Not in your profile" if fact is None else "No matching choice"
    return _result(field_id, None, "none", matched, needs_ai, note)


def _result(field_id: str, value: Any, source: str, matched_key: str | None, needs_ai: bool, note: str | None) -> dict:
    return {
        "field_id": field_id, "value": value, "source": source,
        "matched_key": matched_key, "needs_ai": needs_ai, "note": note,
    }


def _question_text(field: Mapping[str, Any]) -> str:
    for key in ("label", "placeholder", "name"):
        value = field.get(key)
        if isinstance(value, str) and value.strip():
            return value
    return ""


def _is_eeo(field: Mapping[str, Any]) -> bool:
    text = norm(" ".join(str(field.get(part) or "") for part in ("label", "name", "placeholder")))
    return any(pattern.search(text) for pattern in _EEO)


def _identify(field: Mapping[str, Any]) -> str | None:
    label = norm(field.get("label") or "")
    for part in ("label", "name", "placeholder"):
        found = _match_rules(norm(field.get(part) or ""))
        if not found:
            continue
        found = _without_education_start(found, label)
        # A school form's own start date, or an essay that merely mentions a fact, is not that fact.
        if found is None or (found in _OPEN_KEYS and _OPEN_QUESTION.search(label)):
            return None
        return found
    tokens = _auto_tokens(field.get("autocomplete"))
    for token in tokens:
        if token in _AUTO:
            return _AUTO[token]
    if "name" in tokens:
        return "full_name"
    field_type = field.get("type")
    if field_type == "email":
        return "email"
    if field_type == "tel":
        return "phone"
    if field_type == "url":
        return "portfolio_url"
    return None


def _match_rules(text: str) -> str | None:
    if not text:
        return None
    for key, patterns in _RULES:
        if any(pattern.search(text) for pattern in patterns):
            return key
    return None


def _without_education_start(key: str, label: str) -> str | None:
    """A school form's start date is not the applicant's availability date."""
    if key == "earliest_start_date" and _EDUCATION_CONTEXT.search(label):
        return None
    return key


def _auto_tokens(value: object) -> list[str]:
    if not isinstance(value, str) or not value.strip():
        return []
    parts = [part for part in re.split(r"[\s/]+", value.casefold().strip()) if part]
    return list(reversed(parts))


def _lookup(key: str, profile: Mapping[str, Any], field: Mapping[str, Any]) -> tuple[Any, str]:
    first, last = _split_name(_text(profile, "full_name"))
    if key == "first_name":
        return _or_none(_text(profile, "first_name") or first), "first_name"
    if key == "last_name":
        return _or_none(_text(profile, "last_name") or last), "last_name"
    if key == "full_name":
        joined = " ".join(part for part in (_text(profile, "first_name"), _text(profile, "last_name")) if part)
        return _or_none(_text(profile, "full_name") or joined), "full_name"
    if key == "preferred_name":
        return _or_none(_text(profile, "preferred_name")), "preferred_name"
    if key in {"pronouns", "email", "phone", "address_line", "city", "region", "postal_code", "country"}:
        return _or_none(_text(profile, key)), key
    if key == "linkedin_url":
        return _or_none(_text(profile, "linkedin_url")), "linkedin_url"
    if key == "github_url":
        return _or_none(_text(profile, "github_url")), "github_url"
    if key == "portfolio_url":
        if _text(profile, "portfolio_url"):
            return _text(profile, "portfolio_url"), "portfolio_url"
        others = _strings(profile.get("other_urls"))
        return (others[0], "other_urls") if others else (None, "portfolio_url")
    if key == "work_authorization":
        return _or_none(_text(profile, "work_authorization")), "work_authorization"
    if key == "requires_sponsorship":
        return profile.get("requires_sponsorship"), "requires_sponsorship"
    if key == "willing_to_relocate":
        return profile.get("willing_to_relocate"), "willing_to_relocate"
    if key == "earliest_start_date":
        return _or_none(_text(profile, "earliest_start_date")), "earliest_start_date"
    if key in {"school", "degree", "major", "gpa", "graduation_date"}:
        education = _primary(_objects(profile.get("education")), blank_end_is_current=True)
        column = {"graduation_date": "end_date"}.get(key, key)
        matched = "education." + column
        return (None, matched) if education is None else (_or_none(_text(education, column)), matched)
    if key in {"company", "title"}:
        job = _current_job(_objects(profile.get("experience")))
        return (None, "experience." + key) if job is None else (_or_none(_text(job, key)), "experience." + key)
    if key == "location":
        label = norm(field.get("label") or "")
        if re.search(r"\b(company|employer|office|work)\b", label):
            job = _current_job(_objects(profile.get("experience")))
            return (None if job is None else _or_none(_text(job, "location"))), "experience.location"
        return _or_none(_home_location(profile)), "location"
    if key == "skills":
        skills = _strings(profile.get("skills"))
        return (skills or None), "skills"
    if key == "resume_text":
        return _or_none(_text(profile, "resume_text")), "resume_text"
    return None, key


def _shape(key: str, fact: Any, field: Mapping[str, Any]) -> Any:
    field_type = str(field.get("type") or "text")
    options = [option for option in (field.get("options") or []) if isinstance(option, str)]
    if field_type == "checkbox" and not options:
        if isinstance(fact, bool):
            return fact
        if key == "work_authorization":
            return _authorization_bool(str(fact))
        return _yes_no_word(str(fact))
    if field_type in {"select", "radio"}:
        return _choice(key, fact, options)
    if field_type == "checkbox":
        if key == "skills" and isinstance(fact, list):
            return _match_skills(fact, options) or None
        chosen = _choice(key, fact, options)
        return None if chosen is None else [chosen]
    if field_type == "date":
        return _as_date(fact)
    if field_type == "number":
        return _as_number(fact)
    if isinstance(fact, bool):
        text = "Yes" if fact else "No"
    elif isinstance(fact, list):
        text = ", ".join(str(item).strip() for item in fact if str(item).strip())
    else:
        text = str(fact).strip()
    if not text:
        return None
    limit = field.get("max_length")
    if isinstance(limit, int) and 0 <= limit < len(text):
        text = text[:limit]
    return text or None


def _choice(key: str, fact: Any, options: list[str]) -> str | None:
    if isinstance(fact, bool):
        return _match_bool(fact, options)
    text = str(fact).strip()
    if not text or not options:
        return None
    if key == "degree":
        chosen = _pick_degree(text, options)
        if chosen:
            return chosen
    if key == "gpa":
        chosen = _match_gpa(text, options)
        if chosen:
            return chosen
    chosen = _match_option(text, options)
    if chosen:
        return chosen
    if key in {"school", "company", "major", "title"}:
        chosen = _match_tokens(text, options)
        if chosen:
            return chosen
    if key == "work_authorization":
        answer = _authorization_bool(text)
        if answer is not None:
            return _match_bool(answer, options)
    word = _yes_no_word(text)
    if word is not None:
        return _match_bool(word, options)
    return None


def _match_option(value: str, options: list[str]) -> str | None:
    target = _soft(value)
    if not target:
        return None
    exact = [option for option in options if _soft(option) == target]
    if exact:
        return exact[0]
    if _plain_number(target) and _plain_number(_soft(value)):
        number = float(target)
        for option in options:
            if _plain_number(_soft(option)) and float(_soft(option)) == number:
                return option
    folded = norm(value)
    if len(folded) < 4:
        return None
    hits = []
    for option in options:
        other = norm(option)
        if len(other) < 4:
            continue
        shorter, longer = (folded, other) if len(folded) <= len(other) else (other, folded)
        if shorter in longer:
            hits.append(option)
    return hits[0] if len(hits) == 1 else None


def _match_bool(value: bool, options: list[str]) -> str | None:
    matches = [option for option in options if _polarity(option) is value]
    if not matches:
        return None
    return min(matches, key=lambda option: (len(norm(option)), options.index(option)))


def _polarity(option: str) -> bool | None:
    text = norm(option)
    if not text or _DECLINE.search(text):
        return None
    if _NO.search(text):
        return False
    if _YES.search(text):
        return True
    return None


def _authorization_bool(text: str) -> bool | None:
    folded = norm(text)
    if folded in {"yes", "y", "true"}:
        return True
    if folded in {"no", "n", "false"}:
        return False
    if _NEGATIVE_AUTH.search(folded):
        return False
    if _POSITIVE_AUTH.search(folded):
        return True
    return None


def _yes_no_word(text: str) -> bool | None:
    folded = norm(text)
    if folded in {"yes", "y", "true"}:
        return True
    if folded in {"no", "n", "false"}:
        return False
    return None


def _pick_degree(degree: str, options: list[str]) -> str | None:
    family = _degree_family(degree)
    if family is None:
        return None
    candidates = [option for option in options if _degree_family(option) == family]
    if not candidates:
        return None
    if len(candidates) == 1:
        return candidates[0]
    folded = norm(degree)
    if re.search(r"\b(science|engineering|bs|b s|b sc)\b", folded):
        narrowed = [option for option in candidates if re.search(r"\b(science|engineering|bs|b s|b sc)\b", norm(option))]
        if len(narrowed) == 1:
            return narrowed[0]
        if len(narrowed) > 1:
            candidates = narrowed
    elif re.search(r"\b(arts|ba|b a)\b", folded):
        narrowed = [option for option in candidates if re.search(r"\b(arts|ba|b a)\b", norm(option))]
        if len(narrowed) == 1:
            return narrowed[0]
        if len(narrowed) > 1:
            candidates = narrowed
    folded_degree = norm(degree)
    return max(candidates, key=lambda option: SequenceMatcher(None, folded_degree, norm(option)).ratio())


def _degree_family(text: str) -> str | None:
    folded = norm(text)
    for name, pattern in _DEGREE_FAMILIES:
        if pattern.search(folded):
            return name
    return None


def _match_gpa(value: str, options: list[str]) -> str | None:
    exact = _match_option(value, options)
    if exact:
        return exact
    number = _as_number(value)
    if number is None:
        return None
    target = float(number)
    hits = []
    for option in options:
        bounds = [float(item) for item in re.findall(r"\d+(?:\.\d+)?", option)]
        if len(bounds) >= 2 and min(bounds[0], bounds[1]) <= target <= max(bounds[0], bounds[1]):
            hits.append(option)
        elif len(bounds) == 1 and bounds[0] == target:
            hits.append(option)
    return hits[0] if len(hits) == 1 else None


def _match_tokens(value: str, options: list[str]) -> str | None:
    tokens = {token for token in norm(value).split() if len(token) >= 5 and token not in _STOP}
    if not tokens:
        return None
    hits = [option for option in options if tokens & set(norm(option).split())]
    return hits[0] if len(hits) == 1 else None


def _match_skills(skills: list, options: list[str]) -> list[str]:
    wanted = {_skill_key(str(skill)) for skill in skills if _skill_key(str(skill))}
    return [option for option in options if _skill_key(option) in wanted]


def _best_answer(label: str, answers: Sequence[Mapping[str, Any]]) -> Mapping[str, Any] | None:
    best: Mapping[str, Any] | None = None
    best_score = 0.0
    for answer in answers:
        question = answer.get("question")
        if not isinstance(question, str):
            continue
        score = question_score(label, question)
        if score >= _SAVED_THRESHOLD and score > best_score:
            best = answer
            best_score = score
    return best


def _text(source: Mapping[str, Any], key: str) -> str:
    value = source.get(key)
    return value.strip() if isinstance(value, str) else ""


def _or_none(value: str) -> str | None:
    return value or None


def _strings(value: object) -> list[str]:
    if not isinstance(value, list):
        return []
    return [item.strip() for item in value if isinstance(item, str) and item.strip()]


def _objects(value: object) -> list[dict]:
    if not isinstance(value, list):
        return []
    result = []
    for item in value:
        if hasattr(item, "model_dump"):
            result.append(item.model_dump())
        elif isinstance(item, dict):
            result.append(item)
    return result


def _split_name(full: str) -> tuple[str, str]:
    parts = full.split()
    if len(parts) >= 2:
        return parts[0], " ".join(parts[1:])
    if len(parts) == 1:
        return parts[0], ""
    return "", ""


def _home_location(profile: Mapping[str, Any]) -> str:
    city, region, country = _text(profile, "city"), _text(profile, "region"), _text(profile, "country")
    if city and region:
        return f"{city}, {region}"
    return city or region or country


def _primary(entries: list[dict], *, blank_end_is_current: bool) -> dict | None:
    if not entries:
        return None

    def rank(item: dict) -> tuple:
        end = _text(item, "end_date")
        start = _text(item, "start_date")
        if blank_end_is_current:
            return (end == "", end, start)
        return (end, start)

    return max(entries, key=rank)


def _current_job(entries: list[dict]) -> dict | None:
    if not entries:
        return None
    current = [item for item in entries if not _text(item, "end_date")]
    pool = current or entries
    return max(pool, key=lambda item: (_text(item, "end_date"), _text(item, "start_date")))


def _as_date(fact: Any) -> str | None:
    text = str(fact).strip()
    if not _DATE.fullmatch(text):
        return None
    try:
        date.fromisoformat(text)
    except ValueError:
        return None
    return text


def _as_number(fact: Any) -> str | None:
    if isinstance(fact, bool):
        return None
    match = _NUMBER.fullmatch(str(fact).strip())
    return None if match is None else match.group(1)


def _plain_number(value: str) -> bool:
    return bool(re.fullmatch(r"\d+(?:\.\d+)?", value))


def _soft(value: str) -> str:
    return re.sub(r"\s+", " ", value.casefold().strip())


def _skill_key(value: str) -> str:
    return re.sub(r"\s+", " ", value.casefold().strip())
