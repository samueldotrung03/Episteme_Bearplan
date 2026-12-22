# 02 Integration: how the six workstreams become one BearPlans system (2026-12-18, round 2)

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

Design only. Names follow `01-contracts.md` (with "Round 2 corrections"). Labels: [W1]..[W6], [contracts], [plan] (`local-ai-cli-plan.md`, `connections-plan.md`), [repo: path], [inferred] my judgement.

**Words.** *Focused day*: 4-5 hours of work. *Stage*: milestones that give something usable. *Provider*: a layer's function for Today cards, week facts or a review panel. *Receipt*: saved record of an applied change, for Undo. *Standing target*: focus target with no deadline, never "missed". *Fixture*: made-up test data. *Model lane*: the one queue for local-model calls. *P0-P3*: job priority (chat, he is waiting, background, maintenance). *Evals harness*: W2's runner for test suites. *Tier A/B*: what an outside agent may see; A (default) has no personal data, B is designed but off. Others: contracts section 8.

---

## 1. The answer in one paragraph

BearPlans becomes one local "second brain" with **one door**: the app, the CLI, the local Qwen3 model, jobs, connectors and Claude Code reach data only through the BearPlans service and its tool registry [W1]. Each layer feeds the next: an announcement becomes an exam date, which shapes which cards are due; due cards become a Today card; finishing them keeps the chain alive; all of it lands as numbers in the Sunday 6 PM review [W3-W6]. It should feel calm: one Today screen, one Inbox, one Study screen, a timer, a 16-minute review. The AI only drafts; he presses Apply, and Undo is always there [contracts]. Todos go to a "Copy to Tasks" list he pastes himself [W6]. The catch: the full design is about **251-347 focused days**. The core path (Stages 0-3, **102.5-130 days**) is usable around **December 2027 to February 2028** with a summer internship; the first wins (Sunday script, honest chain, flashcards) come in spring 2027.

---

## 2. Whole-system architecture

```
 SURFACES (Samuel)                                                     OUTSIDE AGENT
 Today (W1) | Plan: Day, Week -> End Week (W1, W5) | Track (W4) | Study (W3)  Claude Code:
 Inbox (W1): Captures | Found | Waiting | Copy to Tasks tab (W6 list)       agent token,
 Stats (W1) | Assistant (W2) | Week review stepper (W5), from Today or End Week Tier A (W6),
 Hotkey window + Today capture box --capture--> captures (W1)               --profile demo
 bearplans CLI (W2)                                                         database (W2)
      | ui: a click acts          | cli: typed y                    | --json / MCP stdio
 ======= BEARPLANS SERVICE 127.0.0.1:8765 (one process, the only writer of SQLite) =======
  GATEWAY -> TOOL REGISTRY (W1): kind x actor x tier x fields --> tool_events
    reads | his own writes | posts -> inbox_items or owner draft rows
    proposals (W1) -> Apply / Undo (ui, cli only) -> apply_receipts
  app_settings (W1): ai.*, agent.*, term.*, motivation.*
  ASSISTANT (W2): router 8B -> read specialists (max 4 reads) -> answer or proposal
  JOBS RUNNER (W2): ai_jobs P0 > P1 > P2 > P3; model jobs wait on battery; Ollama gate
    MODEL LANE ------> Ollama 127.0.0.1:11434 (qwen3:8b; 4B only with a pass row)
    EVALS HARNESS (W2) -> model_eval_passes (pinned digest) -> get_ai_status
  LAYERS own their tables: W1 captures, inbox_items | W3 | W4 | W5
  PROVIDERS: today_cards_* -> get_today | week_facts_* -> get_week_facts | review_step_*
 =========================================================================================
  CONNECTORS (W6). Read: bCourses | Gmail one label | Slack (optional) | Google Calendar
    sync_source -> job:source_sync (rules) -> enqueue_ai_job -> job:extract_items (8B,
    no tools) -> store_extracted_items -> source_suggestions + inbox_post
  Kept write: timed focus targets -> BearPlans calendar events (30-minute reminder)
  Paused: Google Tasks sync
 ------------------------------------ TASKS PAGE BOUNDARY ---------------------------------
  copy_list_items (W6) -> Inbox tab, review step 7 -> "Copy all" -> he pastes (no API)
```

