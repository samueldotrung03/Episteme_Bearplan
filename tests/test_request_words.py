"""Day, time, duration, name and reply wording, without a database or a model."""
from datetime import date

import pytest

from backend.domain.request_words import (
    day_question, find_day, find_time, is_cancel, is_neither, is_pronoun, match_names, ordinal_choice, parse_day,
    parse_minutes, parse_shift, parse_week, resolve_day_reply, weekday_conflict,
)

TODAY = date(2026, 12, 22)  # A Tuesday.
SUNDAY, MONDAY = date(2026, 12, 27), date(2026, 12, 28)


@pytest.mark.parametrize("text,expected", [
    ("2026-12-30", "2026-12-30"), ("today", "2026-12-22"), ("tomorrow", "2026-12-23"), ("Friday", "2026-12-25"),
    ("tuesday", "2026-12-22"), ("this friday", "2026-12-25"), ("next friday", "2027-01-01"),
    ("next tuesday", "2026-12-29"), ("Nov 18th 2026", "2026-11-18"), ("Wednesday, Nov 18th 2026", "2026-11-18"),
    ("30 december", "2026-12-30"), ("the 30th of December", "2026-12-30"), ("jan 5", "2027-01-05"),
    ("tonight", "2026-12-22"), ("this evening", "2026-12-22"), ("eod", "2026-12-22"), ("end of the day", "2026-12-22"),
    ("tmr", "2026-12-23"), ("tmrw", "2026-12-23"), ("tommorow", "2026-12-23"), ("tomorow", "2026-12-23"),
    ("the day after tomorrow", "2026-12-24"), ("day after tomorrow", "2026-12-24"),
    ("in 3 days", "2026-12-25"), ("in a week", "2026-12-29"), ("in a couple of weeks", "2027-01-05"),
    ("three days from now", "2026-12-25"), ("2 weeks from today", "2027-01-05"),
    ("a week from friday", "2027-01-01"), ("a week from today", "2026-12-29"), ("a week from tomorrow", "2026-12-30"),
    ("coming friday", "2026-12-25"), ("friday next week", "2027-01-01"), ("friday this week", "2026-12-25"),
    ("end of the month", "2026-12-31"), ("eom", "2026-12-31"), ("end of next month", "2027-01-31"),
    ("friday night", "2026-12-25"), ("tomorrow morning", "2026-12-23"), ("friday at 5pm", "2026-12-25"),
    ("5pm friday", "2026-12-25"), ("the 5th", "2027-01-05"), ("5th", "2027-01-05"), ("the 31st", "2026-12-31"),
    ("the 5th of next month", "2027-01-05"), ("friday the 25th", "2026-12-25"),
    ("12/30", "2026-12-30"), ("30/12", "2026-12-30"), ("12/30/26", "2026-12-30"), ("12/30/2026", "2026-12-30"),
    ("12/12", "2027-12-12"), ("2026/12/30", "2026-12-30"), ("wendesday", "2026-12-23"), ("wensday", "2026-12-23"),
    ("thrusday", "2026-12-24"), ("teusday", "2026-12-22"), ("saterday", "2026-12-26"),
])
def test_parse_day_accepts_one_meaning(text, expected):
    assert parse_day(text, TODAY) == date.fromisoformat(expected)


@pytest.mark.parametrize("text", [
    "", "5", "5pm", "noon", "morning", "march", "next week", "this weekend", "end of the week", "1/5", "13/13", "2/30",
    "2026-02-30", "monday this week", "yesterday", "last friday", "last night", "every friday", "friday or saturday",
    "friday the 5th", "Wednesday, Nov 19 2026", "in 0 days", "in a few days", "²", "someday", "in 3 months",
])
def test_parse_day_asks_when_not_definite(text):
    assert parse_day(text, TODAY) is None


def test_past_days_are_for_questions_only():
    for text, expected in (("yesterday", date(2026, 12, 21)), ("last friday", date(2026, 12, 18)),
                           ("last tuesday", date(2026, 12, 15)), ("monday this week", date(2026, 12, 21))):
        assert parse_day(text, TODAY, past=True) == expected
        assert parse_day(text, TODAY) is None


