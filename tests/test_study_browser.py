"""Manual Study S1 against a real local service and disposable data, no provider calls."""

from __future__ import annotations

import json
from uuid import UUID

import pytest

from backend.platform.paths import FRONTEND_DIST
from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, open_screen, playwright_sync

pytestmark = [pytest.mark.e2e, pytest.mark.skipif(not (FRONTEND_DIST / "index.html").is_file(), reason="frontend not built")]


@pytest.mark.parametrize("width,theme", [(390, "dark"), (1280, "light")])
def test_manual_study_round_trip_keeps_existing_work(browser, evidence, tmp_path, width, theme):
    expect = playwright_sync.expect
    data = tmp_path / "synthetic-study-data"
    port = free_port()
    service = Service(data, port).start()
    context = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=theme, reduced_motion="reduce")
    external, page_errors, study_requests = [], [], []

    def collect(request):
        if not request.url.startswith(service.url + "/"):
            external.append(request.url)
        elif "/api/study/" in request.url:
            study_requests.append((request.method, request.url))

    context.on("request", collect)
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(service.url + "/") else route.abort())
    try:
        assert http_json("POST", service.url + "/api/tasks", {"title": "Synthetic task must stay unchanged"})[0] == 201
        protected = ["/api/tasks", "/api/projects", "/api/sessions", "/api/streaks"]
        before = {path: http_json("GET", service.url + path) for path in protected}
        assert all(status == 200 for status, _ in before.values())

        page = context.new_page()
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.goto(service.url + "/#feed")
        assert not study_requests
        nav = page.get_by_role("navigation", name="Main navigation")
        region = page.get_by_role("region", name="Study", exact=True)
        if width <= 640:
            open_screen(page, "Study")
            expect(region.get_by_role("heading", name="Study", exact=True)).to_be_focused()
        else:
            nav.get_by_role("link", name="Projects", exact=True).focus()
            page.keyboard.press("ArrowRight")
            expect(nav.get_by_role("link", name="Study", exact=True)).to_be_focused()
            expect(region).to_be_visible()
            page.keyboard.press("ArrowRight")
            expect(nav.get_by_role("link", name="Stats", exact=True)).to_be_focused()
            expect(page.get_by_role("region", name="Statistics")).to_be_visible()
            page.keyboard.press("ArrowLeft")
            expect(nav.get_by_role("link", name="Study", exact=True)).to_be_focused()
        expect(region.get_by_role("heading", name="All caught up for now")).to_be_visible()
        assert page.url.endswith("/#study")
        current_label = "More" if width <= 640 else "Study"
        expect(nav.get_by_role("link", name=current_label, exact=True)).to_have_attribute("aria-current", "page")
        assert all(not url.endswith("/api/study/cards") for _, url in study_requests)

        region.get_by_role("radio", name="Cards", exact=True).click()
        question = region.get_by_label("Question", exact=False)
        answer = region.get_by_label("Answer", exact=False)
        prompt, reply = "What is active recall?", "Retrieve an idea from memory before checking."
        question.fill(prompt)
        answer.fill(reply)
        region.get_by_role("button", name="Create card", exact=True).click()
        expect(region.get_by_text("Card created. It is ready to review.")).to_be_visible()
        expect(region.get_by_role("heading", name=prompt)).to_be_visible()
        expect(question).to_have_value("")
        expect(question).to_be_focused()
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"study-library-{width}-{theme}.png", full_page=True)

        region.get_by_role("button", name=f"Edit card: {prompt}").click()
        expect(question).to_be_focused()
        prompt += " Give one example."
        question.fill(prompt)
        region.get_by_role("button", name="Save changes").click()
        expect(region.get_by_text("Card updated.")).to_be_visible()
        region.get_by_role("radio", name="Review", exact=True).click()
        expect(region.get_by_role("heading", name=prompt)).to_be_visible()
        expect(region.get_by_text(reply)).to_have_count(0)
        assert not any("/answer?" in url for _, url in study_requests)
        status, queue = http_json("GET", service.url + "/api/study/queue")
        assert status == 200 and queue["total_due"] == 1
        assert "back" not in queue["cards"][0]
        card_id, revision = queue["cards"][0]["id"], queue["cards"][0]["revision"]

        reveal = region.get_by_role("button", name="Reveal answer")
        reveal.focus()
        page.keyboard.press("Enter")
        expect(region.get_by_text(reply)).to_be_visible()
        expect(region.get_by_role("heading", name="Answer", exact=True)).to_be_focused()
        assert any(url.endswith(f"/{card_id}/answer?revision={revision}") for _, url in study_requests)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / f"study-revealed-{width}-{theme}.png", full_page=True)
        with page.expect_response(lambda response: response.url.endswith(f"/{card_id}/reviews") and response.request.method == "POST") as rated:
            region.get_by_role("button", name="Easy: I recalled it effortlessly").click()
        response = rated.value
        assert response.status == 201
        next_due = response.json()["review"]["next_due_at"]
        sent = json.loads(response.request.post_data)
        assert sent["expected_revision"] == revision and sent["rating"] == "easy"
        assert UUID(sent["operation_id"]).version == 4
        expect(region.get_by_text("Review saved. Next review:", exact=False)).to_be_visible()
        expect(region.get_by_role("heading", name="All caught up for now")).to_be_focused()

        region.get_by_role("radio", name="Cards", exact=True).click()
        region.get_by_role("button", name=f"Archive card: {prompt}").click()
        expect(region.get_by_text("Card archived. Its review history is kept.")).to_be_visible()
        expect(region.get_by_role("heading", name=prompt)).to_have_count(0)
        region.get_by_label("Show archived cards").check()
        region.get_by_role("button", name=f"Restore card: {prompt}").click()
        expect(region.get_by_text("Card restored.")).to_be_visible()
        assert all(http_json("GET", service.url + path) == state for path, state in before.items())

        assert service.stop() == 0
        service = Service(data, port).start()
        page.reload()
        expect(region.get_by_role("heading", name="All caught up for now")).to_be_visible()
        status, cards = http_json("GET", service.url + "/api/study/cards")
        assert status == 200 and len(cards["cards"]) == 1
        saved = cards["cards"][0]
        assert (saved["id"], saved["front"], saved["back"], saved["archived"], saved["due_at"]) == (card_id, prompt, reply, False, next_due)
        assert all(http_json("GET", service.url + path) == state for path, state in before.items())
        assert not external and not page_errors
    finally:
        context.close()
        service.kill()


