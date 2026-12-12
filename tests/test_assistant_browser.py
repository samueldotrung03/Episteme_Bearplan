"""Assistant rendering/retry/cancel in real Chrome; deterministic provider replies."""
import json

import pytest

from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

pytestmark = pytest.mark.e2e


def assert_assistant_layout(page) -> None:
    """Rail + chat pane: edge to edge across the page column (1080px since the Atelier frame,
    Dec 11; it filled the window before), a 280px rail above
    1024px (floating and hidden by default at 1024 and below), and a centered chat
    column capped at 72rem whose composer spans the column. Re-checked after a
    narrow-to-wide resize (G-14). The conversation header stays aligned with its column."""
    box = page.evaluate(
        """() => {
          const read = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
            return {left: r.left, right: r.right, top: r.top, width: r.width, shown: getComputedStyle(el).display !== "none"}; };
          const q = (s) => document.querySelector(s);
          return {
            section: read(q(".atelier-assistant")), rail: read(q(".assistant-rail")), pane: read(q(".assistant-pane")),
            column: read(q(".assistant-column")), composer: read(q(".atelier-assistant-composer")), head: read(q(".page-head")),
            page: read(q(".page")),
            chatHead: read(q(".assistant-pane-head")),
            toggle: read(q(".assistant-rail-toggle")),
            paneStyle: (() => { const s = getComputedStyle(q(".assistant-pane")); return {l: parseFloat(s.paddingLeft), r: parseFloat(s.paddingRight)}; })(),
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
            scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth,
          };
        }"""
    )
    assert box["section"] and box["column"] and box["composer"], box
    width = box["clientWidth"]
    assert abs(box["section"]["left"] - box["page"]["left"]) <= 1 and abs(box["section"]["right"] - box["page"]["right"]) <= 1, box
    assert box["page"]["width"] <= 1080 + 1 and abs(box["page"]["left"] - (width - box["page"]["width"]) / 2) <= 1, box
    if width > 1024:
        assert box["rail"]["shown"] and abs(box["rail"]["width"] - 280) <= 1 and abs(box["rail"]["left"] - box["section"]["left"]) <= 1, box
        assert not box["toggle"]["shown"], box
    else:
        assert not box["rail"]["shown"] and box["toggle"]["shown"], box
    inner = box["pane"]["width"] - box["paneStyle"]["l"] - box["paneStyle"]["r"]
    assert abs(box["column"]["width"] - min(72 * box["rem"], inner)) <= 1, box
    if box["chatHead"]["shown"]:
        assert abs(box["chatHead"]["left"] - box["column"]["left"]) <= 2, box
    left_gap = box["column"]["left"] - box["pane"]["left"]
    right_gap = box["pane"]["right"] - box["column"]["right"]
    assert abs(left_gap - right_gap) <= 2, box
    assert abs(box["composer"]["left"] - box["column"]["left"]) <= 1 and abs(box["composer"]["right"] - box["column"]["right"]) <= 1, box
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
        expect(page.get_by_text("Your chats will appear here.", exact=True)).to_be_visible()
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
        page.get_by_text("Sources used · 1", exact=True).click()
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