@pytest.mark.parametrize("today,text,expected", [
    (date(2026, 12, 31), "tomorrow", date(2027, 1, 1)), (date(2026, 12, 31), "in a week", date(2027, 1, 7)),
    (date(2026, 12, 31), "dec 30", date(2027, 12, 30)), (date(2026, 12, 31), "eom", date(2026, 12, 31)),
    (date(2028, 2, 28), "tomorrow", date(2028, 2, 29)), (date(2028, 2, 1), "end of the month", date(2028, 2, 29)),
    (date(2028, 1, 31), "end of next month", date(2028, 2, 29)), (date(2028, 1, 15), "feb 29", date(2028, 2, 29)),
    (date(2027, 1, 15), "feb 29", None), (date(2027, 2, 1), "the 30th", date(2027, 3, 30)),
    (date(2027, 1, 31), "the 31st", date(2027, 1, 31)), (date(2027, 2, 1), "the 30th of this month", None),
    (SUNDAY, "next monday", MONDAY), (SUNDAY, "monday", MONDAY), (SUNDAY, "sunday next week", date(2027, 1, 3)),
    (SUNDAY, "saturday this week", None), (SUNDAY, "sunday this week", SUNDAY),
    (MONDAY, "next monday", date(2027, 1, 4)), (MONDAY, "monday", MONDAY), (MONDAY, "sunday this week", date(2027, 1, 3)),
])
def test_parse_day_at_calendar_edges(today, text, expected):
    assert parse_day(text, today) == expected


def test_week_and_weekday_conflict_keep_their_rules():
    assert parse_week("todos for next week", TODAY) == (date(2026, 12, 28), date(2027, 1, 3), "next week")
    assert parse_week("friday", TODAY) is None
    assert weekday_conflict("Wednesday, Nov 19 2026", TODAY) == "November 19, 2026 is a Thursday, not a Wednesday."
    assert weekday_conflict("Friday the 5th", TODAY) == "January 5, 2027 is a Tuesday, not a Friday."
    assert weekday_conflict("friday in 2 weeks", TODAY) is None and weekday_conflict("friday", TODAY) is None


@pytest.mark.parametrize("text,parts", [
    ("this weekend", ("Saturday, December 26", "Sunday, December 27")),
    ("the weekend", ("Saturday, December 26", "Sunday, December 27")),
    ("next weekend", ("Saturday, January 2, 2027", "Sunday, January 3, 2027")),
    ("finish it by the end of the week", ("Friday, December 25", "Sunday, December 27")),
    ("next week", ("Which day next week", "Monday, December 28", "Sunday, January 3, 2027")),
    ("move it to this week", ("Which day this week", "Tuesday, December 22")),
    ("1/5", ("January 5, 2027", "May 1, 2027")), ("move it to 1/5", ("January 5, 2027", "May 1, 2027")),
])
def test_ambiguous_day_words_get_a_specific_question(text, parts):
    question = day_question(text, TODAY)
    assert question.endswith("?") and all(part in question for part in parts)


@pytest.mark.parametrize("text", ["friday", "12/30", "hello", "read 1/2 of it", "friday next week", "a week from friday"])
def test_no_day_question_when_nothing_is_ambiguous(text):
    assert day_question(text, TODAY) is None


def test_day_question_never_offers_a_past_day():
    assert day_question("this weekend", SUNDAY) == "Do you mean Sunday, December 27, or another day?"
    assert "Friday" not in day_question("end of the week", date(2026, 12, 26))


@pytest.mark.parametrize("message,words,day", [
    ("move lab to friday", "friday", "2026-12-25"), ("plan lab friday at 5pm please", "friday at 5pm", "2026-12-25"),
    ("what about tomorrow?", "tomorrow", "2026-12-23"), ("tomorrow's plan", "tomorrow", "2026-12-23"),
    ("do it the day after tomorrow", "the day after tomorrow", "2026-12-24"),
    ("a week from friday works", "a week from friday", "2027-01-01"), ("tomorrow, wednesday", "wednesday", "2026-12-23"),
    ("read 3 chapters in 3 days", "in 3 days", "2026-12-25"), ("essay due 12/30", "12/30", "2026-12-30"),
    ("finish the essay by the 5th", "the 5th", "2027-01-05"), ("lab on Friday, Dec 25, 2026", "Friday, Dec 25, 2026", "2026-12-25"),
    ('add "Friday notes" for tomorrow', "tomorrow", "2026-12-23"), ("gym on sat", "sat", "2026-12-26"),
    ("gym this sun", "this sun", "2026-12-27"), ("finish by eod friday", "eod friday", "2026-12-25"),
    ("SAT prep for friday", "friday", "2026-12-25"), ("add lab on march 5", "march 5", "2027-03-05"),
])
def test_find_day_takes_the_whole_phrase(message, words, day):
    assert find_day(message, TODAY) == (words, date.fromisoformat(day))