The calendar write is an existing feature he chose [repo: `backend/domain/google_calendar.py`]: only focus-block titles and times leave the laptop (decision 4).

---

## 3. Data flow: how a fact moves end to end

### (a) A bCourses announcement: "Midterm 2 Thursday March 11"

| # | What happens | Tool or job (actor) | Data written | Owner |
|---|---|---|---|---|
| 1 | The 2-hour timer (plugged in) calls `sync_source`; GET only | `sync_source` -> `job:source_sync` | `source_messages` (no body) | W6 |
| 2 | A rule reads the date; code resolves 2027-03-11. If rules fail: `enqueue_ai_job(extract_items, ids)`; the 8B (no tools) reads `get_candidate_text` (memory only); code checks the quote | `job:source_sync`; else `job:extract_items` -> `store_extracted_items` | `source_suggestions` (kind `exam_date`, quote, link) | W6, W2 |
| 3 | One Inbox item; a repeat makes no new row | `inbox_post` (`connector:bcourses`) | `inbox_items` status `new` | W1 |
| 4 | "Course news" card: quote, Accept / Edit / Dismiss | `today_cards_connections` -> `get_today` | none | W6, W1 |
| 5 | Accept previews "Create exam CogSci 1 Midterm 2" (or "Move"); he applies | `inbox_accept` -> `route_suggestion` -> `save_exam` | `exams`, `apply_receipts`; `tool_events` actor `user`, origin `connector:bcourses` | W1, W6, W3 |
| 6 | Window opens Mar 4 (E-7). In-scope cards due after the exam get one extra review on Mar 8-10; no new cards Mar 9-10. The overlay changes only the queue, not `study_cards` due dates [inferred from W3 3.8, S33] | `get_exam_window`; overlay (code) | none until reviewed (`study_reviews.overlay_bump`) | W3 |
| 7 | Optional "Plan backwards": practice exams Mar 4 and 8, light review Mar 10 | `plan_exam_reviews` -> on Apply `create_task`, `assign_task_date` | `tasks`, placements, receipts | W3, W1 |
| 8a | Mar 4: exam-mode suggestion; Today: "Midterm in 7 days · 41 due · readiness Medium (model estimate)" | `job:exam_mode_suggest` -> `inbox_post`; `today_cards_study` | `inbox_items` (kind `exam_mode`) | W4, W3 |
| 8b | He accepts: `set_pause` (mode exam) runs as his click, with Undo | `inbox_accept` -> `set_pause` (actor `user`) | `streak_marks`, `apply_receipts` | W1, W4 |
| 9 | Review: countdown on standing target "Review: CogSci 1" | `start_review_session`, `record_review` | `review_sessions`, `study_reviews`, `study_cards` (updated Dec 19 to match the Dec 18 code), `timer_sessions` | W3, W4 |
| 10 | Sun Mar 7: "exams next 21 days: 1", lighter exam days offered. Sun Mar 14: `week_type = exam`, light review | `week_facts_study`, `_connections`, `set_capacity` | `week_facts_cache` (`store_week_facts_cache`), `weekly_reviews.facts_json` | W5 |

### (b) A focus session -> recall check -> cards -> chain -> week facts

| # | What happens | Tool (actor) | Data | Owner |
|---|---|---|---|---|
| 1 | First card: focus target "CogSci 1: chapter 5 reading" | `get_today`, `get_capacity` | none | W1, W5 |
| 2 | Start -> 45-minute countdown in Track | `start_timer` (ui click) | `timer_sessions`, `timer_intervals` | W4 |
| 3 | Ends `completed`: tree grows, 45 coins (cap 180 a day) | `finish_timer` | `trees`, `coin_ledger`; `tool_events` (session signal) | W4 |
| 4 | Two-tap rating; never pays coins | `rate_focus_session` | `focus_session_ratings` | W4 |
| 5 | Recall check below it: brain-dump, 1-3 cards in his words | `save_recall_check` | `recall_checks`, `study_cards` (origin `recall_check`) | W3 |
| 6 | Day "active" (chain engine); anchored habit card moves up among W4's cards; a clear habit match becomes a waiting check-in | `job:habit_detect` -> `checkin_habit` proposal + `inbox_post` | `proposals`, `inbox_items`; `habit_checkins` only after Apply | W4, W1 |
| 7 | The reality check later reads these minutes through W4's module; `record_estimate` (in W1's task write) logged the estimate at creation | none | none | W5, W4 |
| 8 | Sunday step 2 shows the numbers | `week_facts_focus`, `_rewards`, `_study`, `_planning` -> `get_week_facts` | `week_facts_cache` | W4, W3, W5 |

