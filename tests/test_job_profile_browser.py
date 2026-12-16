"""Profile, saved answers, and extension pairing in a real browser.

The job-helper routes are not in this workspace yet, so Playwright fulfills
them. Nothing here is served by the app, and the token is a synthetic test value.
"""

import json
import threading
import time
from copy import deepcopy
from urllib.parse import unquote, urlparse

import pytest
import uvicorn

from backend.app import create_app
from backend.platform.paths import FRONTEND_DIST
from backend.storage.db import open_database
from tests.conftest import free_port
from tests.test_e2e_browser import browser, evidence, frontend_dist, no_horizontal_overflow, playwright_sync

pytestmark = [
    pytest.mark.e2e,
    pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built"),
]

TOKEN = "bearplans-test-token-value"
TOKEN_HINT = TOKEN[-4:]
PURPOSE = "Used to fill job applications from the BearPlans browser extension. Stays on this computer."


def _empty_profile(revision=0):
    return {
        "revision": revision,
        "full_name": "", "preferred_name": "", "first_name": "", "last_name": "", "pronouns": "",
        "email": "", "phone": "",
        "address_line": "", "city": "", "region": "", "postal_code": "", "country": "",
        "linkedin_url": "", "github_url": "", "portfolio_url": "", "other_urls": [],
        "work_authorization": "", "requires_sponsorship": None, "willing_to_relocate": None,
        "earliest_start_date": "", "education": [], "experience": [], "skills": [],
        "resume_text": "", "updated_at": None,
    }


@pytest.fixture
def profile_url(tmp_path):
    port = free_port()
    app = create_app(open_database(tmp_path / "profile.sqlite3"), frontend_dist())
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:
                break
            time.sleep(0.05)
        assert server.started
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(10)


def install_job_routes(page):
    """In-memory stand-in for the job-helper routes. Other API calls reach the service."""
    state = {
        "profile": _empty_profile(),
        "conflict_once": False,
        "invalid_email_once": False,
        "answers": [],
        "next_id": 1,
        "pairing": {"paired": False, "token_hint": None, "paired_at": None},
        "puts": [],
    }

    def fulfill_json(route, status, body):
        route.fulfill(status=status, content_type="application/json", body=json.dumps(body))

    def handle(route):
        request = route.request
        path = unquote(urlparse(request.url).path).rstrip("/")
        method = request.method
        if path == "/api/profile":
            if method == "GET":
                fulfill_json(route, 200, state["profile"])
                return
            if method == "PUT":
                body = request.post_data_json
                state["puts"].append(body)
                if state["invalid_email_once"]:
                    state["invalid_email_once"] = False
                    fulfill_json(route, 422, {"error": {
                        "code": "validation_error", "message": "Enter an email address.", "field": "email",
                    }})
                    return
                if state["conflict_once"]:
                    state["conflict_once"] = False
                    state["profile"]["revision"] += 1
                    state["profile"]["updated_at"] = "2026-12-07T18:00:00Z"
                    change = state.pop("server_change", None)
                    if change:
                        state["profile"].update(change)
                    fulfill_json(route, 409, {"error": {
                        "code": "revision_conflict",
                        "message": "The profile was saved again.",
                        "field": "revision",
                    }})
                    return
                if body.get("revision") != state["profile"]["revision"]:
                    fulfill_json(route, 409, {"error": {
                        "code": "revision_conflict",
                        "message": "The profile was saved again.",
                        "field": "revision",
                    }})
                    return
                saved = deepcopy(body)
                saved["revision"] = body["revision"] + 1
                saved["updated_at"] = "2026-12-07T18:05:00.000000Z"
                state["profile"] = saved
                fulfill_json(route, 200, saved)
                return
        elif path == "/api/answers":
            if method == "GET":
                fulfill_json(route, 200, {"answers": state["answers"]})
                return
            if method == "POST":
                body = request.post_data_json
                created = {
                    "id": f"answer-{state['next_id']}",
                    "question": body["question"],
                    "answer": body["answer"],
                    "created_at": f"2026-12-07T18:{state['next_id']:02d}:00Z",
                    "updated_at": f"2026-12-07T18:{state['next_id']:02d}:00Z",
                }
                state["next_id"] += 1
                state["answers"].insert(0, created)
                fulfill_json(route, 201, created)
                return
        elif path.startswith("/api/answers/"):
            answer_id = path.removeprefix("/api/answers/")
            found = next((item for item in state["answers"] if item["id"] == answer_id), None)
            if found is None:
                fulfill_json(route, 404, {"error": {"code": "answer_not_found", "message": "That answer is not saved."}})
                return
            if method == "PATCH":
                body = request.post_data_json
                found.update({key: body[key] for key in ("question", "answer") if key in body})
                found["updated_at"] = "2026-12-07T18:30:00Z"
                fulfill_json(route, 200, found)
                return
            if method == "DELETE":
                state["answers"] = [item for item in state["answers"] if item["id"] != answer_id]
                route.fulfill(status=204, body="")
                return
        elif path == "/api/extension/pairing":
            if method == "GET":
                fulfill_json(route, 200, state["pairing"])
                return
            if method == "POST":
                state["pairing"] = {
                    "paired": True,
                    "token_hint": TOKEN_HINT,
                    "paired_at": "2026-12-07T19:00:00Z",
                }
                fulfill_json(route, 200, {"token": TOKEN, "token_hint": TOKEN_HINT, "paired_at": "2026-12-07T19:00:00Z"})
                return
            if method == "DELETE":
                state["pairing"] = {"paired": False, "token_hint": None, "paired_at": None}
                route.fulfill(status=204, body="")
                return
        route.fallback()

    page.route("**/api/profile", handle)
    page.route("**/api/answers", handle)
    page.route("**/api/answers/**", handle)
    page.route("**/api/extension/pairing", handle)
    return state


