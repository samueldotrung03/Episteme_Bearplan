"""Weekly planning journey in installed Chrome with disposable service/data."""

from datetime import date, timedelta
import re

from tests.conftest import Service, free_port, http_json
from tests.test_e2e_browser import browser, evidence, no_horizontal_overflow, playwright_sync

import pytest

pytestmark = pytest.mark.e2e


def display(day: date) -> str:
    return f"{day:%b} {day.day}, {day.year}"


def test_weekly_assignment_movement_completion_and_recovery(browser, evidence, tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")
    expect = playwright_sync.expect
    data_dir = tmp_path / "WeeklyJourney"
    port = free_port()
    service = Service(data_dir, port).start()
    try:
        _, parent = http_json("POST", service.url + "/api/tasks", {"title": "Homework", "notes": "Keep parent notes"})
        _, child = http_json("POST", service.url + "/api/tasks", {
            "title": "Draft proof", "parent_id": parent["id"], "deadline": "2099-11-20", "notes": "Keep proof notes", "estimate_minutes": 45,
        })
        _, other = http_json("POST", service.url + "/api/tasks", {"title": "Review proof", "parent_id": parent["id"]})
        _, backlog = http_json("POST", service.url + "/api/tasks", {"title": "Unscheduled reading"})
        _, initial = http_json("GET", service.url + "/api/planning")
        monday = date.fromisoformat(initial["week_start"])
        tuesday = monday + timedelta(days=1)
        friday = monday + timedelta(days=4)
        next_monday = monday + timedelta(days=7)
        page = browser.new_page(viewport={"width": 1600, "height": 1000}, locale="en-US")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(service.url + "/#plan")
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(page.get_by_role("region", name="Weekly plan")).to_be_visible()
        expect(page.get_by_text("America/Los_Angeles", exact=False)).to_be_visible()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        expect(page.get_by_label("Homework", exact=True)).to_be_disabled()
        parent_row = page.locator(".project-task-list > .project-task").filter(has=page.get_by_label("Homework", exact=True))
        expect(parent_row.get_by_text("Plan the subtasks below.", exact=True)).to_be_visible()
        child_row = page.locator(".steps-list > .project-task").filter(has=page.get_by_label("Draft proof", exact=True))
        child_row.get_by_text("Plan task", exact=True).click()
        assign = child_row.locator(".planning-form").first
        assign.get_by_label('Planned date for “Draft proof”').fill(monday.isoformat())
        assign.get_by_role("button", name="Add to day", exact=True).click()
        expect(page.locator(".wk-board .wk-task")).to_have_count(1)
        expect(child_row.get_by_text("Move or remove plan", exact=True)).to_be_visible()
        expect(child_row.get_by_role("button", name="Add to day", exact=True)).to_have_count(0)
        other_row = page.locator(".steps-list > .project-task").filter(has=page.get_by_label("Review proof", exact=True))
        other_row.get_by_text("Plan task", exact=True).click()
        other_assign = other_row.locator(".planning-form").first
        other_assign.get_by_label('Planned date for “Review proof”').fill(tuesday.isoformat())
        other_assign.get_by_role("button", name="Add to day", exact=True).click()
        expect(page.locator(".wk-board .wk-task")).to_have_count(2)
        # The referenced task is not copied; deadline and planned dates are distinct.
        _, state = http_json("GET", service.url + "/api/planning")
        assert len(state["tasks"]) == len(initial["tasks"]) == 4
        assert next(task for task in state["tasks"] if task["id"] == child["id"]) == child
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(page.locator(".wk-board").get_by_text("Due Nov 20, 2099")).to_be_visible()
        expect(page.locator(".wk-board").get_by_text("Inbox / Homework")).to_have_count(2)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "single-day-01-wide.png", full_page=True)

        # A stale tab cannot add another placement for the same task/date.
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        backlog_row = page.locator(".project-task-list > .project-task").filter(has=page.get_by_label("Unscheduled reading", exact=True))
        backlog_row.get_by_text("Plan task", exact=True).click()
        backlog_assign = backlog_row.locator(".planning-form").first
        backlog_assign.get_by_label('Planned date for “Unscheduled reading”').fill(next_monday.isoformat())
        _, existing = http_json("POST", service.url + "/api/placements", {"task_id": backlog["id"], "planned_date": next_monday.isoformat()})
        _, before_conflict = http_json("GET", service.url + "/api/planning")
        backlog_assign.get_by_role("button", name="Add to day", exact=True).click()
        expect(backlog_assign.get_by_role("alert")).to_contain_text(f"already planned for {next_monday.isoformat()}")
        expect(backlog_assign.get_by_label('Planned date for “Unscheduled reading”')).to_have_value(next_monday.isoformat())
        _, after_conflict = http_json("GET", service.url + "/api/planning")
        assert after_conflict == before_conflict
        page.screenshot(path=evidence / "single-day-02-conflict.png", full_page=True)
        http_json("DELETE", service.url + f"/api/placements/{existing['id']}")
        page.reload()

        # Each day is separate child work; the parent waits for both children.
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        boxes = page.locator(".wk-board").get_by_role("checkbox")
        boxes.first.click()
        expect(boxes.first).to_be_checked()
        expect(boxes.last).not_to_be_checked()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        expect(page.get_by_label("Homework", exact=True)).not_to_be_checked()
        expect(page.get_by_label("Draft proof", exact=True)).to_be_checked()
        expect(page.get_by_text("1 of 2 subtasks done", exact=True)).to_be_visible()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        boxes.last.click()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        expect(page.get_by_label("Homework", exact=True)).to_be_checked()
        expect(page.get_by_text("2 of 2 subtasks done", exact=True)).to_be_visible()

        # Move only one child's placement across weeks; the other stays unchanged.
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        monday_card = page.locator(".wk-board .wk-task").filter(has=page.get_by_role("checkbox", name=f"Draft proof, planned {display(monday)}", exact=True))
        monday_card.get_by_role("checkbox").click()
        expect(monday_card.get_by_role("checkbox")).not_to_be_checked()
        monday_card.get_by_text("Move or remove", exact=True).click()
        monday_card.get_by_label(f'Move “Draft proof” from {display(monday)} to').fill(next_monday.isoformat())
        monday_card.get_by_role("button", name="Move placement", exact=True).click()
        expect(page.locator(".wk-board .wk-task")).to_have_count(1)
        page.get_by_role("button", name="Next week", exact=True).click()
        # The previous week also has one checked card while navigation is in
        # flight. Wait for the destination before opening its date controls.
        expect(page.locator(f'.wk-day[aria-label$="{display(next_monday)}"]')).to_have_count(1)
        moved_card = page.locator(".wk-board .wk-task")
        expect(moved_card).to_have_count(1)
        expect(moved_card.get_by_role("checkbox")).not_to_be_checked()
        moved_card.get_by_text("Move or remove", exact=True).click()
        move_input = moved_card.get_by_label(f'Move “Draft proof” from {display(next_monday)} to')
        move_input.fill(tuesday.isoformat())
        moved_card.get_by_role("button", name="Move placement", exact=True).click()
        expect(page.locator(".wk-board .wk-task")).to_have_count(0)
        # Different tasks may share a date; moving never clones or completes work.
        _, after_move = http_json("GET", service.url + "/api/planning")
        assert len(after_move["placements"]) == 2
        assert all(p["planned_date"] == tuesday.isoformat() for p in after_move["placements"])
        assert len({p["task_id"] for p in after_move["placements"]}) == 2
        page.get_by_role("button", name="Previous week", exact=True).click()
        moved_card = page.locator(".wk-board .wk-task").filter(has=page.get_by_role("checkbox", name=f"Draft proof, planned {display(tuesday)}", exact=True))
        expect(moved_card.get_by_role("checkbox")).not_to_be_checked()
        moved_card.get_by_text("Move or remove", exact=True).click()
        moved_card.get_by_role("button", name="Remove from plan", exact=True).click()
        expect(page.locator(".wk-board .wk-task")).to_have_count(1)
        _, after_remove = http_json("GET", service.url + "/api/planning")
        assert len(after_remove["placements"]) == 1
        assert after_remove["placements"][0]["planned_date"] == tuesday.isoformat()
        assert len(after_remove["tasks"]) == 4
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        page.get_by_label("Draft proof", exact=True).click()
        expect(page.get_by_label("Draft proof", exact=True)).to_be_checked()
        _, after_remove = http_json("GET", service.url + "/api/planning")

        # Persist across an actual process restart, then inspect selected-day laptop layout.
        assert service.stop() == 0
        service = Service(data_dir, port).start()
        _, after_restart = http_json("GET", service.url + "/api/planning")
        assert after_restart == after_remove
        page.set_viewport_size({"width": 1024, "height": 900})
        page.reload()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(page.get_by_role("region", name="Weekly plan")).to_have_attribute("data-days", "5")
        tuesday_button = page.locator(".wk-board button.wk-day-label").filter(has_text=re.compile(r"^Tue\b"))
        # A late-week Today selection centres the five-day span on Wed–Sun.
        # Reach Tuesday through the same Earlier control a person uses, rather
        # than attempting to click the deliberately hidden column.
        for _ in range(2):
            if tuesday_button.is_visible():
                break
            earlier = page.get_by_role("button", name="Earlier days", exact=True)
            expect(earlier).to_be_enabled()
            earlier.click()
        expect(tuesday_button).to_be_visible()
        tuesday_button.click()
        expect(page.locator(".wk-board .wk-task:visible")).to_have_count(1)
        expect(page.locator(".wk-board .wk-day:visible")).to_have_count(5)  # 1024px: five days around the selected one
        expect(page.locator(".wk-board .wk-day.is-selected")).to_have_count(1)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "single-day-03-laptop.png", full_page=True)
        page.get_by_role("button", name="Previous week", exact=True).click()
        page.get_by_role("button", name="This week", exact=True).click()
        expect(page.locator(f'.wk-day[aria-label$="{display(monday)}"]')).to_have_count(1)
        expect(page.locator(".wk-board .wk-day.is-today")).to_have_class(re.compile(r"\bis-selected\b"))

        # A stopped service must retain the intended date; retry succeeds after restart.
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Projects", exact=True).click()
        child_row = page.locator(".steps-list > .project-task").filter(has=page.get_by_label("Draft proof", exact=True))
        child_row.get_by_label("Draft proof", exact=True).click()
        expect(child_row.get_by_label("Draft proof", exact=True)).not_to_be_checked()
        child_row.get_by_text("Plan task", exact=True).click()
        assign = child_row.locator(".planning-form").first
        assign.get_by_label('Planned date for “Draft proof”').fill(friday.isoformat())
        service.kill()
        assign.get_by_role("button", name="Add to day", exact=True).click()
        expect(assign.get_by_role("alert")).to_contain_text("Cannot reach the BearPlans service")
        expect(assign.get_by_label('Planned date for “Draft proof”')).to_have_value(friday.isoformat())
        page.screenshot(path=evidence / "single-day-04-save-error.png", full_page=True)
        service = Service(data_dir, port).start()
        assign.get_by_role("button", name="Add to day", exact=True).click()
        expect(child_row.locator(".placement-list > li")).to_have_count(1)
        expect(child_row.get_by_role("button", name="Add to day", exact=True)).to_have_count(0)
        child_row.get_by_label("Draft proof", exact=True).click()
        expect(child_row.get_by_label("Draft proof", exact=True)).to_be_checked()
        _, result = http_json("GET", service.url + "/api/planning")
        assert len(result["placements"]) == 2
        assert len(result["tasks"]) == 4
        final_child = next(task for task in result["tasks"] if task["id"] == child["id"])
        assert final_child["deadline"] == child["deadline"]
        assert final_child["notes"] == child["notes"]
        assert final_child["project_id"] == child["project_id"]
        assert final_child["completed"] is True
        expect(page.get_by_label("Unscheduled reading", exact=True)).to_be_visible()
        page.set_viewport_size({"width": 375, "height": 850})
        page.reload()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        page.get_by_role("tablist", name="Selected day").get_by_role("tab", name=re.compile("Tue")).click()
        assert no_horizontal_overflow(page)
        expect(page.locator(".wk-board .wk-task:visible")).to_have_count(1)
        page.screenshot(path=evidence / "single-day-05-narrow.png", full_page=True)
        page.set_viewport_size({"width": 1600, "height": 1000})
        page.emulate_media(color_scheme="dark")
        page.reload()
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        expect(page.locator(".wk-board .wk-task:visible")).to_have_count(2)
        assert no_horizontal_overflow(page)
        page.screenshot(path=evidence / "single-day-06-dark-wide.png", full_page=True)
        assert errors == []
    finally:
        service.kill()