@pytest.mark.parametrize("message", [
    "read chapter 5", "problem set 4", "you may start", "may 4 chapters be enough", "I sat down", "enjoy the sun",
    "mon ami", "march to class", "study for SAT", "the 5th problem", "scored 12/30 on it", "gym 24/7",
    "friday or saturday", "from today to friday", "every friday", "before friday", "not friday", "last friday",
    "the friday after next", "friday in 2 weeks", "move it to next week", "this weekend", "due 1/5",
    "read chapter 5 december 30",
])
def test_find_day_never_guesses(message):
    assert find_day(message, TODAY) is None


def test_find_day_reads_past_days_only_when_asked():
    assert find_day("what did I do yesterday?", TODAY, past=True) == ("yesterday", date(2026, 12, 21))
    assert find_day("time on last friday", TODAY, past=True) == ("last friday", date(2026, 12, 18))


@pytest.mark.parametrize("message,expected", [
    ("plan it at 6pm", "6pm"), ("6:30 pm lab", "6:30 pm"), ("meet 18:00", "18:00"), ("at noon", "noon"),
    ("by midnight", "midnight"), ("at 6:30", "6:30"), ("John 3:16", None), ("this afternoon", None),
    ("2-4pm", None), ("2 to 4pm", None), ("6pm or 7pm", None), ("read 5 pages", None), ("at 25:00", None),
])
def test_find_time(message, expected):
    assert find_time(message) == expected


@pytest.mark.parametrize("text,minutes", [
    ("45m", 45), ("45 min", 45), ("45 mins", 45), ("45-minute", 45), ("30'", 30), ("1h", 60), ("1h 30m", 90),
    ("1h30", 90), ("1 hr 15 min", 75), ("1.5 hours", 90), ("2 hours", 120), ("an hour", 60), ("half an hour", 30),
    ("half hour", 30), ("an hour and a half", 90), ("a quarter of an hour", 15), ("one and a half hours", 90),
    ("ninety minutes", 90), ("twenty-five minutes", 25), ("two hours and a quarter", 135),
    ("start Test 1 for 45 min", 45), ("set Test 2 to 45 minutes", 45), ("1 hour and 30 minutes", 90),
])
def test_parse_minutes(text, minutes):
    assert parse_minutes(text) == minutes


@pytest.mark.parametrize("text", [
    "", "45", "chapter 5", "0 minutes", "1.5 minutes", "90 seconds", "1 min 30 seconds", "1-2 hours", "1 to 2 hours",
    "30 or 45 minutes", "between 1 and 2 hours", "change it to 1 to 2 hours", "2 hours for lab and 30 min for essay",
    "1:30 hours", "1/2 hour", "one hundred twenty minutes", "a few hours", "don't", "at 5 am", "happy hour",
])
def test_parse_minutes_asks_when_unclear(text):
    assert parse_minutes(text) is None


NAMES = ["Citations", "Reading", "Test 1", "Test 2", "Lab report", "Groceries", "Essay", "My essay draft",
         "Sam's notes", "Test #1"]


@pytest.mark.parametrize("text,found,certain", [
    ("lab report", ["Lab report"], True), ("the lab report task", ["Lab report"], True), ("read", ["Reading"], True),
    ("essay", ["Essay"], True), ("sam’s notes", ["Sam's notes"], True), ("grocery", ["Groceries"], True),
    ("essays", ["Essay"], True), ("test 1", ["Test 1"], True), ("Test #1", ["Test #1"], True),
    ("test", ["Test 1", "Test 2", "Test #1"], True), ("lab reprot", ["Lab report"], False),
    ("testt 2", ["Test 2"], False), ("test 3", [], True), ("it", [], True), ("cit", [], True), ("", [], True),
    ("the task", [], True), ("chemistry", [], True),
])
def test_match_names(text, found, certain):
    assert match_names(NAMES, text, lambda item: item) == (found, certain)


