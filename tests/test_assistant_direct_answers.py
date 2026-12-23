"""Direct answers to realistic questions; each case was answered wrongly by the real model."""
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from backend.domain.assistant_answers import answer
from backend.domain.assistant_tools import read_tool
from backend.domain.planning import create_placement
from backend.domain.projects import create_project
from backend.domain.tasks import create_task, set_task_completion
from backend.domain.timer import ClockSample, TimerService

NOW = datetime(2026, 12, 22, 20, tzinfo=UTC)  # Tuesday noon in California.


class FakeClock:
    def __init__(self, wall=NOW):
        self.wall, self.ns = wall, 0

    def sample(self):
        return ClockSample(self.wall, self.ns, self.ns)

    def advance(self, seconds):
        self.wall += timedelta(seconds=seconds)
        self.ns += seconds * 1_000_000_000


@pytest.fixture(autouse=True)
def california(monkeypatch):
    monkeypatch.setenv("BEARPLANS_TIMEZONE", "America/Los_Angeles")


@pytest.fixture
def ask(db):
    def run(topic, message, **details):
        found = answer(db, topic, message, now=NOW, **details)
        if found is not None:
            assert "microsecond" not in found.answer
        return found.answer if found else None
    return run


@pytest.fixture
def tasks(db):
    school = create_project(db, "School")
    made = {
        "report": create_task(db, "Lab report", project_id=school.id, deadline="2026-12-25"),
        "late": create_task(db, "Problem set", project_id=school.id, deadline="2026-12-20"),
        "today": create_task(db, "Reading response", deadline="2026-12-22"),
        "essay": create_task(db, "Essay"),
    }
    made["outline"] = create_task(db, "Outline", parent_id=made["essay"].id)
    made["draft"] = create_task(db, "Draft", parent_id=made["essay"].id)
    return made


