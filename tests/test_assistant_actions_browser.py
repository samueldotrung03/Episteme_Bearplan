"""Assistant change flow in real Chrome: choice → proposal card → Apply → Undo on the real service.

Chat replies are produced by the real pipeline (fake router only), then served to
the page; Apply and Undo go to the running service, so the card's effect on saved
records is checked end to end.
"""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from backend.domain.assistant import AssistantService
from backend.domain.projects import create_project
from backend.domain.tasks import create_task
from backend.platform.paths import DATABASE_FILENAME, FRONTEND_DIST
from backend.storage.db import open_database
from tests.conftest import Service, free_port, http_json
from tests.test_assistant import FakeProvider
from tests.test_assistant_browser import assert_assistant_layout
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync
from tests.test_forest import all_rows

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]

def run(coroutine):
    """Playwright's sync API owns this thread's event loop; run the pipeline on another thread."""
    with ThreadPoolExecutor(1) as pool:
        return pool.submit(asyncio.run, coroutine).result()


STATUS = {"available": True, "read_only": False, "prompt_version": "fixture",
          "models": [{"name": "fixture:local", "digest": "fixture", "details": {}}]}


def test_choice_proposal_apply_undo_and_dismiss(browser, evidence, tmp_path, monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    expect = playwright_sync.expect
    data_dir = tmp_path / "AssistantActions"
    data_dir.mkdir()
    db = open_database(data_dir / DATABASE_FILENAME)
    history, biology = create_project(db, "History"), create_project(db, "Biology")
    create_task(db, "Reading", project_id=history.id)
    target = create_task(db, "Reading", project_id=biology.id)
    create_task(db, "Lab report")

    service = AssistantService(db, FakeProvider(routes=[{"intent": "complete_task", "task": "Reading", "complete": True}]))
    clarify = run(service.ask("fixture:local", "Complete Reading"))
    assert clarify["clarification"]["choices"], clarify
    slot, options = next(iter(clarify["clarification"]["choices"].items()))
    picked = next(o for o in options if "Biology" in o["label"])
    proposal = run(service.ask("fixture:local", "", pending=clarify["clarification"]["pending"],
                                       choice={"slot": slot, "value": picked["value"]}))
    assert proposal["proposals"] and proposal["proposals"][0]["arguments"]["task_id"] == target.id, proposal
    # The card names the chosen project, so duplicate titles are told apart before Apply.
    assert proposal["proposals"][0]["summary"].startswith('Mark "Reading" (Biology) complete')
    assert "save confirmed time" in proposal["proposals"][0]["summary"]
    dismissable = run(AssistantService(db, FakeProvider(routes=[
        {"intent": "complete_task", "task": "Lab report", "complete": True}])).ask("fixture:local", "Complete Lab report"))
    before = all_rows(db)

    app = Service(data_dir, free_port()).start()
    replies, requests = [clarify, proposal, dismissable], []

    def chat(route):
        requests.append(route.request.post_data_json)
        route.fulfill(json=replies.pop(0))

    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=STATUS))
        page.route("**/api/assistant/chat", chat)
        page.goto(app.url + "/#assistant")
        page.get_by_label("Local model").select_option("fixture:local")
        page.get_by_label("Question", exact=True).fill("Complete Reading")
        page.get_by_role("button", name="Ask", exact=True).click()

        details = page.get_by_label("Details needed")
        expect(details).to_be_visible()
        expect(page.get_by_role("button", name="Start over")).to_be_visible()
        page.screenshot(path=str(evidence / "assistant-actions-01-choice.png"), full_page=True)
        details.get_by_role("button", name=picked["label"], exact=True).click()

        card = page.get_by_role("article", name=f"Proposed change: {proposal['proposals'][0]['summary']}")
        expect(card).to_be_visible()
        expect(card.get_by_text("Not applied yet. Marks this task complete", exact=False)).to_be_visible()
        assert requests[1]["choice"] == {"slot": slot, "value": picked["value"]} and requests[1]["pending"]
        assert all_rows(db) == before  # Showing a proposal changes nothing.
        no_horizontal_overflow(page)
        page.set_viewport_size({"width": 600, "height": 900})
        assert_assistant_layout(page)
        page.set_viewport_size({"width": 1440, "height": 1000})
        assert_assistant_layout(page)
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            for width in (640, 800, 1440):
                page.set_viewport_size({"width": width, "height": 900})
                assert_assistant_layout(page)
        page.emulate_media(color_scheme="light")
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.screenshot(path=str(evidence / "assistant-actions-02-proposal.png"), full_page=True)

        card.get_by_role("button", name="Mark complete", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Task completed.")
        tasks = {t["id"]: t for t in http_json("GET", app.url + "/api/planning")[1]["tasks"]}
        assert tasks[target.id]["completed"] and not any(
            t["completed"] for t in tasks.values() if t["id"] != target.id)
        page.screenshot(path=str(evidence / "assistant-actions-03-applied.png"), full_page=True)

        card.get_by_role("button", name="Undo", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Undone.")
        tasks = {t["id"]: t for t in http_json("GET", app.url + "/api/planning")[1]["tasks"]}
        assert not tasks[target.id]["completed"]

        page.set_viewport_size({"width": 375, "height": 850})
        page.get_by_label("Question", exact=True).fill("Complete Lab report")
        page.get_by_role("button", name="Ask", exact=True).click()
        other = page.get_by_role("article", name=f"Proposed change: {dismissable['proposals'][0]['summary']}")
        other.get_by_role("button", name="Cancel", exact=True).click()
        expect(other.get_by_text("Cancelled. Nothing was changed.")).to_be_visible()
        no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "assistant-actions-04-dismissed-narrow.png"), full_page=True)
        tasks = http_json("GET", app.url + "/api/planning")[1]["tasks"]
        assert not any(t["completed"] for t in tasks)
        assert errors == []
    finally:
        page.close()
        app.stop()


