"""Chat answers what the Track page shows, in the wordings measured on December 22, 2026."""
import asyncio
from uuid import uuid4

import pytest

from backend.domain.assistant import AssistantService
from backend.domain.tasks import create_task, set_task_completion
from backend.domain.timer import TimerService
from tests.test_assistant import FakeProvider, rows

NOW_QUESTIONS = (
    "What task am I tracking?", "What am I working on right now?", "What task is in the Track page?",
    "what's on the tracking page", "What is the timer on?", "Which task is the timer for?", "What task is running now?",
    "Am I tracking anything?", "What am I focusing on?", "can you see what task is in tracking page?", "what's my current task",
)


def saved(db):
    """Everything but the countdown's own clock, which moves whenever it is read."""
    return {name: value for name, value in rows(db).items() if not name.startswith("timer_")}


class NoModel(FakeProvider):
    """Any model call is a failure: these answers come from saved records."""
    async def check_model(self, model):
        raise AssertionError("model used")


@pytest.fixture
def timer(db):
    service = TimerService(db)
    yield service


def ask(db, timer, message, **extra):
    return asyncio.run(AssistantService(db, NoModel(), timer).ask("fixture:local", message, **extra))


@pytest.mark.parametrize("question", NOW_QUESTIONS)
def test_running_countdown_is_named_with_its_time_left(db, timer, question):
    lab = create_task(db, "Lab report")
    create_task(db, "Quiz prep")
    timer.start(lab.id, 25, str(uuid4()))
    before = saved(db)
    reply = ask(db, timer, question)
    assert "“Lab report”" in reply["answer"] and "Quiz prep" not in reply["answer"]
    assert reply["kind"] == "answer" and reply["recent"] == [lab.id] and reply["sources"][0]["tool"] == "get_timer"
    assert saved(db) == before


def test_paused_countdown_says_paused(db, timer):
    lab = create_task(db, "Lab report")
    session = timer.start(lab.id, 25, str(uuid4())).active_session
    timer.control(session.id, "pause", expected_revision=session.revision, operation_id=str(uuid4()))
    answer = ask(db, timer, "what am I tracking")["answer"]
    assert "paused" in answer and "25 min" in answer


def test_picked_task_is_named_as_not_started(db, timer):
    lab = create_task(db, "Lab report")
    reply = ask(db, timer, "what task is on the track page?", tracking=lab.id)
    assert reply["answer"].startswith("“Lab report” is picked on the Track page") and "not started" in reply["answer"]
    assert reply["recent"] == [lab.id]


@pytest.mark.parametrize("bad", ["done", "missing"])
def test_a_picked_task_from_the_page_is_never_trusted(db, timer, bad):
    lab = create_task(db, "Lab report")
    set_task_completion(db, lab.id, True)
    reply = ask(db, timer, "what am I tracking?", tracking=lab.id if bad == "done" else "not-a-task")
    assert reply["answer"].startswith("Nothing is being tracked") and reply["recent"] == []


def test_the_running_countdown_wins_over_the_picked_task(db, timer):
    lab, quiz = create_task(db, "Lab report"), create_task(db, "Quiz prep")
    timer.start(lab.id, 25, str(uuid4()))
    assert "“Lab report”" in ask(db, timer, "what am I tracking?", tracking=quiz.id)["answer"]


@pytest.mark.parametrize("question", ["What was the last thing I tracked?", "what did I track last?", "which task did I last track"])
def test_last_tracked_task(db, timer, question):
    lab = create_task(db, "Lab report")
    assert "no saved countdowns" in ask(db, timer, question)["answer"].casefold()
    session = timer.start(lab.id, 25, str(uuid4())).active_session
    timer.control(session.id, "finish", expected_revision=session.revision, operation_id=str(uuid4()))
    assert "“Lab report”" in ask(db, timer, question)["answer"]
    assert "last" in ask(db, timer, "what am I tracking?")["answer"]


def test_tree_question(db, timer):
    lab = create_task(db, "Lab report")
    assert "No tree is growing" in ask(db, timer, "What tree am I growing?")["answer"]
    timer.start(lab.id, 25, str(uuid4()))
    assert "pine" in ask(db, timer, "What tree am I growing?")["answer"].casefold()


@pytest.mark.parametrize("message", [
    "what am I working on friday", "what did I work on today", "what am I working on this week", "how much time did I track today",
    "start tracking Lab report", "what can I do on the track page", "what task should I track", "am I tracking behind",
    "add a task fix the tracking page", "what are my tasks",
])
def test_other_questions_are_left_alone(db, timer, message):
    from backend.domain.assistant_track import track_answer
    create_task(db, "Lab report")
    assert track_answer(db, timer, message, None) is None
