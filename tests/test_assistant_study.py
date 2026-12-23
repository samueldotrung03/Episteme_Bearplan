"""Study cards from chat: made on Apply, found without their answers, and quizzed in the page."""
import asyncio
from uuid import uuid4

import pytest

from backend.domain.assistant import AssistantService
from backend.domain.assistant_actions import apply_action
from backend.domain.assistant_study import study_reply
from backend.domain.study import StudyService
from backend.domain.tasks import create_task
from tests.test_assistant import rows
from tests.test_assistant_track import NoModel


def ask(db, message):
    before = rows(db)
    reply = asyncio.run(AssistantService(db, NoModel()).ask("fixture:local", message))
    assert rows(db) == before
    return reply


def add(db, front, back):
    return StudyService(db).create(front, back, str(uuid4()))


@pytest.mark.parametrize("message, front, back", [
    ("make a card: What is osmosis? / Water crossing a membrane", "What is osmosis?", "Water crossing a membrane"),
    ("add a flashcard front: and/or meaning back: either / both", "and/or meaning", "either / both"),
    ("create a study card Q: 2+2? A: 4", "2+2?", "4"),
    ("new flashcard: capital of France -> Paris", "capital of France", "Paris"),
    ("make me a flashcard for mitosis with the answer cell division", "mitosis", "cell division"),
    ("please make another card\nWhat is DNA?\nA molecule.\nIt stores genes.", "What is DNA?", "A molecule.\nIt stores genes."),
    ("make a card in study: x | y = 2", "x", "y = 2"),
])
def test_a_card_waits_for_apply_and_replays(db, message, front, back):
    reply = ask(db, message)
    proposal = reply["proposals"][0]
    assert proposal["kind"] == "study_create" and proposal["arguments"] == {"front": front, "back": back}
    assert front in proposal["summary"] and back in proposal["summary"] and proposal["undoable"] is False
    key = str(uuid4())
    apply_action(db, None, proposal, key)
    apply_action(db, None, proposal, key)
    assert [(card.front, card.back) for card in StudyService(db).cards().cards] == [(front, back)]


@pytest.mark.parametrize("message", ["make a card", "make a flashcard about osmosis", "create a study card: a / b / c", "add a card: only a question /"])
def test_an_unclear_card_asks_for_both_sides(db, message):
    reply = ask(db, message)
    assert not reply["proposals"] and "QUESTION / ANSWER" in reply["answer"]


def test_a_card_that_is_too_long_is_blocked(db):
    reply = ask(db, "make a card: " + "x" * 1200 + " / y")
    assert reply["kind"] == "blocked" and not reply["proposals"]


@pytest.mark.parametrize("message", ["find my card on osmosis", "do I have any cards about osmosis?", "search study cards for osmosis", "what cards do I have on osmosis"])
def test_find_shows_questions_and_never_answers(db, message):
    add(db, "What is osmosis?", "SECRET water")
    add(db, "What is DNA?", "SECRET molecule")
    reply = ask(db, message)
    assert "What is osmosis?" in reply["answer"] and "DNA" not in reply["answer"]
    assert "SECRET" not in str(reply)


def test_all_cards_archived_cards_and_no_match(db):
    card = add(db, "Old card", "x")
    StudyService(db).edit(card.id, 1, str(uuid4()), fields={"archived": True})
    assert "no study cards" in ask(db, "show my cards")["answer"]
    add(db, "What is DNA?", "y")
    listed = ask(db, "show my cards")["answer"]
    assert "1 study card" in listed and "What is DNA?" in listed and "Old card" not in listed
    assert "No study card mentions “zebra”" in ask(db, "find cards about zebra")["answer"]


@pytest.mark.parametrize("message", ["quiz me", "Quiz me on my cards!", "test me please", "review my flashcards", "practice my due cards", "start a study review"])
def test_quiz_starts_with_due_cards(db, message):
    add(db, "What is osmosis?", "SECRET water")
    reply = ask(db, message)
    assert reply["quiz"] is True and "1 card is due" in reply["answer"] and "SECRET" not in str(reply)


def test_quiz_with_nothing_due_or_no_cards(db):
    assert "no study cards" in ask(db, "quiz me")["answer"] and "quiz" not in ask(db, "quiz me")
    card = add(db, "What is DNA?", "y")
    StudyService(db).review(card.id, 1, str(uuid4()), "good")
    reply = ask(db, "quiz me")
    assert "No cards are due" in reply["answer"] and "quiz" not in reply


def test_quiz_by_topic_says_it_uses_every_due_card(db):
    add(db, "What is osmosis?", "water")
    reply = ask(db, "quiz me on biology")
    assert reply["quiz"] is True and "can't pick cards by topic" in reply["answer"]


@pytest.mark.parametrize("message", [
    "add a task make a card for mom", "create a card game prototype", "add card payment to budget", "start Quiz for 25 minutes",
    "when is quiz due", "what study cards are due today", "mark flashcards done", "show my tasks", "study history", "find quiz notes",
])
def test_tasks_and_timing_questions_are_left_alone(db, message):
    assert study_reply(db, message, []) is None


def test_a_task_about_flashcards_wins(db):
    task = create_task(db, "Review flashcards")
    assert study_reply(db, "review flashcards", [task]) is None
