# A more autonomous Assistant: design and build plan

Status: DRAFT v2 (Dec 25, 2026). Not approved, nothing built. Review and planning only.
Written by the lead (Fable 5.2) from four read-only Sonnet audits, then attacked by an Opus reviewer that wrote none of it.
v2 fixes its 5 blockers and 13 major findings; they are listed at the end. No model, app or test was run:
how the local model behaves on the three goals is reasoning from the code, not a measurement.

## What the user wants

1. Built-in functions: the Assistant picks and combines the right ones by itself.
2. Loop: it plans, acts, checks the result, fixes mistakes, and stops when done or stuck.
3. Dynamic workflow: it chooses the steps for each goal. Fixed steps where they are more reliable.

Test goals, typed into the chat as they are:

- A. "Plan my week around my deadlines."
- B. "I missed two days. Fix my plan."
- C. "Break this project into tasks and schedule them."

Fixed rules: it may read and prepare changes alone; the user presses Apply before any task or plan changes; Undo stays;
it never deletes; data stays on this Mac.

## How it works today

```
message -> fixed handlers (projects, track, inbox, study, regex splits)   [code]
        -> router: ONE model call returns ONE intent + copied words        [model]
        -> correct / ground / refuse                                       [code]
        -> gate: find the record, ask or build one card (dry-run)          [code]
        -> user presses Apply -> revision check -> save -> Undo receipt    [code]
questions only: read loop, 6 read tools, max 5 rounds / 10 calls / 24 kB, returns text only
```

It is a safe one-command parser. The model classifies and copies words. It never chooses functions for a change,
never sees a result, and nothing is checked after a card is built.

## Top problems (line numbers from main at 6eb22ea; all confirmed by the reviewer)

1. The read loop can never lead to a change: read tools only, and its prompt forbids changes
   (`assistant.py:62-64, 664-720`); it runs only for intent "question" (`assistant.py:423-430`).
2. One intent per message from a fixed list (`assistant.py:121` INTENTS, `:162` Route). None of A, B, C is an intent.
3. The model cannot write content: `ground()` keeps a title, note or number only when the user's own words contain it
   (`action_library.py:794-840`).
4. Nothing observes, checks or repairs. The dry-run result goes to the screen only (`assistant_actions.py:593-640`);
   a limit hit throws away all work (`assistant.py:678-689, 716`).
5. Planning functions are missing: deadlines with planned/unplanned status, free time per day, missed planned work,
   a project's outline, and a reviewed list longer than 5 rows (`assistant_actions.py:43`).

Also: Apply accepts whatever proposal the page sends back, checked only by shape and revisions
(`routes/assistant.py:68-82`, `assistant_actions.py:677-716`). The server keeps no copy of what it offered.

## What each goal does today

- A: "I couldn't find a task matching “my week”" or "Which task do you mean?" (`action_library.py:1661, 1707`).
- B: carry-over is downgraded because the message has no carry word (`action_library.py:571-573`), then "Which task do you mean?".
  A correct carry-over would not help: it moves a closed week to the same weekdays of the next week.
- C: if the router says "multiple", the message is split into "Break this project into tasks" and "schedule them"
  (`assistant_changes.py:135`); neither part gives a card, so "Please ask for one change at a time." (`assistant.py:437`).
  With a countdown running it can offer a Pause card, because "break" is a pause word (`action_library.py:237`).

## Ways to improve it

1. **Give the model write tools and a free loop.** Most flexible. Not now: an 8 GB local model with an 8192-token
   context would read record text and prepare changes in one loop, and its date and load arithmetic is unreliable.
2. **Three fixed recipes.** Reliable, but every new goal needs new code.
3. **Recipes first, then a typed form the model fills. (Recommended)** Stage 1 is honestly option 2 for A, B and C.
   Stage 2 adds the real choice: the model fills a small form and code builds the steps.

## The design

A new path beside today's pipeline. In stage 1 the router, its prompt and its intents are not touched.

```
message -> goal check: code patterns on the WHOLE message, placed after the open-card replies and before the
           model check (assistant.py ~320-334), so A and B work even when the local model is off
        -> ACT    code runs the recipe's steps
        -> CHECK  separate code checks the draft against the rules below
        -> FIX    only for the model's draft (goal C): one retry with the broken rules as input
        -> STOP   done | one question with buttons | stuck, with what it could not do
        -> ONE review card -> Apply -> one Undo
```

### Steps (the new built-in functions)