def test_short_replies():
    assert all(is_pronoun(text) for text in ("it", "That one!", "the task", "the same one", "these", "this task"))
    assert not any(is_pronoun(text) for text in ("", "the essay", "the last one", "task list"))
    assert [ordinal_choice(text, 3) for text in ("1", "#2", "the second one", "first", "last one", "the last")] == [0, 1, 1, 0, 2, 2]
    assert [ordinal_choice(text, 3) for text in ("4", "0", "second to last", "the first essay", "two tasks", "")] == [None] * 6
    assert ordinal_choice("last", 0) is None
    assert all(is_cancel(text) for text in ("never mind", "Nevermind.", "nvm", "cancel", "cancel that", "forget it", "no",
                                            "nope", "stop", "no thanks", "don’t", "scratch that"))
    assert not any(is_cancel(text) for text in ("cancel groceries", "stop the timer", "no, friday", "don't move it", ""))
    assert all(is_neither(text) for text in ("neither", "None.", "none of them", "none of these"))
    assert not any(is_neither(text) for text in ("none of the reading is done", "no", ""))


@pytest.mark.parametrize("text,days", [
    ("push the deadline by a week", 7), ("extend it by 3 days", 3), ("by another two weeks", 14), ("bring it forward by 2 days", -2),
    ("move it up by a day", -1), ("push it forward by 2 days", None), ("by friday", None), ("by a week from friday", None), ("by 0 days", None),
])
def test_parse_shift(text, days):
    assert parse_shift(text) == days


@pytest.mark.parametrize("asked,reply,day", [
    ("next weekend", "saturday", "2027-01-02"), ("next weekend", "the first one", "2027-01-02"),
    ("next weekend", "sunday", "2027-01-03"), ("move it to next weekend", "Saturday morning please", "2027-01-02"),
    ("this weekend", "saturday", "2026-12-26"), ("this weekend", "sunday", "2026-12-27"),
    ("next week", "wednesday", "2026-12-30"), ("end of the week", "friday", "2026-12-25"),
    ("1/5", "january", "2027-01-05"), ("1/5", "jan 5", "2027-01-05"), ("1/5", "the first", "2027-01-05"),
    ("1/5", "may", "2027-05-01"),
])
def test_a_reply_picks_a_day_inside_the_asked_phrase(asked, reply, day):
    assert resolve_day_reply(reply, asked, TODAY) == date.fromisoformat(day)


@pytest.mark.parametrize("asked,reply", [
    ("next weekend", "friday"), ("next weekend", "not saturday"), ("next weekend", "this saturday"), ("next weekend", "2"),
    ("next week", "the first one"), ("next week", "today"), ("1/5", "june"), ("friday", "friday"), ("next weekend", ""),
])
def test_a_reply_outside_the_asked_phrase_is_not_resolved(asked, reply):
    assert resolve_day_reply(reply, asked, TODAY) is None


@pytest.mark.parametrize("message", [
    "Black Friday report", "Good Friday essay", "read Today magazine", "Sunday school prep", "shopping for black friday",
    "the friday after christmas", "friday week", "2 weeks friday", "last friday of january", "the week of january 5",
    "work 5 hours a week friday",
])
def test_titles_and_unsupported_modifiers_are_not_days(message):
    assert find_day(message, TODAY) is None
    assert find_day(message, TODAY, past=True) is None


@pytest.mark.parametrize("message,words,day", [
    ("what's due friday", "friday", "2026-12-25"), ("plan essay on friday", "friday", "2026-12-25"),
    ("add quiz friday", "friday", "2026-12-25"), ("friday's plan", "friday", "2026-12-25"),
    ("a week friday", "a week friday", "2027-01-01"), ("add Sunday school prep for friday", "friday", "2026-12-25"),
    ("friday after class", "friday", "2026-12-25"), ("how busy is tomorrow", "tomorrow", "2026-12-23"),
])
def test_plain_days_beside_titles_still_count(message, words, day):
    assert find_day(message, TODAY) == (words, date.fromisoformat(day))