def test_lost_study_create_response_replays_exactly_once_after_page_reload(browser, tmp_path):
    """Lose the first response after the real service commits; no mocked response or database."""
    expect = playwright_sync.expect
    service = Service(tmp_path / "synthetic-recovery-data", free_port()).start()
    context = browser.new_context(viewport={"width": 1000, "height": 820})
    creates = []

    def lose_first_response(route):
        if route.request.method != "POST":
            route.continue_()
            return
        creates.append(json.loads(route.request.post_data))
        if len(creates) == 1:
            real = route.fetch()
            assert real.status == 201
            route.abort("connectionreset")
        else:
            route.continue_()

    context.route(service.url + "/api/study/cards", lose_first_response)
    try:
        page = context.new_page()
        page.goto(service.url + "/#study")
        region = page.get_by_role("region", name="Study", exact=True)
        region.get_by_role("radio", name="Cards", exact=True).click()
        region.get_by_label("Question", exact=False).fill("One durable synthetic question")
        region.get_by_label("Answer", exact=False).fill("One answer")
        region.get_by_role("button", name="Create card", exact=True).click()
        expect(region.get_by_role("alert")).to_contain_text("The save could not be confirmed")
        page.reload()
        expect(region.get_by_role("alert")).to_contain_text("An earlier save has not been confirmed")
        assert len(creates) == 1
        region.get_by_role("button", name="Retry same save").click()
        expect(region.get_by_text("Card created. It is ready to review.")).to_be_visible()
        assert len(creates) == 2 and creates[0] == creates[1]
        status, cards = http_json("GET", service.url + "/api/study/cards")
        assert status == 200 and len(cards["cards"]) == 1
        assert cards["cards"][0]["front"] == "One durable synthetic question"
        assert page.evaluate("sessionStorage.getItem('bearplans.study.pending.v1')") is None
    finally:
        context.close()
        service.kill()