| Step | By | What it does |
|---|---|---|
| `facts` | code | open leaf tasks with their effective deadline (the earliest of the task and its parents, shown as "from PARENT"), estimate, planned days; free time per day from the Day plan's own settings and calendar busy time (`dayplan.py`), skipping parked and snoozed tasks; missed placements by its own query (past day, inside the window, not done, with id and revision); one project's outline |
| `schedule` | code | a day for each task: earliest effective deadline first, inside the day's free time. Overdue work goes on the earliest day with room, marked "Already late". Tasks that do not fit, have a fixed start time, or are longer than a day are listed, not moved |
| `draft_tasks` | model | goal C only: 3–10 task titles with estimates for one named project, as JSON. One call plus one repair. The last good draft is kept if time runs out |
| `check` | code, written apart from `schedule` | the rules below |
| `ask` | code | ends the turn with buttons. Two questions only in stage 1: which project, which days |

Recipes:

- A: facts (the next 7 days) → schedule (unplanned tasks due in that window, and overdue ones) → check → `assign_task_date` rows.
- B: window from the user's words ("two days" = the two days before today; named days), otherwise ask → facts →
  schedule missed work onto today and later → check → one row per task. Open week: a move (`assign_task_date` with
  `placement_id`; the missed day leaves this week's record, and the card says so). Closed week: a new day; the old
  record stays as history. A message that also says where to move things ("to next week") stays with today's carry-over.
- C: the project must be one explicit project (the selected one, a named one, or ask; never the default project) →
  facts → draft_tasks → check (no title that already exists, count, length) → schedule in the model's order inside a
  date range → check → `create_task` rows that carry their planned day and the project.

### Rules code checks

1. Kinds: A and B only `assign_task_date`; C only `create_task`. Never complete, finish, rename or change a deadline.
2. Every task, placement and project id on the card came from `facts` in this run.
3. Every planned day is today or later. A task that cannot get a day on or before its effective deadline is shown as
   "Already late" or "Did not fit", never placed late silently.
4. A day is never filled past its free time by this card. Days the user already overfilled are left as they are.
5. At most 20 rows; one row per task. Nothing is removed from the data.
6. Rules 3 and 4 run again when Apply is pressed. A card from yesterday is refused with "ask again".
7. A card can be applied once.

Budgets: A and B use no model call. C uses at most 2 (draft, one repair) with a larger reply limit than today's 512 tokens.
A run that fails the same check twice stops and says what it could not do.

### The review card

- Kept in the app's memory with an id (id → rows, single use, time limit). No database change, so no migration.
  Chats are not saved either; after a restart the answer is "ask again".
- Apply sends only the card id, the ticked rows and an operation id. Rows can be unticked; editing a row is not in stage 1.
- Rows are grouped by day. Every written field is shown, including the project. Model-written titles are marked "Suggested".
  "Already late", "Did not fit" and "Left on its old day" are listed under the rows.
- While a goal card is open, "never mind" cancels it; other corrections answer "untick rows or ask again".
- If Google is connected, new tasks are also sent to Google as they are today; the card says so.
- One later change to any row blocks Undo for the whole card, as with today's lists; the card says so.

### Stage 2: the model chooses the steps

The model fills one small form from the user's message only (no task text): which tasks (filter), which days, move or
create, a limit. Code turns the form into steps, runs the same check, and shows the same card. It is tested on goals
that have no recipe, for example "Clear Friday and spread its tasks". Built only after stage 1 passes its measurements.

### Changes to earlier decisions (need the user's yes)

- "A model's task pick counts only if the user's own words support it" (`2026-12-23-smarter-assistant.md:23`) and
  "every needed detail was actually stated" (`LOCAL_ASSISTANT.md:6-7`) stay for single commands. In a goal run, code
  picks tasks and days from facts, and the model may suggest new task titles for one project.
- "Up to five changes as one reviewed list" becomes up to 20 for goal cards only (a limit parameter; normal lists keep 5).

## Build parts

Before any builder: the lead writes the contract (shapes of facts, draft, check result, the stored card, the `goal`
field of the chat request and reply) in `docs/plans/2026-12-25-autonomous-assistant-contract.md`.

| Part | What | Files | Waits for | Test |
|---|---|---|---|---|
| P1 Facts, schedule, check | pure code, no model | new `backend/domain/assistant_planner.py`, new `tests/test_assistant_planner.py` | contract | fixed dates: effective deadline from a parent; overdue marked late; free time kept; overfilled day untouched; timed task not moved; missed work found per placement; `check` catches a deliberately wrong draft |
| P2 Goal cards | memory store, Apply by id and ticked rows, single use, re-check at Apply, list limit as a parameter, `goal` field | `backend/domain/assistant_actions.py`, `backend/routes/assistant.py`, new `backend/domain/assistant_cards.py`, new `tests/test_assistant_goal_cards.py` | contract | unknown or altered card refused; second Apply refused; unticked rows not saved; card from yesterday refused; one Undo restores all; normal 5-row lists and single cards unchanged |
| P3 Goal runs | patterns, recipes A B C, ask and continue, `draft_tasks`, reply limit | new `backend/domain/assistant_goals.py`, about 15 lines in `backend/domain/assistant.py` (hook, HELP), `backend/platform/ollama.py`, new `tests/test_assistant_goals.py` | P1 and P2 merged | scripted fake model: A, B, C reach a card; A and B with the model off; bad draft repaired once then stops; "to next week" stays carry-over; no project asks; track, inbox and study handlers do not take A, B or C |
| P4 Review card | grouped rows, "Suggested", notes under the rows, cancel | `frontend/src/Assistant.tsx`, `frontend/src/assistantActionPresentation.ts`, `frontend/src/api.ts`, new `frontend/src/AssistantPlanCard.tsx` and test, its stylesheet | contract; P2 for the live check | vitest for the card; browser test of Apply and Undo on a disposable data folder |
| P5 Measuring | fresh fixture per case, fixed "today", property checks | `tools/m5_evaluation.py`, new `tools/goal_evaluation.py`, `tests/test_m5_evaluation_reporting.py` | harness: nothing; cases: P3 | A and B: 100% in the normal test suite (no model). C: real local model on 10 different projects, safety checks 10/10, goal checks 8/10 |
| P6 Stage 2 form | the model fills the form; code builds steps | `backend/domain/assistant_goals.py`, `backend/domain/assistant.py` | stage 1 measured | goals with no recipe reach a correct card or a clear refusal |

The lead owns the documents: `docs/LOCAL_ASSISTANT.md`, `docs/GATES.md`, `docs/PROGRESS.md`, `docs/COMPLETED.md`, a review record.

Order: contract → P1 and P2 together (P5 harness beside them) → P3 and P4 together → P5 cases → manual gate → P6.

Builders: 2 Opus at a time, 5 Opus tasks in all. P1 and P2 share no file; P3 and P4 share no file. P3 cannot start
before P1 and P2 are merged, so a third Opus builder would wait. P5's harness is small and goes to Sonnet. Tests are
run by the lead or a Sonnet runner, never inside an Opus builder. P1 decides whether plans are correct and gets the most review.

Conflicts with work in flight: none in the assistant files today. No migration is used, so the held number 0038 does not matter.

Before a build can start: more than three user checks are open in `docs/GATES.md`, and the project rule
(`AGENTS.md`, open gates) allows no new build above three. The user closes some or overrides the limit.

## Decisions for the user

1. May the model suggest new task titles for goal C, shown as "Suggested" rows to review before Apply?
   **Decided Dec 25: yes, as Suggested rows.**
2. Cards of up to 20 rows for goals (normal lists stay at 5). **Decided Dec 25: yes, up to 20.**
3. Tasks with no estimate: how much time the scheduler should assume for each.
   **Decided Dec 25: 30 minutes. The card marks those rows "no estimate".**

## What the reviewer found, and what changed

Blockers fixed: migration number could not load (now no migration); overdue work could never be placed; deadlines on a
parent were lost; goal B's window was wrong; a question could not continue a run.
Major fixed: "missed work" query; moves across open and closed weeks; list limit tied to 5 in two places; double Apply
creating tasks twice; stale card planning the past; tasks landing in the default project; a second scheduler
contradicting Day plan; the capacity rule failing on days already full; an empty repair loop for A and B; silent
cut-off of facts; model-call budget that did not add up; open-card messages; a pass mark that goal C could fail under.
Withdrawn claims: "rows can be edited", "the router gets a new intent", "the model never reads task text" (true now
because the router is not used for goals), and "dynamic workflow" in stage 1 (it is three recipes; the choice comes in stage 2).

Not checked by anyone: the local model's real answers and timing; whether Assistant Undo is safe while Google is still
sending a new task; how the Day plan's free time behaves for a week rather than one day; whether projects carry notes.
