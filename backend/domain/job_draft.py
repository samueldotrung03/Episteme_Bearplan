"""Draft one application answer with the local Ollama model the Assistant uses.

The model call stays outside every database write. Facts come from the profile,
saved answers and the job description supplied by the extension.
"""

from __future__ import annotations

import asyncio
from collections.abc import Mapping, Sequence
from typing import Any

from backend.domain.assistant import AssistantError
from backend.domain.job_fields import norm, question_score
from backend.domain.profile import get_profile
from backend.domain.saved_answers import list_answers
from backend.storage.db import Database

PREFERRED_MODELS = ("qwen3:8b", "qwen3:4b")
DRAFT_TIMEOUT_SECONDS = 90
_PROMPT_RESUME = 6_000
_PROMPT_JOB = 6_000
_PROMPT_HISTORY = 1_500

_RULES = (
    "You write one answer for a job application. Use only the known facts, saved answers "
    "and job description in the next message. If a fact is not listed there, say what is missing. "
    "Do not invent employers, job titles, degrees, schools, dates, GPAs, or other facts. "
    "Describe the applicant only with details that appear in the known facts, a saved answer, "
    "or the applicant's own instruction or message. Do not add traits, interests, enthusiasm, "
    "or goals, such as being eager or interested in the field, unless those words are already there. "
    "The job description describes the employer, not the applicant. "
    "If an instruction or earlier message asks for a fact that is not listed, do not add it; "
    "say it is not in the profile. Do not answer demographic, EEO, gender, race, veteran, or "
    "disability questions. Write in the first person as the applicant, in plain text, with no markdown."
)

_TRAILING_PUNCTUATION = ".,;:!?-—–\"'`“”‘’()[]"
# Left behind when a length cut falls on the space before the next word.
_DANGLING_CONNECTORS = frozenset({"and", "or", "but", "the", "a", "an", "to", "of", "with"})


class DraftError(Exception):
    def __init__(self, code: str, message: str, status: int) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def choose_model(names: Sequence[str]) -> str | None:
    """The same preference as the Assistant: qwen3:8b, then qwen3:4b."""
    for name in PREFERRED_MODELS:
        if name in names:
            return name
    return None


async def model_availability(provider: Any) -> tuple[bool, str | None]:
    """Whether Ollama answered, and which preferred model is installed."""
    try:
        names = await _model_names(provider)
    except AssistantError:
        return False, None
    return True, choose_model(names)


async def draft_answer(
    db: Database,
    provider: Any,
    *,
    page: Mapping[str, Any],
    job_description: str,
    field: Mapping[str, Any],
    instruction: str | None,
    history: Sequence[Mapping[str, str]],
) -> dict[str, str]:
    """Return the drafted text and the model name. Reads the database, then calls Ollama."""
    profile = get_profile(db).model_dump()
    answers = [item.model_dump() for item in list_answers(db)]
    messages = build_draft_messages(
        profile, answers, page=page, job_description=job_description, field=field,
        instruction=instruction, history=history,
    )
    try:
        names = await _model_names(provider)
    except AssistantError as exc:
        raise _translate(exc) from exc
    model = choose_model(names)
    if model is None:
        raise DraftError(
            "ai_unavailable",
            "Install a local model such as qwen3:8b or qwen3:4b in Ollama, then try again. Nothing was saved.",
            503,
        )
    limit = field.get("max_length")
    max_tokens = 1024 if not isinstance(limit, int) or limit <= 0 else min(2048, max(64, limit))
    try:
        async with asyncio.timeout(DRAFT_TIMEOUT_SECONDS):
            await provider.check_model(model)
            text = await provider.complete(model, messages, max_tokens=max_tokens, timeout=DRAFT_TIMEOUT_SECONDS)
    except TimeoutError:
        raise DraftError(
            "ai_timeout", "The local model took longer than 90 seconds. Nothing was saved.", 504,
        ) from None
    except AssistantError as exc:
        raise _translate(exc) from exc
    if not isinstance(text, str) or not text.strip():
        raise DraftError("ai_unavailable", "The local model returned an empty answer. Nothing was saved.", 503)
    cleaned = text.strip()
    if isinstance(limit, int) and limit >= 0:
        cleaned = fit_length(cleaned, limit)
    return {"text": cleaned, "model": model}