### (c) A captured thought -> Inbox -> focus target or Copy to Tasks

| # | What happens | Tool (actor) | Data | Owner |
|---|---|---|---|---|
| 1 | Hotkey: "email prof about extension" (or `bearplans capture`) | `capture` | `captures` status `new` | W1 |
| 2 | Rules pre-select a destination; never act | `job:capture_guess` | `captures.guess_json` | W1 |
| 3 | Sorted at the 9 PM shutdown or in Get Clear | `sort_capture` | `captures` status `sorted` | W1 |
| 4a | Errand = todo -> copy list; "Copy all" in the Inbox tab or step 7 | `add_to_copy_list`, `mark_copy_list_items` | `copy_list_items` (origin `capture`) | W6 |
| 4b | "Read ch. 6 before section" -> focus target on a day | `create_task`, `assign_task_date` | `tasks`, receipt | W1 |
| 4c | "Ask GSI about figure 5.3" -> card question or week note | `create_card` or `add_review_note` | `study_cards` or `review_notes` | W3, W5 |
| 5 | Sunday: "9 captures, 8 sorted"; "2 lines not copied" | `week_facts_capture`, `week_facts_connections` | `weekly_reviews.facts_json` | W1, W6 |

---

## 4. A day, a week and an exam week (end state)

"Stage" = when it first works (section 5). Dates are 2027 examples.

### A normal class day (spring Tuesday)

| Time | Moment | Where | Workstream | Stage |
|---|---|---|---|---|
| 8:30 | Today: focus targets, "18 cards due", "Chain 12 days", capacity bar, AI chip; `bearplans today` | Today, CLI | W1, W3, W4, W5, W2 | 4 (bar, chip 5; CLI 2) |
| 9:20 | 50-minute focus on the reading | Track | W4 | now |
| 10:10 | Rating, recall check, 2 cards | End-of-session sheet | W4, W3 | 1 |
| 10:15 | 12-minute review session | Study | W3, W4 | 1 |
| 10:30 | "Looks done. Confirm?" habit card | Today | W4 | 6 |
| 11:00 | Hotkey capture "ask GSI about figure 5.3" | Hotkey window | W1 | 4 |
| 13:00 | Quick review | `bearplans study review --quick` | W3, W2 | 3 |
| 15:00 | Course news: "Midterm 2 on Thu Mar 11" -> Apply | Today, Inbox | W6, W1, W3 | 5 |
| 19:00 | Pastes notes; card questions draft while plugged in | Study | W3, W2 | 6 |
| 21:00 | Shutdown, then Inbox sorting | Today, Inbox | W5, W6, W1 | 6 |
| 23:20 | Wind-down: "no coins tonight" | Track | W4 | 2 |

### A normal week, ending with the Sunday 6 PM review

| When | Moment | Where | Workstream | Stage |
|---|---|---|---|---|
| Monday | Fresh-start card: "New week. Adjust one habit?" | Today | W4 | 4 |
| Mon-Sat | Optional shutdown | Today | W5 | 6 |
| Midweek | Exam date accepted; drafts answered | Inbox, Study | W6, W3 | 5; 6 |
| Sun 17:30 | Week facts (computed on open until the runner, G10); `draft_week_review` if plugged in | Background (runner) | W5, W2 | 2; job 5; draft 6 |
| Sun 18:00 | Stepper on End Week (Plan -> Week); the Today review card (until Wednesday) opens it too | Plan, Today | W5, W1 | 3; card 4 |

