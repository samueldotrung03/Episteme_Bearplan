"""Assistant rendering/retry/cancel in real Chrome; deterministic provider replies."""
import json
from uuid import uuid4

import pytest

from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = pytest.mark.e2e


def assert_assistant_layout(page) -> None:
    """Page head, then rail + chat inside the 1080px page column (Atelier frame): a 240px rail
    above 900px (hidden behind the Chats button at 900px and below), and a composer that spans
    the chat column. Re-checked after a narrow-to-wide resize (G-14)."""
    box = page.evaluate(
        """() => {
          const read = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
            return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, shown: getComputedStyle(el).display !== "none"}; };
          const q = (s) => document.querySelector(s);
          return {
            section: read(q(".ask-screen")), rail: read(q(".ask-rail")), main: read(q(".ask-main")),
            panel: read(q(".ask-panel")), composer: read(q(".ask-form")), head: read(q(".ask-head")),
            page: read(q(".page")), toggle: read(q(".ask-rail-toggle")),
            title: q(".ask-title") ? parseFloat(getComputedStyle(q(".ask-title")).fontSize) : null,
            pageScrolls: document.documentElement.scrollHeight - innerHeight, height: innerHeight,
            scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
          };
        }"""
    )
    assert box["section"] and box["main"] and box["composer"] and box["panel"], box
    width = box["clientWidth"]
    assert box["page"]["width"] <= 1080 + 1 and abs(box["page"]["left"] - (width - box["page"]["width"]) / 2) <= 1, box
    assert box["section"]["left"] >= box["page"]["left"] - 1 and box["section"]["right"] <= box["page"]["right"] + 1, box
    assert box["title"] == (30 if width <= 640 else 40), box
    if width > 900:
        assert box["rail"]["shown"] and abs(box["rail"]["width"] - 240) <= 1, box
        assert not box["toggle"]["shown"], box
    else:
        assert not box["rail"]["shown"] and box["toggle"]["shown"], box
    assert abs(box["composer"]["left"] - box["main"]["left"]) <= 1 and abs(box["composer"]["right"] - box["main"]["right"]) <= 1, box
    assert abs(box["panel"]["left"] - box["main"]["left"]) <= 1 and abs(box["panel"]["right"] - box["main"]["right"]) <= 1, box
    # The screen fills the window: the question box is at the bottom and only the panels scroll.
    assert box["pageScrolls"] <= 1 and box["panel"]["bottom"] < box["composer"]["top"], box
    assert box["height"] - 125 <= box["composer"]["bottom"] <= box["height"], box
    assert box["scrollWidth"] <= width + 1, box