def test_archive_conflict_refreshes_the_saved_card_with_enlarged_text(browser, tmp_path):
    """Another window changes a card; at 390 px and 200% text every button still fits and the draft stays."""
    expect = playwright_sync.expect
    service = Service(tmp_path / "synthetic-conflict-data", free_port()).start()
    context = browser.new_context(viewport={"width": 390, "height": 900}, reduced_motion="reduce")
    try:
        status, card = http_json("POST", service.url + "/api/study/cards", {
            "front": "What does retrieval practice strengthen?", "back": "Recall", "operation_id": "00000000-0000-4000-8000-000000000081"})
        assert status == 201
        page = context.new_page()
        # Set in the HTML itself: enlarging after the first paint leaves some sizes behind.
        page.route(service.url + "/", lambda route: route.fulfill(
            response=(page_html := route.fetch()), body=page_html.text().replace("<html", "<html style='font-size:200%'", 1)))
        page.goto(service.url + "/#study")
        assert page.evaluate("getComputedStyle(document.documentElement).fontSize") == "32px"
        region = page.get_by_role("region", name="Study", exact=True)
        region.get_by_role("radio", name="Cards", exact=True).click()
        archive = region.get_by_role("button", name=f"Archive card: {card['front']}")
        expect(archive).to_be_visible()
        assert archive.evaluate("e => e.closest('li').querySelector('h4').getBoundingClientRect().width") > 200
        region.get_by_label("Question", exact=False).fill("Unsaved draft")
        changed = "What does retrieval practice really strengthen?"
        assert http_json("PATCH", service.url + f"/api/study/cards/{card['id']}", {
            "front": changed, "expected_revision": card["revision"], "operation_id": "00000000-0000-4000-8000-000000000082"})[0] == 200

        archive.click()
        refresh = region.get_by_role("button", name="Refresh cards", exact=True)
        expect(refresh).to_be_visible()
        assert no_horizontal_overflow(page)
        refresh.click()
        expect(region.get_by_role("heading", name=changed)).to_be_visible()
        expect(region.get_by_role("alert")).to_have_count(0)
        expect(region.get_by_label("Question", exact=False)).to_have_value("Unsaved draft")

        # The longest button, in the edit conflict box, wraps inside its box.
        region.get_by_role("button", name="Clear draft").click()
        region.get_by_role("button", name=f"Edit card: {changed}").click()
        assert http_json("PATCH", service.url + f"/api/study/cards/{card['id']}", {
            "back": "Memory", "expected_revision": card["revision"] + 1, "operation_id": "00000000-0000-4000-8000-000000000083"})[0] == 200
        region.get_by_role("button", name="Save changes").click()
        replace = region.get_by_role("button", name="Replace draft with saved card")
        expect(replace).to_be_visible()
        # The words, not scrollWidth: that also counts the button's wider, invisible touch area.
        assert replace.evaluate("""e => {
          const words = document.createRange(); words.selectNodeContents(e);
          const text = words.getBoundingClientRect(), box = e.getBoundingClientRect(), panel = e.parentElement.getBoundingClientRect();
          return text.left >= box.left && text.right <= box.right && box.right <= panel.right;
        }""")
        assert no_horizontal_overflow(page)
    finally:
        context.close()
        service.kill()