def test_week_carryover_card_apply_and_undo(browser, evidence, tmp_path, monkeypatch):
    """"Move last week's unfinished to next week": list → Apply → Undo against the real service."""
    from datetime import date

    from backend.domain import action_library
    from backend.domain.planning import create_placement, list_placements
    from backend.domain.tasks import set_task_completion
    from backend.domain.weeks import close_week, preview_close

    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    real = action_library.evaluate
    monkeypatch.setattr("backend.domain.assistant.evaluate",
                        lambda db_, timer, pending, today=None, *rest: real(db_, timer, pending, date(2026, 10, 19), *rest))
    expect = playwright_sync.expect
    data_dir = tmp_path / "AssistantCarryover"
    data_dir.mkdir()
    db = open_database(data_dir / DATABASE_FILENAME)
    seminar = create_project(db, "Seminar")
    parent = create_task(db, "Assignment", project_id=seminar.id)
    proof = create_task(db, "Proof", parent_id=parent.id, deadline="2026-10-30")
    reading = create_task(db, "Reading", project_id=seminar.id)
    done = create_task(db, "Done task")
    create_placement(db, proof.id, "2026-10-13")     # Tuesday → Tue Oct 20
    create_placement(db, reading.id, "2026-10-16")   # Friday → Fri Oct 23
    create_placement(db, done.id, "2026-10-14")
    set_task_completion(db, done.id, True)
    close_week(db, "2026-10-12", preview_close(db, "2026-10-12").preview_token)

    service = AssistantService(db, FakeProvider(routes=[{"intent": "carry_over_week"}]))
    reply = run(service.ask("fixture:local", "Move last week's unfinished tasks to next week"))
    assert reply["kind"] == "proposal", reply
    summary = reply["proposals"][0]["summary"]
    assert summary == "Carry 2 unfinished tasks from the week of Mon 2026-10-12 to the same weekday next week"
    before = all_rows(db)

    app = Service(data_dir, free_port()).start()
    page = browser.new_page(viewport={"width": 1440, "height": 1000}, locale="en-US")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=STATUS))
        page.route("**/api/assistant/chat", lambda route: route.fulfill(json=reply))
        page.goto(app.url + "/#assistant")
        page.get_by_label("Local model").select_option("fixture:local")
        page.get_by_label("Question", exact=True).fill("Move last week's unfinished tasks to next week")
        page.get_by_role("button", name="Ask", exact=True).click()

        card = page.get_by_role("article", name=f"Proposed change: {summary}")
        items = card.get_by_role("list", name="Tasks to carry over").get_by_role("listitem")
        expect(items).to_have_count(2)
        proof_item = items.filter(has_text="Proof")
        expect(proof_item).to_contain_text("Seminar / Assignment")
        expect(proof_item).to_contain_text("Tue, Oct 20")
        expect(proof_item).to_contain_text("due Fri, Oct 30 (unchanged)")
        expect(items.filter(has_text="Reading")).to_contain_text("Fri, Oct 23")
        assert all_rows(db) == before  # Showing the card changes nothing.
        assert no_horizontal_overflow(page)
        page.set_viewport_size({"width": 640, "height": 900})
        assert_assistant_layout(page)
        page.set_viewport_size({"width": 1440, "height": 1000})
        assert_assistant_layout(page)
        page.emulate_media(color_scheme="dark")
        for width in (640, 800, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert_assistant_layout(page)
        page.emulate_media(color_scheme="light")
        page.set_viewport_size({"width": 1440, "height": 1000})
        page.screenshot(path=str(evidence / "assistant-carryover-01-proposal.png"), full_page=True)

        card.get_by_role("button", name="Apply", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Applied.")
        assert {(p.task_id, str(p.planned_date)) for p in list_placements(db)} == {
            (proof.id, "2026-10-20"), (reading.id, "2026-10-23")}
        page.screenshot(path=str(evidence / "assistant-carryover-02-applied.png"), full_page=True)

        card.get_by_role("button", name="Undo", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Undone.")
        assert list_placements(db) == []

        page.set_viewport_size({"width": 375, "height": 850})
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "assistant-carryover-03-undone-narrow.png"), full_page=True)
        assert errors == []
    finally:
        page.close()
        app.stop()


def test_a_list_a_correction_and_suggestions(browser, evidence, tmp_path, monkeypatch):
    """The real pipeline behind the page: untick a row, Apply, one Undo; then "actually Sunday" replaces the open card."""
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    expect = playwright_sync.expect
    data_dir = tmp_path / "AssistantList"
    data_dir.mkdir()
    db = open_database(data_dir / DATABASE_FILENAME)
    essay, lab = create_task(db, "Essay"), create_task(db, "Thanksgiving Week Assignment: Part 2")
    service = AssistantService(db, FakeProvider(routes=[{"intent": "multiple"}, *[{"intent": "other"}] * 9]))
    app = Service(data_dir, free_port()).start()
    requests = []

    def chat(route):
        body = route.request.post_data_json
        requests.append(body)
        route.fulfill(json=run(service.ask("fixture:local", body["prompt"], recent=body.get("recent") or [], draft=body.get("draft"), history=body.get("history"))))

    page = browser.new_page(viewport={"width": 1440, "height": 1000})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def ask(words):
        page.get_by_label("Question", exact=True).fill(words)
        page.get_by_role("button", name="Ask", exact=True).click()

    try:
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=STATUS))
        page.route("**/api/assistant/chat", chat)
        page.goto(app.url + "/#assistant")
        page.get_by_label("Local model").select_option("fixture:local")
        before = all_rows(db)
        ask("finish essay, move thanksgiving week assignment: part 2 to friday and add buy milk")
        card = page.get_by_role("article", name="Proposed change: 3 changes")
        expect(card.get_by_role("checkbox")).to_have_count(3)
        assert all_rows(db) == before
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            for width in (375, 800, 1440):
                page.set_viewport_size({"width": width, "height": 900})
                assert no_horizontal_overflow(page)
                card.scroll_into_view_if_needed()
                page.screenshot(path=str(evidence / f"assistant-list-{scheme}-{width}.png"))
        page.emulate_media(color_scheme="light")
        card.get_by_role("checkbox").nth(2).uncheck()
        expect(card.get_by_text("2 of 3 selected")).to_be_visible()
        card.get_by_role("button", name="Apply", exact=False).click()
        expect(card.get_by_role("button", name="Undo", exact=True)).to_be_visible()
        tasks = {t["id"]: t for t in http_json("GET", app.url + "/api/planning")[1]["tasks"]}
        assert tasks[essay.id]["completed"] and len(tasks) == 2
        card.get_by_role("button", name="Undo", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Undone.")
        assert not any(t["completed"] for t in http_json("GET", app.url + "/api/planning")[1]["tasks"])

        ask("plan essay friday")
        first = page.get_by_role("article", name="Proposed change: Plan").last
        expect(first).to_be_visible()
        assert requests[-1]["history"][0]["question"].startswith("finish essay")
        ask("actually sunday")
        expect(page.get_by_text("Closed by your next message. Nothing was changed.")).to_be_visible()
        assert requests[-1]["draft"]["intent"] == "assign_task_date"
        expect(page.get_by_role("article", name="Proposed change: Plan").last).to_contain_text("Sun ")
        assert http_json("GET", app.url + "/api/planning")[1]["placements"] == []

        ask("hmm thanksgiving part 2")
        suggested = page.get_by_role("group", name="Suggested messages")
        expect(suggested.get_by_role("button", name=f"Start {lab.title}", exact=True)).to_be_visible()
        page.set_viewport_size({"width": 375, "height": 850})
        assert no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "assistant-suggestions-narrow.png"))
        assert errors == []
    finally:
        page.close()
        app.stop()


