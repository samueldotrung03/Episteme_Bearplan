# Assistant: everyday wording, wrong targets and direct answers

December 22, 2026, on main from `a7a4af0`. macOS, qwen3:8b, synthetic data only.

## Request and scope

The user asked to check the functions behind the chat, cover edge cases from real wording and Python, and research how people rely on chat, because they will use it for almost everything.

This is defect repair for **G-06 (Assistant daily writes), which stays open** until the user retries it. Six blocking gates are open and the limit is three, so no new ability was added. Every change still needs Apply, one change per message, with the same revision checks, replay and Undo.

## Acceptance scenario

A student types ordinary wording. The chat prepares exactly the change they stated, asks when something is unclear, or answers about exactly the day, task or project asked. It never prepares a different change.

| Before | Now |
| --- | --- |
| “take draft intro off today” offered to mark it complete | Says chat cannot do that and points to Plan |
| “don't mark essay complete” offered to complete it | Nothing is prepared |
| “move it to friday” offered the task Citations | Asks which task |
| “move lab report to friday” added a second day | Moves the one planned day; the card shows both dates |
| “next weekend”, then “saturday” gave this Saturday | Gives the Saturday asked about |
| “what's overdue” listed every deadline | Lists overdue work only |
| “tonight”, “tmr”, “in 3 days”, “45m”, “1h 30m” were not understood | Read by code |

## Changes

- `request_words.py` (new): dates, durations, names, short replies. No model involved.
- `action_library.py`, `assistant.py`: the user's words must support the action; negation, advice questions, news and unfinished work never give a card; replies fill only the open question.
- `assistant_answers.py`, `assistant_tools.py`: more questions answered from records. If any limiting word is not understood, the read-only model answers instead.
- `assistant_actions.py`, `planning.py`: a move changes one reviewed planned day, shared with the app's own move. No migration.
- The model now receives a two-week calendar with weekdays. Given only the date, it had called December 24 a Friday.
- `tools/m5_evaluation.py`: no longer needs a time zone to be set.

## Decisions to confirm

These are proposed defaults, not user decisions:

- “Move” replaces the only planned day; “plan” adds a day and the card says which days stay.
- “By Friday” is a deadline; “on Friday” is a planned day.
- A close spelling is only ever offered as a choice.
- Chat refuses to plan a completed task until it is reopened. The app itself still allows it.
- “Next Friday” keeps its earlier rule: the Friday of the following Monday–Sunday week.

## Independent review

Two reviewers who did not write the code.

1. **Move, Apply and Undo:** no data loss or wrong move, including 16 simultaneous Applies and 360 comparisons with the old move. Five smaller defects, all repaired by the lead (`tests/test_assistant_move_review.py`).
2. **Requests and answers:** ten kinds of wrong card, one unsafe choice, several wrong answers. All repaired. **These repairs were tested and tried on the real model, but not independently reviewed again.**

## Known limits

- “mark essay, the psych one, done” still offers Essay. “Is it OK to move essay…?” goes to the reading model.
- “lab report won't be done by friday” asks an odd question about the name.
- Open questions about advice can still get a vague model answer.
- A clock time is not saved by chat; the reply says so.
- `action_library.py` grew to about 1,600 lines and would benefit from being split.
- Not available: delete, take off a day, start time, new project, move between projects, several changes at once, remembering earlier messages.

Research behind the suggested order: [how people rely on chat](../plans/second-brain/research/chat-reliance/README.md).

## Checks

- `python3 tools/check.py`: all 6 steps passed in one run. 538 frontend tests (1 skipped), 2,188 backend and browser tests (1 skipped, Windows only), 9 extension browser tests.
- Two earlier full runs failed while the computer was very busy. The first stopped at one Feed test. The second had 13 browser failures: one out-of-date test helper, now fixed, and 12 timing failures that passed when their files were rerun.
- `tools/m5_evaluation.py --model qwen3:8b`: 30 of 30, no unauthorized change, median 0.77 s, slowest 14.2 s.
- Live wording: 272 messages in four sets on qwen3:8b. No table changed without Apply. The answers were read by the lead, not scored automatically. Two of the sets ran before the weekday calendar was added.
- Not checked: the user's own data, the installed app, other models, Windows.