def _shot(page, evidence, name):
    # Sticky app chrome is captured in the middle of a scrolled full-page shot.
    page.evaluate("window.scrollTo(0, 0)")
    page.screenshot(path=evidence / name, full_page=True)


def exercise_profile(page, base_url, evidence, theme: str):
    expect = playwright_sync.expect
    state = install_job_routes(page)
    page.goto(base_url + "/#settings/profile")
    expect(page.get_by_role("heading", name="Profile", exact=True)).to_be_visible()
    expect(page.get_by_text(PURPOSE)).to_be_visible()
    expect(page.get_by_text("No education yet.")).to_be_visible()
    expect(page.get_by_role("radio", name="Your details")).to_have_attribute("aria-checked", "true")
    assert no_horizontal_overflow(page)
    _shot(page, evidence, f"profile-details-empty-{theme}.png")

    page.get_by_label("Full name").fill("Ada Lovelace")
    page.get_by_label("Email").fill("ada@example.com")
    page.get_by_label("Work authorization").fill("US citizen")
    page.get_by_role("group", name="Requires sponsorship").get_by_role("radio", name="No", exact=True).check()
    page.get_by_role("button", name="Add education").click()
    page.get_by_label("School").fill("University of London")
    page.get_by_role("button", name="Add a skill").click()
    page.get_by_label("Skill 1").fill("Mathematics")
    page.get_by_label("Resume text").fill("Analytical engine notes.")
    page.get_by_role("button", name="Save profile").click()
    expect(page.get_by_text("Profile saved.")).to_be_visible()
    expect(page.get_by_label("Full name")).to_have_value("Ada Lovelace")
    assert state["profile"]["revision"] == 1
    assert state["profile"]["skills"] == ["Mathematics"]
    assert state["profile"]["requires_sponsorship"] is False
    assert "updated_at" not in state["puts"][-1]
    _shot(page, evidence, f"profile-details-saved-{theme}.png")

    # The other save did not touch Preferred name, so this tab's edit is merged and written.
    state["conflict_once"] = True
    page.get_by_label("Preferred name").fill("Ada")
    with page.expect_response(lambda response: response.url.endswith("/api/profile") and response.request.method == "PUT" and response.status == 200) as merged:
        page.get_by_role("button", name="Save profile").click()
    assert merged.value.json()["preferred_name"] == "Ada"
    assert merged.value.json()["revision"] == 3
    expect(page.get_by_text("Profile saved.")).to_be_visible()
    expect(page.get_by_label("Preferred name")).to_have_value("Ada")
    expect(page.get_by_label("Full name")).to_have_value("Ada Lovelace")
    assert state["profile"]["preferred_name"] == "Ada"
    assert state["profile"]["revision"] == 3

    # The same field changed in both places. Nothing is written until a choice.
    state["conflict_once"] = True
    state["server_change"] = {"preferred_name": "A. Lovelace"}
    page.get_by_label("Preferred name").fill("Adda")
    page.get_by_role("button", name="Save profile").click()
    expect(page.get_by_role("button", name="Keep my Preferred name")).to_be_visible()
    expect(page.get_by_role("button", name="Use the saved Preferred name")).to_be_visible()
    expect(page.get_by_text("Your edit: Adda")).to_be_visible()
    expect(page.get_by_text("Saved value: A. Lovelace")).to_be_visible()
    expect(page.get_by_label("Preferred name")).to_have_value("Adda")
    assert state["profile"]["preferred_name"] == "A. Lovelace"
    assert state["profile"]["full_name"] == "Ada Lovelace"
    assert state["profile"]["revision"] == 4
    _shot(page, evidence, f"profile-details-conflict-{theme}.png")
    puts_before_choice = len(state["puts"])
    page.get_by_role("button", name="Save profile").click()
    expect(page.locator("#profile-error-summary")).to_have_text(
        "Choose which value to keep for each field that changed in both places. Nothing was saved."
    )
    assert len(state["puts"]) == puts_before_choice
    page.get_by_role("button", name="Use the saved Preferred name").click()
    expect(page.get_by_label("Preferred name")).to_have_value("A. Lovelace")
    page.get_by_role("button", name="Save profile").click()
    expect(page.get_by_text("Profile saved.")).to_be_visible()
    assert state["profile"]["preferred_name"] == "A. Lovelace"
    assert state["profile"]["full_name"] == "Ada Lovelace"
    assert state["profile"]["email"] == "ada@example.com"
    assert state["profile"]["revision"] == 5

    state["invalid_email_once"] = True
    page.get_by_label("Email").fill("not-an-email")
    page.get_by_role("button", name="Save profile").click()
    expect(page.locator("#profile-email-error")).to_have_text("Enter an email address.")
    expect(page.get_by_label("Email")).to_have_attribute("aria-invalid", "true")
    expect(page.get_by_label("Email")).to_have_value("not-an-email")
    _shot(page, evidence, f"profile-details-validation-{theme}.png")
    page.get_by_label("Email").fill("ada@example.com")
    page.get_by_role("button", name="Save profile").click()
    expect(page.get_by_text("Profile saved.")).to_be_visible()

    page.get_by_role("radio", name="Saved answers").click()
    answers = page.locator("#profile-panel-answers")
    expect(answers.get_by_text("No saved answers yet. Save a question and the reply you want to reuse.")).to_be_visible()
    _shot(page, evidence, f"profile-answers-empty-{theme}.png")
    answers.get_by_label("Question").fill("Why this team?")
    answers.get_by_label("Answer").fill("Hard problems.")
    answers.get_by_role("button", name="Save answer").click()
    expect(page.get_by_role("heading", name="Why this team?")).to_be_visible()
    expect(page.get_by_text("Answer saved.")).to_be_visible()
    _shot(page, evidence, f"profile-answers-list-{theme}.png")
    answers.get_by_role("button", name="Edit Why this team?").click()
    card = answers.get_by_role("listitem")
    card.get_by_label("Answer").fill("Hard problems, carefully.")
    card.get_by_role("button", name="Save changes").click()
    expect(page.get_by_text("Hard problems, carefully.")).to_be_visible()
    answers.get_by_role("button", name="Delete Why this team?").click()
    dialog = page.get_by_role("dialog")
    expect(dialog.get_by_role("heading", name="Delete this saved answer?")).to_be_visible()
    _shot(page, evidence, f"profile-answers-delete-{theme}.png")
    dialog.get_by_role("button", name="Cancel").click()
    expect(answers.get_by_role("heading", name="Why this team?")).to_be_visible()
    answers.get_by_role("button", name="Delete Why this team?").click()
    page.get_by_role("dialog").get_by_role("button", name="Delete answer").click()
    expect(answers.get_by_text("No saved answers yet. Save a question and the reply you want to reuse.")).to_be_visible()

    page.get_by_role("radio", name="Extension").click()
    expect(page.get_by_role("heading", name="Not paired", exact=True)).to_be_visible()
    _shot(page, evidence, f"profile-extension-unpaired-{theme}.png")
    page.get_by_role("button", name="Pair extension").click()
    token = page.locator(".profile-token-value")
    expect(token).to_have_text(TOKEN)
    expect(page.get_by_text("It is shown only once.")).to_be_visible()
    _shot(page, evidence, f"profile-extension-token-{theme}.png")
    page.get_by_role("button", name="Copy token").click()
    expect(page.get_by_text("Copied.", exact=False).or_(page.get_by_text("Couldn't copy.", exact=False))).to_be_visible()
    stored = page.evaluate("() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage)")
    assert TOKEN not in stored
    page.get_by_role("button", name="Done").click()
    expect(token).to_have_count(0)
    expect(page.get_by_text(f"Token ending in {TOKEN_HINT}")).to_be_visible()
    _shot(page, evidence, f"profile-extension-paired-{theme}.png")
    page.get_by_role("button", name="Replace token").click()
    page.get_by_role("dialog").get_by_role("button", name="Replace token").click()
    expect(page.locator(".profile-token-value")).to_have_text(TOKEN)
    page.get_by_role("button", name="Done").click()
    page.get_by_role("button", name="Unpair extension…").click()
    expect(page.get_by_role("dialog").get_by_text("stops working immediately")).to_be_visible()
    _shot(page, evidence, f"profile-extension-unpair-{theme}.png")
    page.get_by_role("dialog").get_by_role("button", name="Cancel").click()
    expect(page.get_by_role("heading", name="Paired", exact=True)).to_be_visible()
    page.get_by_role("button", name="Unpair extension…").click()
    page.get_by_role("dialog").get_by_role("button", name="Unpair").click()
    expect(page.get_by_role("heading", name="Not paired", exact=True)).to_be_visible()
    assert state["pairing"]["paired"] is False

    page.get_by_role("radio", name="Your details").click()
    expect(page.get_by_label("Full name")).to_have_value("Ada Lovelace")
    page.get_by_label("City").fill("London")
    expect(page.get_by_text("Profile has unsaved changes.")).to_be_visible()
    page.get_by_role("navigation", name="Settings sections").get_by_role("radio", name="Data", exact=True).click()
    leave = page.get_by_role("dialog")
    expect(leave.get_by_role("heading", name="Leave without saving?")).to_be_visible()
    _shot(page, evidence, f"profile-leave-{theme}.png")
    leave.get_by_role("button", name="Stay").click()
    expect(page.get_by_label("City")).to_have_value("London")
    assert page.evaluate("location.hash") == "#settings/profile"
    page.get_by_role("navigation", name="Settings sections").get_by_role("radio", name="Data", exact=True).click()
    page.get_by_role("dialog").get_by_role("button", name="Leave without saving").click()
    expect(page.get_by_role("heading", name="Data", exact=True)).to_be_visible()
    assert page.evaluate("location.hash") == "#settings/data"

    for width in (1440, 1024):
        page.set_viewport_size({"width": width, "height": 900})
        page.goto(base_url + "/#settings/profile")
        expect(page.get_by_role("heading", name="Profile", exact=True)).to_be_visible()
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"profile-{width}-{theme}.png")


def test_job_profile_light(browser, evidence, profile_url):
    context = browser.new_context(viewport={"width": 1280, "height": 900}, color_scheme="light")
    context.grant_permissions(["clipboard-read", "clipboard-write"])
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        exercise_profile(page, profile_url, evidence, "light")
        assert errors == []
    finally:
        context.close()


def test_job_profile_dark(browser, evidence, profile_url):
    context = browser.new_context(viewport={"width": 1280, "height": 900}, color_scheme="dark")
    context.grant_permissions(["clipboard-read", "clipboard-write"])
    context.add_init_script("localStorage.setItem('bearplans.appearance', 'dark')")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        exercise_profile(page, profile_url, evidence, "dark")
        theme = page.evaluate("document.documentElement.getAttribute('data-theme')")
        assert theme == "dark"
        assert errors == []
    finally:
        context.close()