def test_assistant_sources_keyboard_narrow_failure_and_cancel(browser, evidence, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "AssistantBrowser", free_port()).start()
    status = {"available": True, "read_only": True, "prompt_version": "readonly-v1",
              "models": [{"name": "fixture:local", "digest": "fixture", "details": {}}]}
    source = {"tool": "get_day_plan", "arguments": {}, "data": {"today": "2026-11-01", "timezone": "America/Los_Angeles",
        "start_date": "2026-11-01", "end_date": "2026-11-01", "unique_leaf_total": 1, "completed_leaf_total": 0,
        "items": [{"task_id": "fixture-task", "title": "Draft proof", "project_name": "Seminar", "deadline": "2026-11-20", "completed": False}]}}
    reply = {"answer": "Draft proof is planned today.", "model": "fixture:local", "elapsed_seconds": 0.1, "rounds": 2,
             "read_only": True, "sources": [source]}
    try:
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=status))
        page.route("**/api/assistant/chat", lambda route: route.fulfill(json=reply))
        page.goto(service.url + "/#assistant")
        expect(page.get_by_role("complementary", name="Chats")).to_be_visible()
        expect(page.get_by_text("your chats will appear here", exact=True)).to_be_visible()
        page.get_by_label("Local model").select_option("fixture:local")
        page.get_by_label("Question", exact=True).fill("What is planned today?")
        page.get_by_role("button", name="Ask", exact=True).focus()
        page.keyboard.press("Enter")
        expect(page.get_by_text("Draft proof is planned today.", exact=True)).to_be_visible()
        rail = page.get_by_role("complementary", name="Chats")
        expect(rail.get_by_role("button", name="What is planned today?", exact=True)).to_have_attribute("aria-current", "true")
        rail.get_by_role("button", name="Rename chat What is planned today?", exact=True).click()
        field = rail.get_by_label("Name for chat What is planned today?")
        expect(field).to_be_focused()
        field.fill("Seminar plan")
        page.keyboard.press("Enter")
        expect(rail.get_by_role("button", name="Seminar plan", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Seminar plan", exact=True)).to_be_visible()
        expect(page.get_by_text("Draft proof is planned today.", exact=True)).to_be_visible()
        page.get_by_text("1 record used", exact=True).click()
        expect(page.get_by_text("Incomplete · Due 2026-11-20", exact=True)).to_be_visible()
        no_horizontal_overflow(page)
        page.screenshot(path=str(evidence / "assistant-01-wide.png"), full_page=True)
        assert_assistant_layout(page)
        # G-14: narrow the answered page, then widen. The column stays centered in the pane.
        page.set_viewport_size({"width": 600, "height": 900})
        assert_assistant_layout(page)
        page.set_viewport_size({"width": 640, "height": 900})
        assert_assistant_layout(page)
        page.set_viewport_size({"width": 1440, "height": 1000})
        assert_assistant_layout(page)
        page.screenshot(path=str(evidence / "assistant-04-wide-after-narrow.png"), full_page=True)
        for scheme in ("light", "dark"):
            page.emulate_media(color_scheme=scheme)
            for width in (640, 800, 1440):
                page.set_viewport_size({"width": width, "height": 900})
                assert_assistant_layout(page)
                page.screenshot(path=str(evidence / f"assistant-{width}-{scheme}.png"), full_page=True)
        page.emulate_media(color_scheme="light")
        page.set_viewport_size({"width": 375, "height": 850})
        no_horizontal_overflow(page)
        expect(page.get_by_role("link", name="Track", exact=True)).to_be_visible()
        page.screenshot(path=str(evidence / "assistant-02-narrow.png"), full_page=True)
        page.unroute("**/api/assistant/chat")
        page.route("**/api/assistant/chat", lambda route: route.fulfill(status=503, json={"error": {"message": "Ollama is unavailable. Refresh models."}}))
        page.get_by_label("Question", exact=True).fill("What is planned today?")
        page.get_by_role("button", name="Ask", exact=True).click()
        expect(page.get_by_role("alert")).to_contain_text("Ollama is unavailable")
        expect(page.get_by_label("Question", exact=True)).to_have_value("What is planned today?")
        page.screenshot(path=str(evidence / "assistant-03-error.png"), full_page=True)
        page.unroute("**/api/assistant/chat")
        pending = []
        page.route("**/api/assistant/chat", lambda route: pending.append(route))
        page.get_by_role("button", name="Ask", exact=True).click()
        expect(page.get_by_role("button", name="Stop answering")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("button", name="Ask", exact=True)).to_be_enabled()
        for route in pending:
            try: route.abort()
            except playwright_sync.Error: pass
        page.get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        expect(page.get_by_role("heading", name="Projects", exact=True)).to_be_visible()
        _, plan = http_json("GET", service.url + "/api/planning")
        assert plan["tasks"] == []  # Provider display fixtures did not create tasks.
        page.close()
    finally:
        service.stop()


def assert_on_top(control) -> None:
    """The control's middle is on screen and nothing, such as the pinned tabs, covers it."""
    assert control.evaluate("""(el) => { const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return Boolean(top) && el.contains(top); }""")


def test_short_window_keeps_the_conversation_and_question_box_in_reach(browser, evidence, tmp_path):
    """The Mac app's least window (640 x 560) with a timer running."""
    expect = playwright_sync.expect
    service = Service(tmp_path / "AssistantShort", free_port()).start()
    status = {"available": True, "read_only": False, "prompt_version": "fixture",
              "models": [{"name": "fixture:local", "digest": "fixture", "details": {}}]}
    summary = 'Rename "Essay" to "Essay draft"'
    reply = {"answer": "Here is the change you asked for.", "model": "fixture:local", "elapsed_seconds": 0.1, "rounds": 1,
             "read_only": False, "sources": [], "proposals": [{"kind": "update_task", "arguments": {}, "summary": summary,
                 "undoable": True, "expected": {"tasks": {}, "session_id": None, "session_revision": None}, "preview": {}}]}

    def apply(route):
        route.fulfill(json={"operation_id": route.request.post_data_json["operation_id"], "kind": "update_task", "summary": summary,
                            "applied_at": "2026-11-01T10:00:00Z", "undoable": True, "replayed": False})

    try:
        _, task = http_json("POST", service.url + "/api/tasks", {"title": "Essay"})
        assert http_json("POST", service.url + "/api/timer/start", {
            "task_id": task["id"], "duration_minutes": 10, "operation_id": str(uuid4())})[0] < 300
        page = browser.new_page(viewport={"width": 640, "height": 560})
        page.route("**/api/assistant/status", lambda route: route.fulfill(json=status))
        page.route("**/api/assistant/chat", lambda route: route.fulfill(json=reply))
        page.route("**/api/assistant/actions/apply", apply)
        page.route("**/api/assistant/actions/*/undo", lambda route: route.fulfill(json={"operation_id": "undo",
            "action_operation_id": "action", "undone_at": "2026-11-01T10:01:00Z", "summary": summary, "replayed": False}))
        page.goto(service.url + "/#assistant")
        expect(page.get_by_role("complementary", name="Active countdown")).to_be_visible()
        page.get_by_label("Local model").select_option("fixture:local")
        question = page.get_by_label("Question", exact=True)
        question.fill("Rename the essay")
        page.get_by_role("button", name="Ask", exact=True).click()
        card = page.get_by_role("article", name=f"Proposed change: {summary}")
        card.get_by_role("button", name="Apply", exact=True).click()
        expect(card.get_by_role("status")).to_contain_text("Applied.")

        # The chats list opens above the conversation; a long question still fits below it.
        page.get_by_role("button", name="Show chats", exact=True).click()
        question.fill("\n".join(f"Line {line} of a long question" for line in range(12)))
        page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
        assert_on_top(page.get_by_role("button", name="Ask", exact=True))
        assert_on_top(question)
        page.screenshot(path=str(evidence / "assistant-short-chats-open.png"))
        question.fill("")
        page.get_by_role("button", name="Hide chats", exact=True).click()

        # The model stops while another tab is open.
        page.unroute("**/api/assistant/status")
        page.route("**/api/assistant/status", lambda route: route.fulfill(status=503, json={"error": {"code": "ollama_unavailable",
            "message": "Ollama is unavailable. Open Ollama, then refresh models. Plan, Track and Stats remain available."}}))
        page.evaluate("location.hash = '#plan'")
        expect(question).to_be_hidden()
        page.evaluate("location.hash = '#assistant'")
        expect(page.get_by_role("alert")).to_contain_text("Ollama is unavailable")
        assert_assistant_layout(page)
        assert page.get_by_role("region", name="Conversation").bounding_box()["height"] >= 150
        undo = card.get_by_role("button", name="Undo", exact=True)
        undo.scroll_into_view_if_needed()
        assert_on_top(undo)
        page.screenshot(path=str(evidence / "assistant-short-offline.png"))
        undo.click()
        expect(card.get_by_role("status")).to_contain_text("Undone.")
        page.close()
    finally:
        service.stop()