def fit_length(text: str, limit: int) -> str:
    """Shorten to the limit on a word boundary. A string with no space is cut at the limit.

    A cut that stops on a space also drops a trailing connector such as "and",
    then a trailing comma, so the draft ends on a phrase.
    """
    if limit <= 0:
        return ""
    if len(text) <= limit:
        return text
    window = text[:limit]
    cut_on_space = False
    cut_inside_word = text[limit].isalnum() and window[-1].isalnum()
    if cut_inside_word:
        space = window.rfind(" ")
        if space > 0:
            window = window[:space]
            cut_on_space = True
    cleaned = _strip_edge(window)
    if cut_on_space:
        cleaned = _drop_dangling_connectors(cleaned)
    return cleaned


def _strip_edge(text: str) -> str:
    return text.rstrip().rstrip(_TRAILING_PUNCTUATION).rstrip()


def _drop_dangling_connectors(text: str) -> str:
    """Remove connector words left at the end of a word-boundary cut."""
    while True:
        head, separator, last = text.rpartition(" ")
        if not separator or last.lower() not in _DANGLING_CONNECTORS:
            return text
        text = _strip_edge(head)


def build_draft_messages(
    profile: Mapping[str, Any],
    answers: Sequence[Mapping[str, Any]],
    *,
    page: Mapping[str, Any],
    job_description: str,
    field: Mapping[str, Any],
    instruction: str | None,
    history: Sequence[Mapping[str, str]],
) -> list[dict[str, str]]:
    """The grounded prompt. Empty profile fields are listed so the model can name them."""
    known, missing = _facts(profile)
    relevant = _relevant_answers(str(field.get("label") or ""), answers)
    limit = field.get("max_length")
    length_rule = f" Write at most {limit} characters." if isinstance(limit, int) and limit > 0 else ""
    sections = [
        f"Page: {page.get('title') or 'Untitled'} ({page.get('site') or 'generic'}, {page.get('host') or 'unknown host'})",
        f"Field label: {field.get('label') or ''}",
        f"Field type: {field.get('type') or ''}",
    ]
    if field.get("placeholder"):
        sections.append(f"Placeholder: {field['placeholder']}")
    if instruction and instruction.strip():
        sections.append("Instruction from the applicant:\n" + instruction.strip())
    sections.append("Known facts:\n" + ("\n".join(known) if known else "(none)"))
    sections.append("Not in the profile:\n" + (", ".join(missing) if missing else "(nothing obvious)"))
    if relevant:
        lines = [f"Q: {item['question']}\nA: {item['answer']}" for item in relevant]
        sections.append("Saved answers that may be relevant:\n" + "\n\n".join(lines))
    description = (job_description or "").strip()
    sections.append("Job description:\n" + (_clip(description, _PROMPT_JOB) if description else "(none)"))
    messages = [
        {"role": "system", "content": _RULES + length_rule},
        {"role": "user", "content": "\n\n".join(sections)},
    ]
    for turn in history:
        content = str(turn.get("content") or "").strip()
        if not content:
            continue
        role = turn.get("role")
        if role not in {"user", "assistant"}:
            continue
        messages.append({"role": role, "content": _clip(content, _PROMPT_HISTORY)})
    messages.append({"role": "user", "content": "Write the final answer for this field. Follow the rules above."})
    return messages