| Step | What he does | Owner, provider | Min | Stage |
|---|---|---|---|---|
| 1 Get Clear | Found, waiting and captures to zero | W1, `get_inbox` | 3 | 3; captures 4 |
| 2 Look back | Seven fact sections; draft summary | W5, `get_week_facts` | 2 | 3; draft 6 |
| 3 Reflect | Three bank prompts, skippable | W5 | 3 | 3 |
| 4 Motivation | Check-in every 2 weeks; passes, bar; SRBAI taps | W4, `review_step_motivation` | 2 | 3; SRBAI 7 |
| 5 Close | The existing **End Week** | W5 | 0.5 | 3 |
| 6 Triage | Keep, Shrink, Drop or Copy to Tasks | W5 | 3 | 3 |
| 7 Next week | "Copy all"; "Plan review sessions"; capacity bar | W5, W6 `review_step_copy`, W3 `review_step_study_plan` | 2 | 3; 4; bar 5 |
| 8 Usefulness | 1-5 rating | W5 | 0.5 | 3 |

CLI: `bearplans review week`. No coins. Until Stage 3, from **Dec 27**, Sundays use the no-build "Sunday script" (Stats, End Week preview, close, two questions, Tasks page check) [W5].

### Exam week (midterm on Thursday March 11)

| When | Moment | Where | Workstream | Stage |
|---|---|---|---|---|
| E-21 (Feb 18) | "Plan backwards" proposal | Study, CLI | W3 | 4 |
| E-7 (Mar 4) | Today max 4 cards, study first; other courses' undated items snooze | Today, Inbox | W1, W3 | 4 |
| E-7 on | Hourly sync for this course; its `logistics`, `exam_scope` items pinned on Today | Today | W6 | 5 |
| E-7 | Exam mode offered; if accepted: 10 minutes or any review = active day, habits "tiny only" | Inbox, Today | W4 | 6 |
| Reviews | Background model jobs wait | runner | W2, W3 | 5 |
| Sun Mar 7 | Step 7 offers lighter exam days; the exam counts as busy | Week review | W5, W6 | 5 |
| Mar 8-13 | Exam week: shutdown shrinks to "first thing tomorrow" | Today | W5 | 6 |
| E-3 to E-1 | Extra reviews; new cards pause; E-1 light review | Study | W3 | 4 |
| After | "Exam done. Plan a rest day?"; score vs prediction | Today | W4, W3 | 6; 4 |
| Sun Mar 14 | Light review (7 min); Get Clear shows pre-exam items | Week review | W5, W1 | 3 |

---

## 5. Combined build order

**Assumptions.** 4 focused days a week in breaks, 2 in term [plan 5.0]; **default: a summer 2027 internship**, 1.5 a week in summer, about 120 days a year [inferred]. Spring 2027 about Jan 19 - May 14, break Mar 22-26 [inferred]. Workstream milestones replace Phases 3.1-3.3, 4, 5 and C; Phases 0-2 and 3.5 (1-2 days [inferred]) are added. Merges and gaps change only totals. Three splits keep their totals [inferred]: **W1-M8a** (`app_settings`, settings tools, `tasks.standing`; 1.5-2) / **W1-M8b** (rest; 2.5-3); **W1-M7a** (`TodayCard` type; 0.5) / **W1-M7b** (4.5-7.5); **W3-M6a** (study providers, `plan_week_reviews`; 2-3) / **W3-M6b** (Stats, fitting; 1-2). W5-M7's six plug-ins (1 day each) land with their providers.