def work(db, task, seconds, wall=NOW):
    clock = FakeClock(wall)
    timer = TimerService(db, clock)
    session = timer.start(task.id, 25, str(uuid4())).active_session
    for _ in range(seconds // 5):
        clock.advance(5)
        timer.get()
    timer.control(session.id, "finish")


def complete(db, task, instant):
    set_task_completion(db, task.id, True)
    with db.write() as conn:
        conn.execute("UPDATE tasks SET completed_at = ? WHERE id = ?", (instant, task.id))


def test_overdue_lists_only_work_due_before_today(db, ask, tasks):
    text = ask("tasks", "what's overdue")
    assert text.startswith("1 overdue task") and "Problem set" in text
    assert "Lab report" not in text and "Reading response" not in text
    set_task_completion(db, tasks["late"].id, True)
    assert ask("tasks", "is anything overdue?").startswith("Nothing is overdue")
    assert ask("tasks", "what's not overdue") is None


def test_a_deadline_question_answers_for_that_task(db, ask, tasks):
    text = ask("tasks", "when is the lab report due")
    assert text == "“Lab report” (School) is due Fri 2026-12-25."
    assert "is overdue" in ask("tasks", "is the problem set overdue?")
    assert "has no deadline" in ask("tasks", "what is the deadline for the essay?")
    assert ask("time", "when is lab reprot due").startswith("I found no task called “lab reprot”. The closest title is “Lab report”.")
    assert "No current task matches “chemistry quiz”" in ask("tasks", "when is chemistry quiz due")
    create_task(db, "Lab report appendix", deadline="2026-12-28")
    several = ask("tasks", "when is the lab due")
    assert "2026-12-25" in several and "2026-12-28" in several
    assert ask("tasks", "when is it due") is None


def test_due_on_a_day_uses_that_exact_date(ask, tasks):
    today = ask("tasks", "what's due today")
    assert "Reading response" in today and "Lab report" not in today and "Problem set" not in today
    assert "nothing incomplete is due" in ask("tasks", "do I have anything due tomorrow")
    friday = ask("plan", "do I have anything due friday?")
    assert friday.startswith("Fri 2026-12-25: 1 incomplete task due") and "Lab report" in friday
    by_friday = ask("tasks", "what is due by friday")
    assert all(title in by_friday for title in ("Problem set", "Reading response", "Lab report"))
    assert ask("tasks", "what is due before friday") is None
    assert "Saturday" in ask("tasks", "anything due this weekend?")


def test_time_left_comes_from_the_countdown(db, ask, tasks):
    clock = FakeClock()
    timer = TimerService(db, clock)
    assert ask("time", "how much time is left?", timer=timer).startswith("No countdown is running")
    assert ask("time", "how much time is left?") is None
    timer.start(tasks["report"].id, 25, str(uuid4()))
    clock.advance(5)
    assert ask("time", "how much time is left?", timer=timer) == "24 min 55 s left on “Lab report” (25 min countdown, running)."
    assert ask("time", "how much time left on the essay?", timer=timer).startswith("The current countdown is not for")
    assert ask("time", "how much time do I have left today?", timer=timer) is None
    session = timer.get().active_session
    timer.control(session.id, "pause", expected_revision=session.revision, operation_id=str(uuid4()))
    assert "is paused with 24 min 55 s left" in ask("time", "how long is left on the timer", timer=timer)


def test_an_interrupted_countdown_is_not_called_running(db, ask, tasks):
    clock = FakeClock()
    TimerService(db, clock).start(tasks["report"].id, 25, str(uuid4()))
    restarted = TimerService(db, clock)
    text = ask("time", "how much time is left?", timer=restarted)
    assert "needs your review" in text and "not running" in text


def test_time_spent_on_one_task(db, ask, tasks):
    work(db, tasks["report"], 60)
    work(db, tasks["outline"], 60)
    work(db, tasks["draft"], 30)
    assert ask("tasks", "how much time did I spend on lab report") == \
        "“Lab report”: 1 min of saved active time across 1 saved session."
    parent = ask("time", "how long have I worked on the essay so far?")
    assert "1 min 30 s" in parent and "2 saved sessions, including its subtasks" in parent
    assert "no saved time" in ask("time", "how much time did I spend on the problem set?")
    assert "The closest title is “Lab report”" in ask("time", "how much time did I spend on lab reprot?")
    assert "all-time total" in ask("time", "how much time did I spend on lab report yesterday?")
    assert ask("time", "how much time did I spend on it?") is None
    assert ask("time", "how much time did I spend on School?") is None


def test_time_on_a_day(db, ask, tasks):
    work(db, tasks["report"], 60)
    work(db, tasks["report"], 120, NOW - timedelta(days=4))
    assert ask("time", "how long did I work today").startswith("Today (Tue 2026-12-22): 1 min of saved active time.")
    assert ask("time", "how long did I work yesterday?") == "Yesterday (Mon 2026-12-21): no saved time."
    assert ask("time", "how long did I work on friday?") == "Fri 2026-12-18: 2 min of saved active time."
    assert ask("time", "how long did I work this week?") == (
        "This week (Mon 2026-12-21 – Sun 2026-12-27): 1 min of saved active time. A countdown counts here only after it is saved.")
    assert ask("time", "how long have I worked last week") == "Last week (Mon 2026-12-14 – Sun 2026-12-20): 2 min of saved active time."
    assert ask("time", "how long did I work this week in School") is None
    assert ask("time", "how long did I work this month?") is None


def test_availability_shows_that_day_and_never_claims_free(db, ask, tasks):
    create_placement(db, tasks["report"].id, "2026-12-25")
    create_placement(db, tasks["today"].id, "2026-12-22")
    text = ask("plan", "am I free friday afternoon")
    assert text.startswith("Fri 2026-12-25") and "Lab report" in text and "Reading response" not in text
    assert "did not check your calendar" in text and "you are free" not in text
    assert "did not check your calendar" in ask(None, "am I free tomorrow?")


def test_a_stated_day_is_never_replaced_by_today(db, ask, tasks):
    create_placement(db, tasks["report"].id, "2026-12-25")
    create_placement(db, tasks["today"].id, "2026-12-22")
    for message in ("what is the plan in 3 days", "friday", "what's planned friday?"):
        assert ask("plan", message).startswith("Fri 2026-12-25") and "Lab report" in ask("plan", message)
    assert ask("plan", "what about tomorrow").startswith("Wed 2026-12-23: nothing is planned")
    assert ask("plan", "what about tomorrow", day_words="today").startswith("Wed 2026-12-23")
    assert ask("plan", "what's planned this weekend") == "Do you mean Saturday, December 26, or Sunday, December 27?"
    assert ask("plan", "what's on 1/5?").startswith("Do you mean Tuesday, January 5, 2027")
    assert ask("plan", "what was planned friday").startswith("Do you mean Fri 2026-12-18 or Fri 2026-12-25?")
    assert ask("plan", "what is planned today and tomorrow") is None
    assert ask("plan", "friday next week").startswith("Fri 2027-01-01")
    assert ask("plan", "what is planned today").startswith("Today (Tue 2026-12-22)")
    assert ask("tasks", "what tasks do I have on friday").startswith("Fri 2026-12-25: 1 planned item")


def test_finished_tasks_are_completions_in_that_period(db, ask, tasks):
    create_placement(db, tasks["report"].id, "2026-12-22")
    # 07:30 UTC on the 22nd is still the 21st in California.
    complete(db, tasks["late"], "2026-12-22T07:30:00.000000Z")
    complete(db, tasks["today"], "2026-12-22T18:00:00.000000Z")
    complete(db, tasks["outline"], "2026-12-18T18:00:00.000000Z")
    week = ask("plan", "how many tasks did I finish this week")
    assert week.startswith("You completed 2 tasks this week (Mon 2026-12-21 – Sun 2026-12-27):")
    assert "Problem set" in week and "Outline" not in week and "Lab report" not in week
    assert ask("tasks", "what did I finish today?").startswith("You completed 1 task today")
    yesterday = ask("tasks", "how many tasks did I complete yesterday")
    assert "1 task yesterday (Mon 2026-12-21)" in yesterday and "Problem set" in yesterday
    assert ask("tasks", "how many tasks did I finish last week in School").startswith("You completed no tasks last week")
    assert ask("tasks", "did I finish the lab report yesterday") is None
    assert ask("tasks", "which tasks have I completed?").startswith("3 complete tasks")


def test_whats_next_names_the_first_incomplete_item(db, ask, tasks):
    assert ask("plan", "what's next").startswith("Nothing is planned today")
    for name in ("today", "report", "late"):
        create_placement(db, tasks[name].id, "2026-12-22")
    set_task_completion(db, tasks["today"].id, True)
    text = ask("plan", "What’s next?")
    assert text.startswith("Next today (Tue 2026-12-22): “Lab report”") and "Reading response" not in text
    assert text.index("Lab report") < text.index("Problem set")
    for name in ("report", "late"):
        set_task_completion(db, tasks[name].id, True)
    assert "is complete" in ask("plan", "what's next")


def test_time_summary_has_readable_time_beside_exact_numbers(db, tasks):
    work(db, tasks["report"], 60)
    data = read_tool(db, "get_time_summary", {}, now=NOW)
    assert data["active_microseconds"] == 60_000_000 and data["active_time"] == "1 min"
    assert data["days"][0]["active_microseconds"] == 60_000_000 and data["days"][0]["active_time"] == "1 min"


@pytest.mark.parametrize("message", ["what's my longest session", "what is my shortest session?", "what's my average session length",
                                     "how long was my most recent session", "how long was my last session"])
def test_single_sessions_and_averages_are_never_invented(db, ask, tasks, message):
    work(db, tasks["report"], 60)
    text = ask("time", message)
    assert "per day and per task" in text and "Stats" in text and "1 min" not in text


def test_streak_questions_point_to_stats(ask):
    for topic in ("time", "tasks", None):
        assert ask(topic, "what's my streak") == "I can't read your streak from chat. Open Stats to see it."


def test_when_am_i_free_shows_the_plan_for_that_day(db, ask, tasks):
    create_placement(db, tasks["report"].id, "2026-12-23")
    create_placement(db, tasks["today"].id, "2026-12-22")
    for message in ("when am I free tomorrow", "how busy is tomorrow?", "do I have time available tomorrow"):
        text = ask("time", message)
        assert text.startswith("Wed 2026-12-23") and "Lab report" in text and "did not check your calendar" in text, message
    assert ask("plan", "when am I free").startswith("Today (Tue 2026-12-22)")
    assert "Which one do you mean?" in ask("plan", "when am I free next month")


def test_is_a_task_done_is_read_from_the_task(db, ask, tasks):
    set_task_completion(db, tasks["outline"].id, True)
    assert ask("tasks", "is the essay done") == "“Essay” (Inbox) is not complete: 1 of 2 subtasks complete."
    assert ask("plan", "did I finish the outline?") == "“Outline” (Inbox / Essay) is complete."
    create_task(db, "Essay", project_id=tasks["report"].project_id)
    both = ask("tasks", "is the essay done")
    assert both.count("“Essay”") == 2 and "(School) is not complete" in both
    assert "The closest title is “Lab report”" in ask("tasks", "is lab reprot finished")
    assert ask("tasks", "is it done") is None


@pytest.fixture
def scoped(db):
    writing, history, biology = (create_project(db, name) for name in ("Writing", "History", "Biology"))
    made = {"essay": create_task(db, "Essay", project_id=writing.id)}
    made["draft"] = create_task(db, "Draft", parent_id=made["essay"].id)
    made["groceries"] = create_task(db, "Groceries")
    made["cards"] = create_task(db, "Biology flashcards", project_id=biology.id, deadline="2026-12-24")
    made["reading"] = create_task(db, "Reading", project_id=history.id, deadline="2026-12-22")
    made["lab"] = create_task(db, "Late lab", project_id=biology.id, deadline="2026-12-20")
    made["notes"] = create_task(db, "Notes", project_id=history.id)
    create_placement(db, made["draft"].id, "2026-12-22")
    create_placement(db, made["notes"].id, "2026-12-22")
    complete(db, made["notes"], "2026-12-21T20:00:00.000000Z")
    return made


def test_negated_questions_list_the_other_tasks(ask, scoped):
    undated = ask("tasks", "which tasks have no deadline?")
    assert undated.startswith("3 incomplete tasks without a deadline") and "Groceries" in undated and "Late lab" not in undated
    unfinished = ask("tasks", "which tasks haven't I completed?")
    assert unfinished.startswith("6 incomplete tasks") and "Notes" not in unfinished
    assert ask("tasks", "which tasks are not incomplete") is None


def test_planned_days_of_one_task_and_unplanned_work(ask, scoped):
    assert ask("plan", "when is the essay planned?") == "“Essay” (Writing) is planned for today (Tue 2026-12-22) (“Draft”)."
    assert ask("plan", "is groceries planned") == "“Groceries” (Inbox) is not planned."
    unplanned = ask("plan", "what is not planned?")
    assert unplanned.startswith("4 incomplete tasks not planned for today or later")
    assert "Groceries" in unplanned and "Draft" not in unplanned


def test_every_named_project_is_the_scope(ask, scoped):
    both = ask("tasks", "list incomplete tasks in history and biology")
    assert "1 incomplete task in History" in both and "2 incomplete tasks in Biology" in both and "Groceries" not in both
    one = ask("tasks", "what's in biology")
    assert one.startswith("2 incomplete tasks in Biology:") and "Reading" not in one


@pytest.mark.parametrize("topic,message", [
    ("tasks", "what is due christmas eve?"), ("plan", "what is planned christmas eve?"), ("plan", "am I free christmas eve"),
    ("tasks", "deadlines for christmas eve"), ("tasks", "which urgent tasks are incomplete"),
    ("tasks", "incomplete tasks in chemistry"), ("tasks", "what's overdue and due today"),
    ("time", "how long did I work this morning"), ("tasks", "how many projects have overdue tasks"),
])
def test_an_unhandled_limiting_word_goes_to_the_specialist(ask, scoped, topic, message):
    assert ask(topic, message) is None


def test_time_totals_for_a_project_and_a_flashcards_task(db, ask, scoped):
    work(db, scoped["draft"], 60)
    work(db, scoped["cards"], 120)
    assert ask("time", "how much time have I saved in total in writing?") == "Writing: 1 min of saved active time in total."
    assert ask("time", "how much have I worked on flashcards") == \
        "“Biology flashcards”: 2 min of saved active time across 1 saved session."


def test_counts_overdue_and_a_past_day(db, ask, scoped):
    work(db, scoped["cards"], 120, NOW - timedelta(days=1))
    for topic in ("tasks", "plan"):
        assert ask(topic, "how many tasks are left").startswith(
            "6 incomplete tasks across all projects, counting 5 top-level tasks and 1 subtask:")
    behind = ask("tasks", "am I behind")
    assert behind.startswith("1 overdue task") and "Late lab" in behind
    assert "No incomplete subtask is overdue" in ask("tasks", "do I have any overdue subtasks")
    day = ask("time", "did I do anything yesterday")
    assert "You completed 1 task yesterday" in day and "Notes" in day and "2 min of saved active time" in day


def test_what_is_left_today_is_only_incomplete_work(ask, scoped):
    text = ask("plan", "what do I have left today")
    assert text.startswith("Today (Tue 2026-12-22): 2 incomplete tasks left.")
    assert "Draft" in text and "Reading" in text and "Notes" not in text and "Late lab" not in text


def test_a_task_titled_flashcards_is_not_a_study_question(db):
    task = create_task(db, "Flashcards", deadline=None)
    reply = answer(db, "tasks", "when is flashcards due", now=datetime.now(UTC))
    assert reply is not None and "no deadline" in reply.answer and task.title in reply.answer