def test_saying_finished_offers_the_task_or_only_its_countdown(browser, evidence, tmp_path, monkeypatch):
    """One card with both choices. The app's own service makes and saves it; no model is needed for these words."""
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    expect = playwright_sync.expect
    data_dir = tmp_path / "AssistantFinish"
    data_dir.mkdir()
    db = open_database(data_dir / DATABASE_FILENAME)
    title = "Prepare for Final Exam, Cells, Genes, and Evolution"
    task = create_task(db, title)
    app = Service(data_dir, free_port()).start()
    page = browser.new_page(viewport={"width": 1440, "height": 900})

    def is_done():
        return next(t["completed"] for t in http_json("GET", app.url + "/api/planning")[1]["tasks"] if t["id"] == task.id)

    try:
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=STATUS))
        for label, completed in (("Stop & save", False), ("Mark complete", True)):
            started = http_json("POST", app.url + "/api/timer/start", {"task_id": task.id, "duration_minutes": 25, "operation_id": str(uuid4())})
            assert started[0] < 300, started
            page.goto(app.url + "/#assistant")
            page.reload()
            page.get_by_label("Local model").select_option("fixture:local")
            page.get_by_label("Question", exact=True).fill("I just finish, end it")
            page.get_by_role("button", name="Ask", exact=True).click()
            card = page.get_by_role("article", name="Proposed change:")
            expect(card).to_contain_text(f'Did you finish "{title}"?')
            for scheme in ("light", "dark"):
                page.emulate_media(color_scheme=scheme)
                for width in (375, 640, 1440):
                    page.set_viewport_size({"width": width, "height": 900})
                    assert no_horizontal_overflow(page)
                    card.scroll_into_view_if_needed()
                    page.screenshot(path=str(evidence / f"assistant-finish-{scheme}-{width}.png"))
            page.emulate_media(color_scheme="light")
            assert not is_done()
            card.get_by_role("button", name=label, exact=True).click()
            expect(card.get_by_role("status")).to_contain_text("Task completed." if completed else "the task stays incomplete")
            assert http_json("GET", app.url + "/api/timer")[1]["active_session"] is None and is_done() is completed
    finally:
        page.close()
        app.stop()