```
St 0  Phase 0 (gates <= 3) -> W4-M0, W3-M0, W2-M1, W5-M0
St 1  W1-M8a -> W4-M1 chain -> W3-M1 cards -> W4-M3 sheet slot -> W3-M2 sessions, recall
St 2  Phase 1 registry + read CLI (rows for Stage 1 tools) -> W5-M1 week facts -> W4-M2 (+W5-M7 focus, rewards)
St 3  Phase 2.1 -> 2.2 tool_events (+W1-M2 columns) -> W1-M1 -> W1-M3 -> 2.3, 2.4, 2.6 -> 2.5 token + G9 -> W1-M2
      W1-M3 -> W1-M6 Inbox + Get Clear;  W1-M7a;  W6-M0 add_to_copy_list; its tab after W1-M6 (+G8)
      W5-M1 + W1-M6 + W1-M7a -> W5-M2 stepper;  W5-M3
St 4  W1-M3 + W6-M0 -> W1-M4 capture -> W1-M5, W1-M8b;  W1-M7b -> W4-M4 habits
      W3-M1 + W1-M6 -> W3-M3 exams (fixtures) -> W3-M4;  W3-M2 + W5-M1 -> W3-M6a
St 5  Phase 1 + W1-M8a -> W2-M2 -> W2-M3, W2-M5 -> W2-M6 (+G2)
      Phase 2 + W1-M3 + W1-M6 -> W6-M2 -> W6-M3 (+W2-M2/M3/M6), W6-M4, W6-M7
      W1-M6 + W3-M3 -> W6-M6;  W5-M3 + W6-M4 -> W5-M4
St 6  W2-M2/M6 -> W3-M5, W5-M6;  W4-M4 + W2 -> W4-M7, W4-M5 (+W1-M6, W1-M8b)
      W2-M4 (W3, W4-M4, W5-M1 tools);  W2-M7 after owners' suites;  W5-M5 after 3 of 4 reviews
St 7  W4-M6, W4-M8, W4-M9;  W6-M5 (W6-M1, W6-M3);  W6-M8 (CLI tiers), then W2-M8 if MCP, then W6-M8's MCP part
```

| Stage | Ends (internship) | Milestones | Effort (days) | Cumulative | Usable by the end |
|---|---|---|---|---|---|
| 0 Start without building | Jan 3-5, 2027 | Phase 0, W2-M1, W3-M0, W4-M0, W5-M0 | 6.5-9.5 | 6.5-9.5 | **Dec 27 first Sunday review** (script) |
| 1 Honest chain + flashcards | early Mar - early Apr 2027 | W1-M8a, W4-M1, W3-M1 (manual-card slice built Dec 18), W4-M3, W3-M2 | 22.5-30 (about 19.5-27 left) | 29-39.5 | Chain (Jan-Feb); cards (early Feb - Mar 10); rating, recall check |
| 2 Read spine, week facts, coin cap | late May - late Jul 2027 | Phase 1, W5-M1, W4-M2, W5-M7 (focus, rewards) | 24-29 | 53-68.5 | Read CLI; real week facts in the script; coin cap, hide switch, check-in (from Stats) |
| 3 Safe writes + guided review | Dec 2027 - Feb 2028 | Phase 2, W1-M1, W1-M2, W1-M3, W1-M6, W1-M7a, W6-M0, W5-M2, W5-M3 | 49.5-61.5 | 102.5-130 | Writes with Undo, audit log, Inbox, copy list, 8-step review, reality check. **Core path done** |
| 4 Today, capture, exams, habits | spring - fall 2028 | W1-M4, W1-M5, W1-M7b, W1-M8b, W3-M3, W3-M4, W3-M6a, W4-M4, W5-M7 (capture, study, habits) | 39-54.5 | 141.5-184.5 | Today, hotkey, exams, overlay, habits v1 |
| 5 Local AI + bCourses | fall 2028 - spring 2029 | W2-M2, W2-M3, W2-M5, W2-M6, Phase 3.5, W6-M1, W6-M2, W6-M3, W6-M4, W6-M6, W6-M7, W5-M4, W5-M7 (connections) | 52-72 | 193.5-256.5 | Model lane, evals, course news, capacity bar |
| 6 AI drafts and polish | 2029 | W2-M4, W2-M7, W3-M5, W3-M6b, W4-M5, W4-M7, W5-M5, W5-M6 | 32-46 | 225.5-302.5 | AI drafts, router v10, shutdown, detected check-ins, exam mode |
| 7 Later or optional | When chosen | W4-M6, W4-M8, W4-M9, W6-M5, W6-M8, W2-M8 | 30-42 | **255.5-344.5** | Stage B rewards, Gmail, agent tiers, MCP |

**Totals.** Workstreams (W1 33-47, W2 33-49, W3 31.5-46.5 without W3-M7, W4 46-59, W5 52-57, W6 37-52) plus Phases 0-2 (22-32) and 3.5 (1-2): **255.5-344.5**. Merges O1-O4 save 10-13 (2-3 + 3-5 + 4 + 1); gap work G2-G9 adds 8.5-12.5 (2-3 + 1 + 0.5 + 1-2 + 2-3 + 1-2 + 1): net about **251-347**. Optional extras (W1-M9, W3-M7, W6-M9, W6-M10) add 13-22.

