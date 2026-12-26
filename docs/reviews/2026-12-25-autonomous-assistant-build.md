# Autonomous Assistant, stage 1: build record (2026-12-25)

Branch `swarm/assistant-goals` at `0a61f35`, based on `120c45b`. Not merged, not pushed, not installed.
Plan: [2026-12-25-autonomous-assistant.md](../plans/2026-12-25-autonomous-assistant.md).

## What was built

| Part | Files | Built by |
|---|---|---|
| Facts, scheduler, check | `backend/domain/assistant_planner.py`, `DayPlanService.free_minutes` | Opus |
| Plan cards, Apply route | `backend/domain/assistant_cards.py`, `apply_card` in `assistant_actions.py`, `routes/assistant.py` | Opus |
| Goal runs A, B, C | `backend/domain/assistant_goals.py`, hook in `assistant.py`, wiring in `app.py` | Opus |
| Plan card on the page | `frontend/src/AssistantPlanCard.tsx`, `Assistant.tsx`, `api.ts`, `atelier-ask-screen.css` | Opus |
| Measuring tool | `tools/goal_evaluation.py` | Sonnet |

No migration. The router, its prompt, `INTENTS` and `PROMPT_VERSION` are unchanged. Ordinary lists keep the limit of 5.

## Behaviour

- A goal is recognised by code on the whole message only. With a clarifying question open, no goal starts.
- A (plan week): today to today + 6 days, most urgent first, shared between the days up to each deadline (the day
  this plan has given least work, not a day the task would more than half fill, then the earlier day; first-day
  filling when sharing would leave a task out or add a late row), minutes = estimate less recorded
  time, no estimate = 30. B (catch up): days from the user's words or one question with buttons; open-week work is
  moved, closed-week work gets a new day, timed or locked work is left. C (break down): one explicit project (named,
  selected or asked; never the default silently), one model call plus at most one repair, 3 to 10 titles checked by
  code, placed in order within 14 days or by the stated day.
- The card is kept in memory for 30 minutes, applies once, is re-checked at Apply, and has one Undo.
- Notes on the card: placed after a deadline, did not fit, left as it is, parked or snoozed, over the weekly budget,
  not shown (over 20 rows), sent to Google when connected.

## Checks (run by the lead on the branch)

- `python tools/check.py --fast`: 5 of 5 steps; page 896 passed, 1 skipped; backend 4,447 passed, 1 skipped,
  142 deselected (real-browser tests); extension unit 17 passed.
- `python tools/goal_evaluation.py --model qwen3:8b --goal A|B|C`: A 6/6, B 6/6, C 16/16; ten projects: 10 usable,
  10 safe; median 2.36 s, worst 4.2 s. Fixed date 2030-03-04 08:00.
- In the app on a throwaway data folder (port 8796): the three goals, a typed answer to the question, Apply (two
  tasks moved to Dec 26 in the database), Undo (back on Dec 23 and 24), dark mode, width 700, tick box on the first
  title line (0 px off), Apply does not move on untick, undone card text at full opacity.

## Reviews (separate agents, none built the part it read)

- Design v1: Opus, 5 blockers and 13 major, fixed before the build.
- Planner, cards, goals A and B: Sonnet reviews, no blocker; all findings fixed.
- Final: UI/UX rules (4 failed, fixed), coding rules (7 findings, fixed except this record's own item),
  code review (9 findings, fixed; re-check found 5 more: 4 fixed, 1 minor left), security review (the four owner
  rules hold; 2 low findings fixed and re-checked).

## Left open

- Sharing a week plan: a task that would more than half fill what is left of today goes to a later day, even its
  deadline day; a day full of classes can still get a short task. Reviewed by a Sonnet agent with 200,000 random
  plans: none left out a task the first-day plan places, none had more late rows, `check()` found no problem.
- A task snoozed for any length is left out of the week (named on the card).
- A duplicate title found at Apply refuses the whole card (409) instead of one row.
- AGENTS.md still states five changes per list and stateless proposals.
- Not run: e2e tests, the merge result, live Google sync, a 20-row card and an Apply failure on screen.