def _facts(profile: Mapping[str, Any]) -> tuple[list[str], list[str]]:
    labels = (
        ("full_name", "Full name"), ("preferred_name", "Preferred name"), ("first_name", "First name"),
        ("last_name", "Last name"), ("pronouns", "Pronouns"), ("email", "Email"), ("phone", "Phone"),
        ("address_line", "Address"), ("city", "City"), ("region", "Region"), ("postal_code", "Postal code"),
        ("country", "Country"), ("linkedin_url", "LinkedIn"), ("github_url", "GitHub"),
        ("portfolio_url", "Portfolio"), ("work_authorization", "Work authorization"),
        ("earliest_start_date", "Earliest start date"),
    )
    known: list[str] = []
    missing: list[str] = []
    for key, label in labels:
        value = profile.get(key)
        if isinstance(value, str) and value.strip():
            known.append(f"{label}: {value.strip()}")
        else:
            missing.append(label)
    for key, label in (("requires_sponsorship", "Requires sponsorship"), ("willing_to_relocate", "Willing to relocate")):
        value = profile.get(key)
        if isinstance(value, bool):
            known.append(f"{label}: {'yes' if value else 'no'}")
        else:
            missing.append(label)
    urls = [item for item in profile.get("other_urls") or [] if isinstance(item, str) and item.strip()]
    if urls:
        known.append("Other links: " + ", ".join(urls))
    else:
        missing.append("Other links")
    skills = [item for item in profile.get("skills") or [] if isinstance(item, str) and item.strip()]
    if skills:
        known.append("Skills: " + ", ".join(skills))
    else:
        missing.append("Skills")
    for index, item in enumerate(profile.get("education") or [], start=1):
        if isinstance(item, dict) and any(str(item.get(part) or "").strip() for part in item):
            known.append("Education " + str(index) + ": " + _entry(item))
    if not any(isinstance(item, dict) and any(str(item.get(part) or "").strip() for part in item) for item in profile.get("education") or []):
        missing.append("Education")
    for index, item in enumerate(profile.get("experience") or [], start=1):
        if isinstance(item, dict) and any(str(item.get(part) or "").strip() for part in item):
            known.append("Experience " + str(index) + ": " + _entry(item))
    if not any(isinstance(item, dict) and any(str(item.get(part) or "").strip() for part in item) for item in profile.get("experience") or []):
        missing.append("Experience")
    resume = profile.get("resume_text")
    if isinstance(resume, str) and resume.strip():
        known.append("Resume text:\n" + _clip(resume.strip(), _PROMPT_RESUME))
    else:
        missing.append("Resume text")
    return known, missing


def _entry(item: Mapping[str, Any]) -> str:
    parts = [f"{key}={item[key].strip()}" for key in item if isinstance(item.get(key), str) and item[key].strip()]
    return "; ".join(parts)


def _relevant_answers(label: str, answers: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    picked = []
    folded = set(token for token in norm(label).split() if len(token) >= 5)
    for answer in answers:
        question = str(answer.get("question") or "")
        shared = folded & {token for token in norm(question).split() if len(token) >= 5}
        if question_score(label, question) >= 0.9 or shared:
            picked.append(answer)
        if len(picked) >= 8:
            break
    return picked


def _clip(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    return text[:limit] + "\n[truncated]"


async def _model_names(provider: Any) -> list[str]:
    models = await provider.models()
    names = []
    for item in models:
        if isinstance(item, dict) and isinstance(item.get("name"), str):
            names.append(item["name"])
        elif isinstance(item, str):
            names.append(item)
    return names


def _translate(exc: AssistantError) -> DraftError:
    if exc.status == 504 or exc.code == "assistant_timeout":
        return DraftError("ai_timeout", "The local model took longer than 90 seconds. Nothing was saved.", 504)
    if exc.code == "ollama_incomplete":
        return DraftError(
            "ai_incomplete", "The local model did not finish the draft. Try a shorter instruction. Nothing was saved.", 502,
        )
    return DraftError(
        "ai_unavailable",
        "The local model is unavailable. Open Ollama and try again. Nothing was saved.",
        503,
    )