**What this means.** Core path (Stages 0-3) without the internship: Aug-Nov 2027. Stages 4-7 fall in 2028-2029, possibly after graduation [inferred]: a menu, not a promise.

**Built out of order (updated Dec 19 to match the Dec 18 code).** Part of W3-M1 (manual cards, due queue, local FSRS review; migration 0028) shipped on branch `review/dec18-atelier-rewards`, before W1-M8a, W4-M1 and the Phase 1 registry; it is not merged, and its owner check G-20 is deferred. Accept the order: I5-2 no longer blocks. W3-M1's remainder (about 5-8 days: topics, kinds, status, CSV, intervals, S33) still follows W1-M8a and W4-M1. On Dec 21 a read-only slice of W4-M1 followed (`GET /api/chain`: 25 minutes or one saved review, two passes a week, no migration); rest days, repair and pauses still need `streak_marks`.

**Stage 1 budget.** 22.5-30 days (plus G3, G4: 1.5), about 19.5-27 left after the Dec 18 slice, against about 22 by Mar 7, 30 by Mar 28. At the top, W4-M3 slips to spring break, and with it the recall check and W3-M2's sessions; cards and the chain are protected for midterms.

**Re-orders against workstream plans** (decision 1; shared hours, higher layer scores): W2-M2/M3 (planned Jan-Feb 2027) to Stage 5; W4-M2 (winter break) to Stage 2; W4-M4/M5/M9 (spring 2027) to Stages 4/6/7; W2-M4/M7/M8 (spring-summer 2027) to Stages 6-7; W5-M2 to M4 (Feb-Mar 2027) to Stages 3 and 5; W6 (January to summer 2027) to Stages 3, 5, 7. The existing assistant keeps working.

---

## 6. Gaps, overlaps and order conflicts

### 6.1 Gaps (no workstream owns them)

| # | Gap | Resolution | Owner, stage | Days |
|---|---|---|---|---|
| G1 | Gate budget: 17-21 migrations [inferred]; limit 3 open. Updated Dec 19 to match the Dec 18 code: 0 counted gates by deferral (G-04, G-05, G-06, G-14, G-16, G-18 deferred, not passed), 9 owner checks unverified with G-19, G-20 and a G-12 sub-check [repo: branch `docs/GATES.md`] | One migration per milestone; one hands-on session for the 9 checks before the alpha (decision 2) | W1, Samuel | 0 |
| G2 | `--profile demo` database: named, never built | Seed from O2's generator | W2, St 5 | 2-3 |
| G3 | Course-to-project link forms only on bCourses Add [repo: `bcourses.py`]; W3 needs it | New tool `link_course_project` (his write; ui, cli) for "Turn Study on" | W6, St 1 | 1 |
| G4 | Term dates for "active days this term" and W3's suspend | `term.start`, `term.end` in W1-M8a's `app_settings`, prefilled from `source_courses.term` | W1, St 1 | 0.5 |
| G5 | Backup: history is one SQLite file | Daily local copy plus restore test | W1, St 3 | 1-2 |
| G6 | Sunday prompt: the card needs the app open | His Sunday routine reminds him | W5 | 0 |
| G7 | Term setup spread over four screens | "Term setup" mode in each term's first review | W5, St 4 | 2-3 |
| G8 | Copy-list screen: W6-M0 has only a spec, W6-M7 only `copylist --copy` (X5) | W6-M0 adds the Inbox tab (Copy all; after W1-M6) and `review_step_copy`; a browser test copies and marks 3 lines | W6, St 3 | 1-2 |
| G9 | Agent token: W1-M2 tests one, but only optional W2-M8 builds it | Issue agent tokens like Phase 2.5's CLI token; W6-M8, W2-M8 reuse them | W2, St 3 | 1 [inferred] |
| G10 | Jobs before the runner (St 5): `prepare_week_facts` (St 2), `capture_guess` rules (St 4) | Run in-process (code only) when the screen opens [inferred] | W5, W1 | 0 |