def test_within_day_keyboard_order_preserves_start_time(browser, tmp_path):
    expect = playwright_sync.expect
    service = Service(tmp_path / "WeekOrder", free_port()).start()
    page = browser.new_page(viewport={"width": 1440, "height": 1000}, locale="en-US")
    try:
        _, first = http_json("POST", service.url + "/api/tasks", {"title": "Morning reading"})
        _, second = http_json("POST", service.url + "/api/tasks", {"title": "Afternoon reading"})
        _, initial = http_json("GET", service.url + "/api/planning")
        monday = date.fromisoformat(initial["week_start"])
        tuesday = monday + timedelta(days=1)
        _, morning = http_json("POST", service.url + "/api/placements", {"task_id": first["id"], "planned_date": monday.isoformat()})
        _, afternoon = http_json("POST", service.url + "/api/placements", {"task_id": second["id"], "planned_date": monday.isoformat()})
        assert http_json("PUT", service.url + f"/api/placements/{morning['id']}/time", {"start_time": "09:15"})[0] == 200
        assert http_json("PUT", service.url + f"/api/placements/{afternoon['id']}/time", {"start_time": "14:30"})[0] == 200
        page.goto(service.url + "/#plan")
        page.get_by_role("navigation", name="Main navigation").get_by_role("link", name="Plan", exact=True).click()
        page.get_by_role("navigation", name="Plan views").get_by_role("radio", name="Week", exact=True).click()
        for width in (640, 800, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            assert no_horizontal_overflow(page)
        page.set_viewport_size({"width": 1440, "height": 1000})
        shown = f"{monday:%b} {monday.day}, {monday.year}"
        page.get_by_role("button", name=f"Move “Morning reading” later on {shown}", exact=True).click()
        expect(page.get_by_role("button", name=f"Move “Morning reading” earlier on {shown}", exact=True)).to_be_enabled()
        ordered = {item["id"]: item for item in http_json("GET", service.url + "/api/planning")[1]["placements"]}
        assert ordered[morning["id"]]["position"] == 1 and ordered[morning["id"]]["start_time"] == "09:15"
        assert ordered[afternoon["id"]]["position"] == 0 and ordered[afternoon["id"]]["start_time"] == "14:30"
        column = page.get_by_role("region", name=f"{monday:%A}, {shown}", exact=True)
        card = column.locator(".wk-task").filter(has_text="Morning reading")
        card.get_by_text("Move or remove", exact=True).click()
        date_input = card.get_by_label(f"Move “Morning reading” from {shown} to")
        date_input.fill(tuesday.isoformat())
        move_button = card.get_by_role("button", name="Move placement", exact=True)
        date_input.focus()
        for _ in range(4):
            page.keyboard.press("Tab")
            if move_button.evaluate("element => element === document.activeElement"):
                break
        expect(move_button).to_be_focused()
        page.keyboard.press("Enter")
        tuesday_label = f"{tuesday:%b} {tuesday.day}, {tuesday.year}"
        expect(page.get_by_role("img", name=f"Move “Morning reading” from {tuesday_label}", exact=True)).to_be_visible()
        moved = {item["id"]: item for item in http_json("GET", service.url + "/api/planning")[1]["placements"]}
        assert moved[morning["id"]]["planned_date"] == tuesday.isoformat()
        assert moved[morning["id"]]["start_time"] == "09:15"
        assert moved[afternoon["id"]]["planned_date"] == monday.isoformat()
        assert moved[afternoon["id"]]["start_time"] == "14:30"
    finally:
        page.close()
        service.kill()
