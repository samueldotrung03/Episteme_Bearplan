# BearPlans AI system design

> **December 21 revision.** The [milestone crosswalk](README.md) and [master plan](../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

Dec 18, 2026 · @Samuel Do

## At a glance

BearPlans becomes one local second brain with one door. The app, the `bearplans` CLI, local Qwen3, background jobs, connectors and Claude Code all reach your data only through the BearPlans service and its single tool registry. The AI drafts for review. Reversal depends on the operation. Todos now stay inside BearPlans.

Each layer feeds the next. A bCourses announcement becomes an exam date, which changes which flashcards are due. Due cards become a Today card, finishing them keeps your chain alive, and all of it lands as real numbers in your Sunday 6 PM review. It should feel calm: one Today screen, one Inbox, one Study screen, a timer, and a review of about 16 minutes.

The honest catch is size. The full design is about **251 to 347 focused days** (1 focused day = 4 to 5 hours). The core path (Stages 0 to 3, 102.5 to 130 days) is usable around **December 2027 to February 2028** if you take a summer internship, or August to November 2027 without one. The first wins come much sooner: a Sunday review script from **Dec 27**, an honest streak (“chain”) in January to February, and flashcards before spring midterms.

```
 SURFACES                                                          OUTSIDE AGENT
 Today | Plan (Day, Week -> End Week) | Track | Study | Inbox      Claude Code:
 Week review stepper | Stats | Assistant | Hotkey capture          own token, Tier A
 bearplans CLI                                                     (no personal data)
      | ui click acts            | cli: typed y                    | --json / MCP
 ======== BEARPLANS SERVICE 127.0.0.1:8765 (the only writer of SQLite) ========
  GATEWAY -> TOOL REGISTRY (W1): tool x actor x tier  -------------> tool_events
  proposals -> Apply / Undo (ui, cli only) -> apply_receipts
  ASSISTANT (W2): router 8B -> read specialists -> answer or proposal
  JOBS RUNNER (W2): one model lane, priorities P0-P3, waits on battery
      MODEL LANE -> Ollama (qwen3:8b; 4B only after passing evals)
  LAYERS: W1 Today, Inbox, captures | W3 Study | W4 Motivation | W5 Review
  PROVIDERS: today_cards_* -> get_today | week_facts_* -> get_week_facts
 ==============================================================================
  CONNECTORS (W6): bCourses | Gmail one label | Slack (optional) | Calendar
    sync -> rules -> 8B extraction (no tools) -> source_suggestions -> Inbox
 ----------------------------- TASKS PAGE BOUNDARY ----------------------------
  copy_list_items -> Inbox tab and review step 7 -> "Copy all" -> you paste
```

Six workstreams designed the parts; an independent reviewer sent each back until it passed 11 checks, and an integration reviewer checked that they fit. This was research only: no code was changed.

## How the pieces connect

Eight shared rules hold the system together; every workstream uses the same names for them.

| Shared rule | What it means | Owner |
| --- | --- | --- |
| One service | Only the BearPlans service (127.0.0.1:8765) writes the SQLite database | W1 |
| One tool registry | Every tool has one row: read or write, which actors may call it, which agent tier | W1 |
| Propose, Apply, Undo | Anything you did not click yourself is a proposal with a receipt and Undo | W1 |
| `tool_events` | Append-only log of every call, with actor and origin (for example actor `user`, origin `connector:gmail`) | W1 |
| One model lane | All local-model calls go through one queue, one model at a time; background jobs wait on battery | W2 |
| One Inbox | Everything found by AI or connectors waits here; status lives only in `inbox_items` | W1 |
| Week facts | `get_week_facts` assembles code-computed numbers from every layer; AI may phrase them but never invents numbers | W5 |
| Today | One screen built from at most 6 cards (4 in exam week) by plain rules, no model | W1 |

**Who may do what**

| Actor | Who | Can Apply or Undo? |
| --- | --- | --- |
| `ui` | You, in the app | Yes |
| `cli` | You, in Terminal | Yes, after typing `y` |
| `local_model` | The Qwen assistant | No, proposes only |
| `job` | A background job | No |
| `connector` | bCourses, Gmail, Slack, Calendar adapters | No, posts to the Inbox |
| `agent` | Claude Code with its own token | No. Tier A (default) sees no personal data and may propose only new focus targets |

**Who owns which data**

| Workstream | Owns |
| --- | --- |
| W1 Core spine | Focus targets (existing tasks), projects, plans, proposals, receipts, `tool_events`, captures, `inbox_items`, settings |
| W2 AI runtime | Jobs queue, assistant runs, eval passes, model settings |
| W3 Study | Study sources, cards, FSRS state, review sessions, recall checks, exams |
| W4 Motivation | Timer sessions, trees, coins, shop, chain (streak) marks, habits, focus ratings, check-ins |
| W5 Planning and review | Closed weeks, carryover, estimates, capacity, shutdowns, weekly reviews, week facts cache |
| W6 Connections | bCourses, Google and Gmail data, source messages, `source_suggestions` (content only), copy list |

**The Tasks page boundary.** BearPlans “tasks” stay as focus targets (what you focus on, like “CogSci 1: chapter 5 reading”). There is no BearPlans todo list, no priorities and no reminders. Deadlines and errands go to the Copy to Tasks list, which has no done box, and you paste them yourself. Google Tasks sync is paused by recommendation; the BearPlans calendar write for timed focus blocks stays.

**How a fact moves end to end**

1. **An announcement becomes study.** bCourses sync (every 2 hours while plugged in, GET only) finds “Midterm 2 Thursday March 11”. A rule reads the date; if rules fail, the 8B fills a form with no tools and code checks the quote. One Inbox item and a “Course news” card appear. You press Accept, which runs `save_exam`. Seven days before, an exam overlay adds extra reviews and pauses new cards two days before. Each review runs on the timer under “Review: CogSci 1”. Your Sunday review shows “exams in the next 21 days: 1”.
2. **A focus session becomes cards and progress.** You start a 45-minute countdown on a reading. When it ends, a tree grows and coins are paid (capped at 180 a day). A two-tap rating follows, which never pays coins, then a recall check where you write 1 to 3 cards in your own words. The day counts toward your chain, and the minutes appear in week facts.
3. **A captured thought finds its home.** The hotkey or `bearplans capture` saves “email prof about extension”. Rules suggest a destination but never act. At your 9 PM shutdown or in the review’s Get Clear step you sort it: a todo goes to the Copy to Tasks list, study work becomes a focus target, and a question becomes a card or a review note.

## A day and a week with the system

These show the finished system. “Stage” says when each moment first works (see Build order in the Workstreams section).

**A normal class day (a spring Tuesday)**

| Time | Moment | Where | Workstream | Stage |
| --- | --- | --- | --- | --- |
| 8:30 | Today shows focus targets, “18 cards due”, “Chain 12 days”, the capacity bar; or `bearplans today` | Today, CLI | W1, W3, W4, W5 | 4 (CLI 2) |
| 9:20 | 50-minute focus on the reading | Track | W4 | Now |
| 10:10 | Rating, recall check, 2 new cards | End-of-session sheet | W4, W3 | 1 |
| 10:15 | 12-minute review session | Study | W3, W4 | 1 |
| 10:30 | “Looks done. Confirm?” habit card | Today | W4 | 6 |
| 11:00 | Hotkey capture: “ask GSI about figure 5.3” | Hotkey window | W1 | 4 |
| 13:00 | Quick review between classes | `bearplans study review --quick` | W3, W2 | 3 |
| 15:00 | Course news: “Midterm 2 on Thu Mar 11”, you Apply | Today, Inbox | W6, W1, W3 | 5 |
| 19:00 | You paste lecture notes; card questions draft while plugged in | Study | W3, W2 | 6 |
| 21:00 | Two-minute shutdown, then Inbox sorting | Today, Inbox | W5, W1 | 6 |
| 23:20 | Wind-down: “no coins tonight” | Track | W4 | 2 |

**A normal week, ending with the Sunday 6 PM review**

Monday shows a fresh-start card (“New week. Adjust one habit?”). At 5:30 PM Sunday the week facts are prepared, with an optional AI summary draft if the laptop is plugged in. At 6 PM the review opens from End Week (Plan, then Week) or from the Today review card, which stays until Wednesday. CLI: `bearplans review week`. No coins are paid for reviews.

| Step | What you do | Owner | Minutes |
| --- | --- | --- | --- |
| 1 Get Clear | Empty Found, Waiting and captures | W1 | 3 |
| 2 Look back | Seven fact sections, optional draft summary | W5 | 2 |
| 3 Reflect | Three prompts, all skippable | W5 | 3 |
| 4 Motivation | Check-in every 2 weeks, chain passes | W4 | 2 |
| 5 Close | The existing End Week | W5 | 0.5 |
| 6 Triage | Keep, Shrink, Drop or Copy to Tasks for unfinished work | W5 | 3 |
| 7 Next week | “Copy all” for the Tasks page, plan review sessions, capacity bar | W5, W6, W3 | 2 |
| 8 Usefulness | Rate the review 1 to 5 | W5 | 0.5 |

Until the guided review ships (Stage 3), Sundays from **Dec 27** use a no-build “Sunday script”: Stats, End Week preview, close, two questions, and a Tasks page check.

**Exam week (midterm on Thursday March 11)**

| When | Moment | Workstream |
| --- | --- | --- |
| 21 days before | “Plan backwards” proposal for practice exams | W3 |
| 7 days before | Today shows at most 4 cards, study first; other courses’ undated items snooze; that course syncs hourly | W1, W3, W6 |
| 7 days before | Exam mode offered: 10 minutes or any review counts as an active day; habits go “tiny only” | W4 |
| During reviews | Background model jobs wait so the laptop stays fast | W2 |
| Sunday before | Step 7 offers lighter exam days | W5 |
| 3 to 1 days before | Extra reviews; new cards pause; light review the day before | W3 |
| After | “Exam done. Plan a rest day?” and score vs your prediction | W4, W3 |

## Workstreams and build order

Six workstreams, built in stages so the highest-scoring layers (study, rewards, review) come before the AI runtime. Efforts are focused days, already doubled because earlier estimates ran about 2x low. Dates assume 2 focused days a week in term, 4 in breaks, and a summer 2027 internship.

| Stage | Ends around | Main milestones | Days | Usable by the end |
| --- | --- | --- | --- | --- |
| 0 Start without building | Jan 3 to 5, 2027 | Phase 0 (gates), W2-M1, W3-M0, W4-M0, W5-M0 | 6.5-9.5 | First Sunday review by script on Dec 27 |
| 1 Honest chain and flashcards | early Mar to early Apr 2027 | W1-M8a, W4-M1, W3-M1, W4-M3, W3-M2 | 22.5-30 | Chain, cards before midterms, rating, recall check |
| 2 Read spine and week facts | late May to late Jul 2027 | Phase 1, W5-M1, W4-M2, W5-M7 | 24-29 | Read-only CLI, real week facts, coin cap and hide switch |
| 3 Safe writes and guided review | Dec 2027 to Feb 2028 | Phase 2, W1-M1/M2/M3/M6/M7a, W6-M0, W5-M2, W5-M3 | 49.5-61.5 | Undo for all writes, audit log, Inbox, copy list, 8-step review. Core path done |
| 4 Today, capture, exams, habits | spring to fall 2028 | W1-M4/M5/M7b/M8b, W3-M3/M4/M6a, W4-M4 | 39-54.5 | Today screen, hotkey, exam overlay, habits |
| 5 Local AI and bCourses | fall 2028 to spring 2029 | W2-M2/M3/M5/M6, W6-M1 to M4, M6, M7, W5-M4 | 52-72 | Model lane, evals, course news, capacity bar |
| 6 AI drafts and polish | 2029 | W2-M4/M7, W3-M5/M6b, W4-M5/M7, W5-M5/M6 | 32-46 | Card drafts, shutdown, detected check-ins, exam mode |
| 7 Optional | When you choose | W4-M6/M8/M9, W6-M5, W6-M8, W2-M8 | 30-42 | Learning rewards, Gmail, agent tiers, MCP |

Total 255.5 to 344.5 days, about 251 to 347 after merging overlaps and adding gap work. Without an internship the core path lands August to November 2027. Stages 4 to 7 are a menu, not a promise. Full milestone details, tables owned and tests are in the workstream files in `design/`.

### W1 Core spine and surfaces (33-47 days)

One door with a permission table, one Inbox with one shared form, and a Today screen built from cards by plain rules. Only `ui` and `cli` can Apply.

**W1-M1 Registry fields and permission check (3-4 days)**

- [ ] Add actor, tier and field-allowlist fields to the tool registry; fill every W1 row
- [ ] Gateway checks actor, tier and fields, logs `denied`; add `get_service_health` and `list_tools`
- [ ] Write suite S17 covering every actor, tool and tier pair

Done when: S17 passes 100% and the existing 30-case eval still scores 30/30 with 0 unauthorized changes.

**W1-M2 Actor identity in the audit log (2-3 days)**

- [ ] Add `origin` and `surface` columns in the same migration that creates `tool_events`
- [ ] Map tokens to actor, name and tier; ignore `BEARPLANS_ACTOR` for identity

Done when: an agent token calling `apply_proposal` is refused (403) with a `denied` row, a CLI token can apply, and all six actors log their exact actor value.

**W1-M3 Stored proposals and one receipt store (5-7 days)**

- [ ] Migration for `proposals` and `apply_receipts` with no-edit triggers, plus a gate row
- [ ] Route all proposals through `proposals`; 24-hour expiry for agent proposals

Done when: old receipts still read after upgrade, stale or expired proposals are refused, Undo works, and the 21st waiting proposal from one actor is refused.

**W1-M4 Capture inbox (7-10 days)**

- [ ] Migration for `captures` plus a gate row
- [ ] Capture box on Today and `bearplans capture "..."`
- [ ] Captures tab: sort to focus target, keep, trash or Copy to Tasks; rules-only guess

Done when: Today and CLI captures show in one list, sorting makes one focus target with Undo, trash purges after 30 days, and no capture creates a coin.

**W1-M5 Global capture hotkey (2-3 days)**

- [ ] Register a global shortcut in the Electron app that opens a one-line capture window

Done when: a manual Mac check shows hotkey, type, Enter lands a capture in the Inbox within 2 seconds.

**W1-M6 Inbox with Found and Waiting tabs (5-7 days)**

- [ ] Migration for `inbox_items`; `inbox_post`, `inbox_accept`, `inbox_dismiss`, `inbox_snooze`
- [ ] Found and Waiting tabs, plain-text rendering, bundles, the Get Clear panel

Done when: S19 passes, an `<img>` or Markdown link in a title shows as plain text, a repeated item makes one row, and `source_suggestions` has no status column.

**W1-M7 Today screen (5-8 days; M7a card type 0.5 day in Stage 3)**

- [ ] `TodayCard` type and `get_today` rules; `today_impressions` log
- [ ] Today becomes the landing screen; Feed redirects; Plan’s “Today” tab becomes “Day”

Done when: S18 passes on 20 fixture days with p95 at or under 300 ms, and tests cover the 6-card cap, the exam cap of 4 and the Sunday review card.

**W1-M8 Settings, history, standing targets, capture facts (4-5 days; M8a in Stage 1)**

- [ ] One migration for `app_settings` (including term dates) and `tasks.standing`
- [ ] `week_facts_capture`, `list_tool_events`, `history`

Done when: capture facts match an independent count over 10 synthetic weeks, an agent cannot change settings, and a standing target never counts as missed.

**W1-M9 (optional) Capture guess model and areas (3-5 days)**

- [ ] Measure the rules hit rate on 60 captures; add an 8B guess only if under 80%

Done when: a review file records the hit rate and, if a model is added, S16 passes 3 of 3 runs.

### W2 AI runtime and interfaces (33-49 days)

One model lane for all local AI: chat comes first, background jobs pause on battery, and only one model is loaded at a time. Rules first, then the 8B; the 4B takes a job only after passing that job’s evals 3 of 3 runs. Of 17 jobs, 7 need no model. Ollama being off is normal, not an error. It also fixes a real gap: today the job-application helper can call Ollama at the same time as the assistant.

**W2-M1 Runtime baseline (2-3 days)**

- [ ] Record memory, model digests and Ollama memory use per model at `num_ctx` 4,096 and 8,192
- [ ] Time 5 cold loads per model; measure battery drop over a 20-minute 8B run
- [ ] Test whether closing a request stops generation

Done when: a baseline review file lists memory, digests, 4 memory-use numbers, 10 cold-load times, battery drop in percent and a yes or no on cancel.

**W2-M2 Model lane and jobs runner (6-9 days)**

- [ ] Migration for `ai_jobs`, `assistant_runs`, `model_eval_passes` with a gate row
- [ ] Lane module: one lock, model grouping, unload on switch, chat cancels a job
- [ ] Move the job-application helper and assistant calls behind the lane
- [ ] Power gate and Ollama health gate; timeouts, retries and expiry

Done when: S20 passes 40/40 with a fake model and fake power source, and an upgrade test keeps every row of a database at migration 27.

**W2-M3 Structured-output kit (4-6 days)**

- [ ] `run_structured_job` with schema, token budget, untrusted-text wrapping and validators
- [ ] Job settings as fields on registry entries of kind `job`, not a second list
- [ ] Code-search test: no Ollama call outside the kit and the assistant

Done when: at least 40 validator tests pass (one malicious case each) and the code-search test passes.

**W2-M4 Router v10 and new specialists (5-8 days)**

- [ ] Add topics study, habits, week and inbox, and intents `checkin_habit` and `add_to_copy_list`
- [ ] Extend S1 to 60 cases and S2 with the new intents

Done when: on `qwen3:8b`, S0 scores at least 29/30 with 0 unauthorized writes in 2 runs, S1 picks the right tool at least 95% of the time, and S2 is schema-valid at least 99.5%.

**W2-M5 AI and jobs CLI commands (3-4 days)**

- [ ] `bearplans ai status`, `bearplans jobs list|show|cancel|pause|resume`, `bearplans ai eval`
- [ ] Exit codes 6 (model unavailable) and 7 (waiting for power)

Done when: at least 15 new CLI tests pass, and with Ollama stopped `bearplans ai status --json` returns `{"ollama": "off"}` with exit code 0 in under 3 seconds.

**W2-M6 Evals harness (6-8 days)**

- [ ] One runner for any suite on synthetic data, writing a JSON report
- [ ] Suites S20 (runner) and S21 (agent tiers)
- [ ] Digest pinning: a 4B job falls back to the 8B when its digest changes

Done when: the runner writes a JSON report for S20 and S21 and exits 0, and a test shows the 4B fallback after a digest change.

**W2-M7 First 4B trials (2-3 days)**

- [ ] Run the five candidate jobs’ suites on 4B and 8B, 3 runs each

Done when: a trials review file shows 5 jobs x 2 models x 3 runs with pass or fail and p95, and each passing job has a `model_eval_passes` row.

**W2-M8 (optional) MCP server (5-8 days)**

- [ ] `bearplans mcp` over stdio, tool list from the registry filtered by tier
- [ ] Agent tokens and a 60-calls-a-minute limit; S21 with W6’s tier cases

Done when: S21 passes 200/200, and a recorded Claude Code session with a Tier A token on the demo database creates one `create_task` proposal that changes no other table.

### W3 Study layer (31.5-46.5 days, plus optional W3-M7)

One loop: notes and focus sessions become cards, FSRS (the spaced-repetition scheduler) decides what is due, and you review inside a normal focus session on the existing timer. Code owns every date; a small exam overlay adds reviews before an exam. Exam dates from bCourses or Gmail arrive as Inbox suggestions that you Apply. AI only drafts questions with a quote from your notes, you write the answers, and that step comes last. Success means retention near 90% and reviewing that continues after the first midterm.

**W3-M0 Readiness check (0.5 day)**

- [ ] Count open user gates, confirm migration numbers with W4 and W1, and pin the py-fsrs version

Done when: `docs/PROGRESS.md` has a dated line with gate count, migration number and py-fsrs version.

**W3-M1 Cards, FSRS and review view (8-11 days)**

Status Dec 19: a first slice is built on the Dec 18 branch (migration 0028: `study_cards` with FSRS state in JSON, `study_reviews`, `study_operations`; manual cards, due queue, four ratings, archive). Still to do: topics, card kinds, card status, CSV import, intervals on the buttons, retention 0.9 set in code, the 200-review check and the actor refusal. About 5 to 8 days left; the next migration is 0029.

- [ ] Migration for topics, cards, FSRS state, review sessions, review log, exams and exam topics, plus a gate row
- [ ] `backend/domain/study.py` owns all study SQL
- [ ] Manual question and cloze (fill-in-the-blank) cards; edit, flag, suspend; CSV import
- [ ] Review view with four ratings that show the next interval
- [ ] Register W3-M1 tools with their actors and tiers

Done when: 40 or more study tests pass, including 200 reviews with 100% the same due dates as py-fsrs; an upgrade keeps every row; and `record_review` is refused for the local model, agents and jobs.

**W3-M2 Review sessions and recall check (4-6 days)**

- [ ] Standing focus target per course (“Review: CogSci 1”); `start_review_session`; quick mode
- [ ] Recall panel after focus sessions and `save_recall_check`
- [ ] `get_study_stats` and `get_active_review_session`

Done when: a fake-clock test rates 12 cards in a 10-minute countdown and finds 12 review rows on one timer session; skipping the recall check still grows the tree; and quick sessions are counted.

**W3-M3 Exams, Phase C dates, exam window and planner (6-9 days)**

- [ ] Exam entry in the app and CLI, countdown card, readiness and topic coverage
- [ ] `save_exam` and `set_exam_topics` from accepted Inbox suggestions
- [ ] `get_exam_window` and `plan_exam_reviews`

Done when: in 20 cases a suggestion for an existing exam shows a “move” preview and changes nothing before you confirm; the window is right for 10 fixture exams; a 21-day plan has learn, relearn, 2 practice exams and a light review; and Undo removes every created target.

**W3-M4 Exam overlay and interleaving (3-5 days)**

- [ ] Extra reviews, new-card freeze, daily load ceiling, coverage flag; interleaving setting

Done when: overlay checks pass on 30 synthetic exams, and no two same-topic cards appear in a row when another topic is available.

**W3-M5 Sources and AI question drafting (7-10 days)**

- [ ] Only start after 4 weeks of reviewing at least 4 days a week
- [ ] Study sources, chunker and highlight-to-cloze; `get_source_chunk` and `store_card_drafts`
- [ ] `draft_card_questions` on the 8B with a quote check; draft view; evals S3, S4, S6, S7, S30, S32

Done when: S4 reaches 90% or more, S32 passes 100%, S7 p95 is at or under 25 seconds, and a test proves no draft becomes a card without your Accept.

**W3-M6 Metrics, week facts, scheduler fitting (3-5 days; M6a in Stage 4)**

- [ ] `week_facts_study`, `today_cards_study`, `review_step_study_plan`, Stats; `fit_scheduler_params`; `plan_week_reviews`

Done when: every study fact matches an independent count over 10 synthetic weeks, and a fitted-parameters proposal applied then undone restores the old values.

**W3-M7 (optional) Support check and course suspend (2-4 days)**

- [ ] `check_card_support` with suite S31; `suspend_course_cards`

Done when: S31 passes 3 of 3 runs or the job is marked “not shipped”, and suspending 300 cards applies and undoes in one step.

### W4 Motivation layer (46-59 days)

Fix the streak first. Today one day under 60 minutes of focus drops it to 0. It becomes a chain: 25 minutes of focus or one review session counts, with 2 free passes a week, rest days, a 48-hour repair, an exam or illness pause, and an “active days this term” count that never resets. Rewards inform more than they pay: focus coins are capped per day, and coins for learning, rest and comebacks come later only if your check-ins show the game still helps. Habits are small, anchored (“After I ...”) and forgiving, with at most 3 in training. A self-determination-theory check-in every 2 weeks is the test.

**W4-M0 Baseline (1 day)**

- [ ] Read-only script over 60 days of focus minutes, old-rule streaks, rebound and coins

Done when: a baseline review file holds 60 dated rows and the 4 baseline numbers.

**W4-M1 Chain fix (6-8 days)**

- [ ] `streak_marks` migration plus a gate row; rest-day and pause marks with Undo; the chain replaces both the interim “days focused, last 7 days” card from Dec 18 and the 60-minute streak
- [ ] Chain engine over daily minutes, review sessions and marks
- [ ] New streak API, chain card, Today and Stats UI with no “missed” dots and “active days this term”
- [ ] Copy check for banned words (“broke”, “lost your”, “failed”, “you must”, “missed”)

Done when: a 21-day fixture with a 2-pass week, a repair, a pause and rest gives the expected state every day, and the copy check finds 0 banned strings.

**W4-M2 Coin cap, hide switch, check-in, week facts (5-6 days)**

- [ ] Daily coin cap; optional wind-down rule (no coins after your evening time)
- [ ] `set_rewards_visibility` saved in app settings with dated on and off history (the Dec 18 switch uses browser storage only, so hidden weeks can’t be measured yet); covers Plan, Track, Stats and Forest
- [ ] Six-item check-in, `review_step_motivation`, `week_facts_focus` and `week_facts_rewards`

Done when: 240 minutes of sessions in a day award exactly 180 coins, hidden mode shows no coin, chain or tree on 4 screens, and a fixture week returns 11 focus and 5 reward facts.

**W4-M3 Focus ratings and insights (3 days)**

- [ ] Skippable two-tap rating sheet with a slot for W3’s recall check; `get_focus_insights` after 10 rated sessions

Done when: tests show a rating never changes coins and insights need 10 or more rated sessions.

**W4-M4 Habits, first version (9-11 days)**

- [ ] Habits, plans and check-ins tables with gate rows; 0-100 strength score; skip, pause; limit of 3 in training
- [ ] Habit check-in and fresh-start cards; detail view with a score chart; `week_facts_habits`
- [ ] Register habit tools; no habit tool open to outside agents

Done when: tests reproduce strength 31, 80, 96 and 99 after 7, 30, 60 and 90 perfect days, a 4th training habit is refused, and CLI and app check-ins give the same score.

**W4-M5 Event anchors and detected check-ins (3-4 days)**

- [ ] Jobs `habit_detect` and `exam_mode_suggest`; “Looks done. Confirm?” card

Done when: detection and exam cases pass 100%, and 0 habit check-ins are saved without your Apply.

**W4-M6 Learning and wellbeing rewards (7-9 days)**

- [ ] Only after 4 or more weeks of check-ins where pressure and guilt rose by no more than 1 point
- [ ] Rebuild the coin ledger into reward events with caps and pay-once rules; 6 new tree species

Done when: balances match before and after on a fixture with awards, purchases and corrections, and pay-once cases pass.

**W4-M7 AI habit-plan drafts (4-6 days)**

- [ ] Prompts, schemas and checks for if-then and coping-plan drafts; suites S40 and S41 from invented habits

Done when: S40 and S41 meet their thresholds in 3 of 3 runs on the 8B.

**W4-M8 Forest by course and week, term recap (6-8 days, later)**

- [ ] Grouped forest view and a term recap built from code numbers

Done when: 30 sessions across 3 projects and 4 weeks render as 3 x 4 groups with correct tree counts.

**W4-M9 Habit automaticity check and export (2-3 days)**

- [ ] Weekly four-question habit check for training habits; CSV export of chain, ratings and check-ins

Done when: 4 saved answers appear in the export under the right week.

### W5 Planning calibration and weekly review (52-57 days)

W5 makes plans realistic and closes the loop each week: a reality check on estimates, a daily capacity bar, a two-minute shutdown, the guided weekly review on End Week, `get_week_facts`, and carryover triage that can send real todos to the Copy to Tasks list. Almost all of it runs with no model; the one AI job, `draft_week_review` on the 8B, writes a summary with placeholders so it cannot write a number. A closed week never reopens, so review answers live in W5’s own tables. If time runs short, stop after W5-M2: the review works without AI.

**W5-M0 Sunday script (no build; Dec 19 to Jan 3)**

- [ ] Write the 5-step Sunday script in a note
- [ ] Run it on Dec 27 and Jan 3; record planned, done and carried counts and focus hours

Done when: two baseline rows (Dec 21 to 27 and Dec 28 to Jan 3) with all four numbers exist in the note.

**W5-M1 Week facts, cache and review tables (8 days)**

- [ ] One migration for weekly reviews, carryover reviews, planned minutes, review notes and the week facts cache
- [ ] `week_facts.py` and `week_facts_planning`; other sections return “not available”, never 0
- [ ] End Week keeps planned minutes in the same transaction
- [ ] Register `get_week_facts`, `get_review_status`, `add_review_note`, job `prepare_week_facts`; `bearplans review facts`

Done when: S51 passes 100% on 10 synthetic weeks, a missing section returns “not available”, a 13th fact is rejected, and planned minutes survive End Week.

**W5-M2 Review stepper with eight steps (12 days)**

- [ ] Stepper in End Week with eight slots (empty ones hidden) and a light mode
- [ ] Code-filled summary, reflection prompts, triage to carryover reviews, Copy to Tasks hook
- [ ] Review card on Today from Sunday 6 PM to Wednesday; answers lock after 48 hours

Done when: browser tests finish a full and a light review, skipping every prompt still saves, closed weeks are unchanged, and saved facts equal `get_week_facts` at that time.

**W5-M3 Reality check and estimate log (8 days)**

- [ ] One migration for the estimate log, capacity settings and shutdown tables
- [ ] `estimates.py`: similar past work, median and 80th-percentile time, cold start
- [ ] Task-editor chip (“most like this?”) and a calibration card in Stats; the estimate hook in W1’s task write

Done when: S50 history fixtures match 100%, your own estimate is always logged before any suggestion, and under 20 samples the chip says “Learning your pace (n/20)” with no number.

**W5-M4 Capacity bar and Today cards (8-10 days)**

- [ ] `capacity.py`: planned minutes, calibrated load, available time from your calendar, carry-risk line
- [ ] First-thing and capacity cards, capacity settings, step 7 uses the bar

Done when: S50 day fixtures match 100% (3 placements, 2 calendar events, 1 override), the bar has no red, and the learned suggestion equals the median of 4 fixture weeks.

**W5-M5 Daily shutdown (4-6 days; only after 3 of the first 4 guided reviews)**

- [ ] Shutdown on Today and `bearplans shutdown`: move items, reasons, first thing tomorrow, copy line; hidden on Sundays

Done when: the minimum path takes 2 taps and a typical one 8 or fewer, the next morning shows the first-thing card, and reasons appear in planning facts.

**W5-M6 AI review draft (6-7 days)**

- [ ] `draft_week_review` prompt, schema and checks; draft labelled “draft” with keep, edit or discard

Done when: the extended S5 suite passes 3 of 3 runs, the review shows the template when Ollama is stopped, and the draft job waits on battery.

**W5-M7 Other fact sections (about 1 day each, 6 days)**

- [ ] Plug in capture, focus, study, habits, rewards and connections as each ships

Done when: one contract test per section checks its shape, its key rule, the 12-fact cap and “not available”.

### W6 Connections and outside agents (37-52 days)

One pipe for every source: adapter, rules, the 8B with no tools only when rules fail, code checks, then content in `source_suggestions` and one item in W1’s Inbox. You Accept, the owner’s proposal appears, you Apply, and Undo works. Code, not the model, picks the destination: exam dates to W3, study work to a focus target if you choose, deadlines to the Copy to Tasks list, counts to week facts. Claude Code sees no personal data by default (Tier A “Builder”): it reads health, tool and AI status, works on a demo database, and may only propose a focus target. Tier B is designed but off.

**W6-M0 Boundary cleanup of today’s connections (4-6 days)**

- [ ] Migration for `copy_list_items` plus a gate row; `copy_list.py` to add, mark copied, hide, expire and render text
- [ ] bCourses assignments get “Copy to Tasks page” as the main action; a due-date change adds a “changed” line
- [ ] Calendar “Add as task” becomes “Focus on this”; a settings note recommends pausing Google Tasks sync
- [ ] The Inbox’s Copy to Tasks tab with Copy all, and `review_step_copy`

Done when: Copy on an assignment makes exactly one copy-list line and no focus target, the copy list has no done, priority or reminder column, rendered text matches a golden file, and a line hides 7 days after its date.

**W6-M1 Access spike (2-3 days; any time)**

- [ ] Check your Google Cloud publishing status, test Gmail read-only sign-in, count Canvas announcements and exam events in your calendars

Done when: the spike review file has its yes or no answers and counts, including exam events found in followed calendars.

**W6-M2 Source cache and Inbox wiring (7-9 days)**

- [ ] Migration for `source_messages`, `source_suggestions` (no status column) and `source_allowlist`, plus a gate row
- [ ] bCourses announcements and rules extractor inside the sync job; `inbox_post` for each new suggestion
- [ ] Use W1’s Inbox routes only; routing table as a code constant

Done when: “Midterm 2 is on Thursday, March 11” makes exactly one exam row and one Inbox item, re-syncing duplicates neither, every text column is 300 characters or less, a sync changes only the four expected tables, and a 30-announcement backfill posts one bundle per course.

**W6-M3 Quarantined extraction (5-7 days)**

- [ ] 8B extraction with `get_candidate_text` as the only input and `store_extracted_items` as the only output

Done when: S9 to S14 pass 3 of 3 runs on the 8B, a test proves the Ollama request has no `tools` key, and the extraction job is refused any other write tool.

**W6-M4 Exam detector, week facts, busy minutes (3-4 days)**

- [ ] Calendar exam scan by rules (suite S60); `week_facts_connections`; `get_calendar_busy_minutes` for W5’s capacity bar

Done when: S60 reaches precision 95% and recall 90% with 0 hits from unfollowed calendars, and a fixture week returns the five expected values.

**W6-M5 Gmail, one label (6-8 days; skip if Berkeley blocks it)**

- [ ] Read-only Gmail adapter for one label, posting through `inbox_post`

Done when: the fake-Gmail tests pass and one live check printed counts only.

**W6-M6 Destinations and Course news card (4-6 days)**

- [ ] `route_suggestion` per destination; `today_cards_connections` with Course news, pinned logistics and exam watch
- [ ] Plain-text rendering test

Done when: Accept, proposal, Apply creates exactly one record per destination and Undo removes it, Dismiss changes only the Inbox row, and one real week’s Inbox step took under 5 minutes.

**W6-M7 CLI, registry rows, retention (2-3 days)**

- [ ] Registry rows; `bearplans inbox` commands calling W1’s tools; `bearplans copylist --copy`; retention job and suite S61

Done when: dismissed content is gone after 30 days and source rows after 120, purging Gmail leaves zero rows, and S61 passes 100%.

**W6-M8 Agent tiers (4-6 days)**

- [ ] Agent policy with tier values and per-tool field allowlists, applied by the gateway to every agent call
- [ ] Deny rules for Claude Code as a second layer; S21 tier cases

Done when: S21 passes 100%, a contract test lists exactly the Tier A tools, and a recorded Claude Code session shows `bearplans proposals apply` refused by the service even with the deny rule removed.

**Optional:** W6-M9 Slack (5-8 days, only with admin approval) and W6-M10 MCP client spike (3-5 days).

## Review results per round

Every workstream passed all 11 checks; none was left failing. Round 1 failed all six, mostly on A2 (Spine): the six designers had used different names for the same tools, actors and tables. Rather than send six files back to drift again, a reconciler wrote one shared contracts file that settled 33 conflicts, and every redo followed it. A separate reviewer did each round.

Checks: A1 scope, A2 shared contracts, A3 fixed decisions, A4 plan quality, A5 measurement, A6 AI fit, A7 workflow, A8 evidence, A9 risks and opportunities, A10 readability, A11 decisions.

| Workstream | Round 1 | Round 2 | Round 3 | Result |
| --- | --- | --- | --- | --- |
| W1 Core spine | Failed A2, A10 | Failed A2 (one table row) | Passed 11/11 | Passed |
| W2 AI runtime | Failed A2, A6, A8, A10 | Passed 11/11 | Not needed | Passed |
| W3 Study | Failed A2, A10 | Passed 11/11 | Not needed | Passed |
| W4 Motivation | Failed A2, A10 | Passed 11/11 | Not needed | Passed |
| W5 Planning and review | Failed A2 | Passed 11/11 | Not needed | Passed |
| W6 Connections and agents | Failed A2 | Passed 11/11 | Not needed | Passed |

W2’s A8 failure was a real error: a wrong file citation and a wrong claim about the repo, both fixed and rechecked against the code. W1’s round-2 failure came from a correction I made to the contracts file after its redo started (letting a Tier B agent read Today), so its table was one row behind. Reviewers spot-checked 6 to 12 repo claims per workstream; all checked claims held after round 2. The round-2 reviews left only non-blocking notes, which the integration file assigns to an owner.

The redo round was interrupted once by a usage limit and restarted from the partly edited files.

## Integration review

The pieces fit after three rounds: the integration passed all 8 checks (architecture, flows, walkthroughs, gaps and overlaps, build order, fixed decisions, decisions, readability) with one minor gap left open. Round 1 failed 7 of 8 checks, mostly on flows that skipped steps and a build order that broke dependencies. Round 2 failed 2 (two broken dependencies and a self-experiment date that did not fit). Round 3 passed.

The integrator found 10 gaps that no workstream owned, 8 overlaps where two workstreams would build the same thing, and 13 order conflicts. The ones that matter most:

| Issue | Resolution | Owner |
| --- | --- | --- |
| Six user gates are open, but the limit is 3, and the design needs 17 to 21 migrations | Clear gates first (about 75 minutes of your time); one migration per milestone | W1, you |
| Study needs a course-to-project link that today forms only when you add a bCourses item | New tool `link_course_project` for “Turn Study on” | W6 |
| “Active days this term” needs term dates | Term start and end in settings, prefilled from bCourses | W1 |
| Your whole history lives in one SQLite file | Daily local backup plus a restore test | W1 |
| The agent token was tested but only built in the optional MCP milestone | Issue agent tokens like the CLI token in Phase 2.5 | W2 |
| Three workstreams planned a proposal store | W1-M3 is the only one; the others are dropped (saves 2 to 3 days) | W1 |
| Five milestones each planned “10 synthetic weeks” of test data | One generator in W5-M1, reused everywhere (saves 3 to 5 days) | W5 |
| Three different “exam” states | Exam window decides what shows, exam mode sets chain rules, override is your click | W3, W4, W5 |
| Flashcards needed the timer’s “session finished” event before the audit log exists | The end-of-session sheet passes it directly until then | W4, W3 |

**Still open (minor):** the estimate hook in W1’s task write and the planned-minutes copy at End Week have no W1 milestone. About 1 day; assign both to W5-M1 and W5-M3 when building.

## Open decisions for you

Ten decisions, merged from all six workstreams; my suggestion is after each.

1. **Layers first or AI runtime first?** Layers first (chain, flashcards, review). They scored higher (study 4.05, rewards 3.95, review 3.80 vs local AI 3.50) and need no model. This moves several workstreams’ own dates later.
2. **Plan one hands-on session for the 9 put-off checks?** Yes: about 2 to 3 hours for G-05, G-06, G-14, G-16, G-18, G-19, G-20 and the G-12 sub-check, after the Dec 18 branch passes a full test run. The same session starts G-04, which needs seven days of real use (about 5 minutes a day).
3. **Today as the landing screen, one Inbox with a Copy to Tasks tab, Study as its own screen?** Yes. Plan shows only a count of copy-list lines.
4. **Copy as the main bCourses button, deadlines to the copy list, pause Google Tasks sync, keep the calendar write?** Yes, and look again after a month.
5. **Close the week in the 6 PM review, lock answers after 48 hours, no coins for reviews?** Yes.
6. **The new chain rules** (25 minutes or one review counts, 2 passes a week, wind-down, “active days this term”)? Yes.
7. **Self-experiments?** One at a time: an 8-week “hide rewards” test in fall 2027, then quiz and interleaving tests in 2028. Summer has no classes, so it is a weak time to measure.
8. **No model jobs on battery, chat can stop a job, jobs wait during reviews, Sunday 5:30 PM draft only when plugged in?** Yes.
9. **AI card drafting?** Questions only, after 4 weeks of manual reviewing.
10. **Outside agents?** Claude Code on Tier A (no personal data); Tier B stays off; MCP only after a month of using the CLI.

**Limitations of the whole system:** its size (decide again after the core path), one laptop, deadlines pasted by hand, evidence from one person (you), the 8B needs the charger, about 35 test suites to maintain, skipped reviews break the weekly loop, and Gmail may be blocked by Berkeley.

**Opportunities:** portfolio evidence for AI engineering and consulting roles (local LLM pipeline, permissions, evals), your own learning data for CogSci and Data Science projects, a public demo on the demo database, and calmer exam weeks.

## Update check: Dec 18 code (checked Dec 19)

Your Dec 18 work is on branch `review/dec18-atelier-rewards` (8 commits, not yet merged into `main`). It builds part of three milestones early, with some names and rules that differ from this design. Nothing in it lets the model write, adds a todo feature or sends new data off the laptop.

| Change | Maps to | Status |
| --- | --- | --- |
| Manual study cards, due queue, FSRS review (migration 0028; `fsrs==6.3.4`) | W3-M1 | Partly: no topics, card kinds, card status, CSV import, intervals on buttons, 200-review check or actor refusal |
| Read-only `bearplans_cli.py` (`tools`, `status`, `tasks`) | Phase 1.4 | Partly, different: needs `--port`, other exit codes, no registry or `bearplans` command |
| Hide rewards switch | W4-M2 | Partly, different: saved in browser storage, so hidden weeks cannot be measured; no coin cap or check-in |
| “Days focused, last 7 days” card | W4-M1 | Different: display only; the 60-minute streak rule is unchanged |
| Chat and Study no longer wake Google sync; assistant read scope enforced | Shared rules, Phase 1.1 | Covered |
| Synthetic bCourses proof checks | W6-M2, W6-M3 | Groundwork only; the access spike was not run |
| Gates | Phase 0.1 | 0 counted, but by deferral: 6 deferred plus G-19 and G-20, 9 hands-on checks still unverified |

**Design changes made on Dec 19 (you approved them)**

1. Contracts: use the code’s study table names (`study_cards` with FSRS state in JSON, `study_reviews`, `study_operations`); the next free migration is 0029, not 0028.
2. W3: mark the manual-card slice done; add a follow-up migration for topic, kind, status and review session; set retention 0.9 in code with a test; add a practice path for cards that are not due.
3. W4: treat “days focused” as interim until the chain replaces both labels; move Hide rewards into app settings with dated history.
4. CLI plan: build Phase 1.4 on `bearplans_cli.py` and settle exit codes, port discovery and the `bearplans` command once.
5. Connections plan and W6: change C.1’s migration to the next free number; reuse `source_proof.py` as the check after 8B extraction.
6. Integration: record that part of W3-M1 shipped before the chain; decision 2 becomes “plan one hands-on session for the 9 deferred checks before the alpha”.

**Still missing for the core path, first:** a full green check and merge of this branch; the Sunday script for Dec 27; the chain fix (W4-M0, W4-M1); app settings and standing targets (W1-M8a); the rest of W3-M1, then study sessions and the recall check. Details: `design/update-check-2026-12-19.md`.

## Sources

This design builds on the [BearPlans second brain overview](overview.md) (seven researched approaches with scores and sources) and the [Local AI and CLI assistant plan](local-ai-cli-plan.md) (Phases 0 to 6 and Phase C connections). Their web sources are listed there.

Working files, all in `design/` next to this file:

- `00-brief.md`: the shared brief and the 11 acceptance checks
- `01-contracts.md`: the one list of tool names, actors, data owners, jobs, agent tiers and a glossary
- `W1-core-spine.md` to `W6-connections-agents.md`: each workstream’s full design, about 4,800 words each, with measurement, risks and sources
- `02-integration.md`: architecture, traced flows, walkthroughs, build order, gaps and overlaps
- `reviews/`: every review round and every response

Repository: samueldotrung03/Episteme\_Bearplan at commit 7298f8e (Dec 15), read only. Web use in this round was light: the py-fsrs package page and Claude Code’s permissions documentation. Claims are labeled in the workstream files as repo, earlier research, plan, web or inferred.