### 6.2 Overlaps

| # | Overlap | Resolution | Saves |
|---|---|---|---|
| O1 | Proposal store in Phase 2.1, Phase 4.1 and W1-M3 | W1-M3 replaces 2.1's interim store; drop 4.1 | 2-3 |
| O2 | "10 synthetic weeks" fixtures in five milestones | One generator in W5-M1 (first user); W2-M6, G2 reuse it | 3-5 |
| O3 | W5-M7 repeats providers' own tests | One test helper in W5-M1; W5-M7 to 2 days | about 4 |
| O4 | Tone checks in W1, W2, W4, W5 | One `tone_lint` (W4's list) | about 1 |
| O5 | CLI names `suggestions` vs `inbox`; `streak` | `inbox` (alias `suggestions`); `chain` (alias `streak`) | 0 |
| O6 | Three "exam" states (W3 window, W4 mode, W5 override) | Window: what shows; mode: chain rules; override: his click | 0 |
| O7 | Inbox expiry: W1 14 days vs W6 date + 7 | Producer's `expires_at` wins | 0 |
| O9 | `study_operations` (per-feature exact-retry receipts, no Undo; Dec 18 branch) vs W1 receipts (updated Dec 19 to match the Dec 18 code) | Accept as interim; W1-M3 absorbs it, as O1 does for proposals, and adds Undo to `create_card`, `update_card`, `set_card_status` | 0 |
| X6 | Copy-list home: Inbox tab (W1 3.9, D2) vs Plan section (W6 section 5, W6-M0) | Inbox tab plus step 7 panel; Plan shows a count and link (decision 3) | 0 |

### 6.3 Order conflicts resolved in section 5

| # | Conflict | Resolution |
|---|---|---|
| X1 | `tasks.standing`, `app_settings` in W1-M8 (Stage 6), needed by W3-M2, W4-M1, G4, W2-M2 | W1-M8a in Stage 1; W1-M8b in Stage 4 |
| X2 | W3-M2 needs W4-M3's sheet slot | W4-M3 in Stage 1 (W4's own plan) |
| X3 | W5-M2 needs `TodayCard` and the Get Clear panel | W1-M6, W1-M7a in Stage 3; the review card shows on Today from Stage 4; until then End Week opens the stepper |
| X4 | W3-M3 needs W6-M2/M6; W6-M6 needs W3-M3 | W3-M3 first: manual entry, fixture suggestions; real ones from Stage 5; W6-M6 uses W6 3.3 fallbacks until W3-M5 |
| X8 | Study providers only in W3-M6 (Stage 6) | W3-M6a in Stage 4 |
| X10 | W1-M6 needs W6 C.1; W6-M2 needs W1-M6 | W1-M6 first with fixture producers; its `source_suggestions` schema test runs at W6-M2 |
| X11 | W1-M2 needs agent tokens, W6 tier lists | G9 tokens; tiers from contracts section 6; W6-M8 later adds field allowlists |
| X12 | W4-M5 needs `list_tool_events` (W1-M8) | W1-M8b in Stage 4 |
| O8 | W3-M1, W4-M1, W4-M3, W1-M8a need the Phase 1 registry but ship first | Registry rows and refusal checks (W3-M1's `record_review` refusal) run when Phase 1 lands; W1-M8a's agent-token check at G9 |
| O9 | W1-M4, W5-M2 need `add_to_copy_list` | W6-M0's `add_to_copy_list` early in Stage 3; its tab after W1-M6 |
| X13 | W3-M2 (St 1) needs W4's session signal, a `finish_timer` row in `tool_events` (2.2, St 3) | Until 2.2, W4-M3's sheet passes `timer_session_id` and outcome in-process; then `list_tool_events` [inferred] |
| X14 | W1-M2's `origin`, `surface` must ship in the `tool_events` migration | Built in 2.2: one migration, one gate row |
| I5-2 | W3-M1 needs "W4 reward fix landed" (W4-M1 + W4-M2) | No longer blocks (updated Dec 19 to match the Dec 18 code): W3-M1's manual-card slice shipped first (migration 0028). Remainder reads as W4-M1; W4-M2 adds nothing W3 uses [inferred] |

### 6.4 Round-2 review mismatches (R1, R2 closed)

- **Actors:** R3 Tier B rows add agent; R5 `get_review_status` adds local model; R16 `get_week_facts` adds agent; R22 `inbox_post` actor `connector:<source>`.
- **New tools for contracts:** R9 `get_inbox_stats` (W1 read; ui, cli, job); R17 `store_week_facts_cache` (W5 post; job); G3 `link_course_project`.
- **Owner fixes:** W2: R4 (4B gated by `model_eval_passes`), R7 (agent rate), R8, R18, R19. W3: R6, R10-R13. W4: R14 (settle Stage B rewards at `finish_timer`), R15. W6: R20, R21.

**Count:** 10 gaps, 8 overlaps, 13 order conflicts, 20 open mismatches.

---

## 7. Open decisions for Samuel (merged, at most 10)

| # | Decision | Recommendation | Merges | Overrides (flag) |
|---|---|---|---|---|
| 1 | Layers first (chain, study, review) or AI runtime first? | **Layers first**: higher scores (study 4.05, reward 3.95, review 3.80 vs local AI 3.50, `00-brief.md`), no model needed | I5-2 reading | Timing in W2, W4, W5, W6; W6 D8 (W6-M0 in January) |
| 2 | Plan one hands-on session for the 9 deferred owner checks before the alpha (updated Dec 19 to match the Dec 18 code; was "clear the gate limit now") | **Yes**: about 2-3 hours for G-05, G-06, G-14, G-16, G-18, G-19, G-20 and the G-12 sub-check, after the Dec 18 branch passes a full `tools/check.py`; the session also starts G-04, which needs seven days of real use (5 minutes a day) | W3-M0 | - |
| 3 | Today as landing, one Inbox with a Copy to Tasks tab, Study top-level, rename the "Inbox" project | **Yes**; Plan shows a copy-list count only | W1 D1, D2, D4, D5; W3 D1 | W6 section 5, W6-M0 (copy list on Plan) |
| 4 | Copy as bCourses main button, deadlines to the copy list (expiry 7/30 days), pause Google Tasks sync, keep the calendar write | **Yes**; review after a month | W1 D6; W6 D1, D2, D6, D7 | - |
| 5 | Close the week at the 6 PM review, lock answers after 48 h, no review coins | **Yes** | W4 D8; W5 D1, D2, D7 | - |
| 6 | Chain: 25 min or one review, 2 passes, wind-down, "active days this term" | **Yes** | W4 D1, D2, D4, D7 | - |
| 7 | Self-experiments | **One at a time**: hide-rewards ABAB in fall 2027 (8 weeks; W4-M2 is Stage 2); quiz and interleaving in 2028, after W3-M3/M4 (Stage 4). Summer has no classes, so the free-choice metric is weak | W3 D6, D7; W4 D6 | W4 D6, W3 D7 ("this spring") |
| 8 | No model jobs on battery; chat may stop a job; hold jobs in reviews; 17:30 draft if plugged in, off until S5 passes | **Yes** | W2 D1, D2, D3, D7; W5 D5 | - |
| 9 | AI card drafting | **Questions only**, after 4 weeks of manual reviews | W3 D2 | - |
| 10 | Outside agents | **Claude Code on Tier A**; Tier B off; MCP after a month of CLI | W2 D6, W5 D6, W6 D3 | - |

The rest follow their file: W1 D7, D8; W2 D4, D5; W3 D3-D5; W4 D3, D5; W5 D3, D4; W6 D4, D5, D9. Two touch another workstream (flagged): **W1 D3** (one receipt store) moves W2's assistant onto W1's proposals, as O1 plans; **W5 D8** (goal layer) asks W1 for unestimated work after W5-M2.

---

## 8. Limitations and opportunities

**Limitations.** Size (re-decide after the core path); one laptop; deadlines pasted by hand [W6]; n = 1 evidence [W4][W5]; 8B needs the charger [W2]; about 35 suites; skipped reviews break the loop [W5]; Gmail may be blocked [W6].

**Opportunities.** Portfolio evidence for AI engineering and consulting [W1][W2][W6]; his own learning data for CogSci and Data Science [W3-W5]; a public demo (G2); calmer exam weeks.
