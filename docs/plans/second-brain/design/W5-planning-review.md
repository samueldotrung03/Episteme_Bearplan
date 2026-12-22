# W5: Planning calibration and reflection

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W5 assignment card](../../executive-assistant/teams/W5.md).

BearPlans AI system design, workstream W5. 2026-12-18, round 2. Design only; the repo was not changed. All names follow `01-contracts.md`.

**Small glossary** (P80, SRBAI, trigger, registry, schema, migration, gate row, digest, n-of-1: see `01-contracts.md` §8)
- **Reality check (outside view)**: correct a time guess using how long similar past work really took.
- **Reference class**: the group of similar past focus targets used for that comparison.
- **Capacity**: the focus minutes a day can realistically hold.
- **Carryover**: unfinished work moved from a closed week into the next one.
- **Standing target**: a focus target with no deadline that is never "missed" (`tasks.standing`, W1).
- **Stepper**: a screen that walks through steps one at a time.
- **Placeholder**: a slot like `{planning.targets_done}` the AI may write; code fills in the number.
- **Transaction**: database changes that all happen or none do.
- **Provider**: one layer's function that returns its own facts, cards or review panel.

---

## 1. Summary

1. W5 makes plans realistic and closes the loop each week: a **reality check** on estimates, a daily **capacity bar**, a **two-minute shutdown**, a **guided weekly review** on End Week (Sunday 6 PM), the **`get_week_facts`** read tool, and **carryover triage** that can send real todos to W6's **"Copy to Tasks page"** list.
2. Almost everything runs with **no model**. The one AI job, `draft_week_review` (8B), writes a summary with placeholders only, so it cannot write a number.
3. The review stepper has **eight slots**; W1, W3, W4 and W6 fill their own slots through providers. Full review about 16 minutes, light about 7.
4. Build order: week facts and the review first, then reality check and capacity bar; the shutdown waits until 3 of the first 4 reviews are done [inferred; "review first" from earlier: scores/02, scores/07].
5. A closed week never reopens, so answers, reasons and planned minutes live in W5's own tables [repo: backend/domain/planning.py].
6. Dec 27 and Jan 3 use a **no-build "Sunday script"**. Effort (doubled): W5-M1 to W5-M4 about 36-38 focused days; all 52-57.

---

## 2. Scope

| In scope (W5 builds it) | Out of scope (owner) |
|---|---|
| Reality check; immutable estimate history | Focus targets, task editor, Today surface, inbox (W1) |
| Capacity template, planned minutes, capacity bar logic | Where cards and the bar are drawn (W1) |
| Two-minute daily shutdown, reason codes, "first thing tomorrow" | Habits, session ratings, rewards, chain rules (W4) |
| Review stepper, Sunday 6 PM; review notes | Content of the Get Clear, Motivation, study and Copy slots (W1, W4, W3, W6) |
| `get_week_facts`, its contract and the `planning` section | Other sections (W1, W3, W4, W6) |
| Carryover triage; `weeks.py` | The copy list (W6) |
| `draft_week_review` prompt and checks | Jobs runner, models, CLI framework, evals harness (W2) |

Fixed decisions kept: **no BearPlans todo list or todo features** (todo-like items go to W6's copy list); local only; the model never writes.

---

## 3. Design

### 3.1 What the repo does today

- **End Week** previews with a token, copies placements into read-only `closed_placements`, saves `snapshot_json` in `closed_weeks`, and deletes open placements. Triggers block update and delete there and on `carryover_operations`; a closed week cannot reopen [repo: backend/domain/weeks.py `close_week`; backend/storage/migrations/0005_closed_weeks.sql; backend/domain/planning.py `_require_open_week`].
- Carryover runs after close, into next week, same weekday and time; the assistant can propose `carry_over_week`. Statistics read *current* estimates, so an edit changes history [repo: backend/domain/weeks.py `_carryover_options`; backend/domain/assistant_actions.py; backend/domain/statistics.py].

So [inferred]: answers need their own table, planned minutes freeze inside the close transaction, and calibration uses the *first* estimate. W5 owns `weeks.py`; End Week calls W1 to clear `planned_items` (contracts decision 18).

### 3.2 Components

```
  week_facts_<section> providers (W1, W3, W4 x3, W5, W6)
                  |
   get_week_facts(week) <-- week_facts_cache (Sun 17:30 job)
                  |  (frozen copy in weekly_reviews)
   Review stepper (8 slots) <-- draft_week_review (8B, placeholders only)
     +--> triage --> keep / shrink / drop / Copy to Tasks page (W6)
     +--> next-week capacity <-- capacity bar <-- estimate_log + reality check
   daily shutdown (Mon-Sat) --> reason codes --> calibration data
```

Domain modules, each owning its SQL (AGENTS.md): `estimates.py`, `capacity.py`, `shutdown.py`, `reviews.py`, `week_facts.py`, and `weeks.py` with two hooks (freeze planned minutes at close; save triage beside the carryover receipt).

### 3.3 Tables W5 owns

Existing (moved to W5): `closed_weeks`, `closed_placements`, `carryover_operations`. New, in two migrations after 0027, in repo style: UUID ids, CHECK limits, triggers where honesty matters [earlier: findings/02 §5.10; findings/07 §5.8].

| Table | Key fields | Notes |
|---|---|---|
| `estimate_log` | id, task_id, estimate_minutes, source (`user`, `suggestion_accepted`, `review_shrink`, `local_model`, `import`), suggested_minutes, example_task_id, recorded_at | No update or delete; first `user` row = honest guess. |
| `placement_minutes` | placement_id (W1's `planned_items`), minutes 5-720 | Side table (decision 18). |
| `closed_placement_minutes` | placement_id, week_start, minutes | Copied at close; read-only. |
| `capacity_template` | weekday 0-6, focus_minutes 0-960, window_start, window_end | Manual first. |
| `capacity_override` | day, focus_minutes, reason (`exam`, `travel`, `sick`, `other`) | Odd days. |
| `day_shutdowns` | day, completed_at, learned_line (≤200), first_task_id, first_step (≤200), source (`daily`, `weekly_review`) | One per day; W4's shutdown flag. |
| `shutdown_items` | id, day, task_id, placement_id, action (`done`, `tomorrow`, `later_this_week`, `unplanned`, `copy_to_tasks`), reason | |
| `weekly_reviews` | week_start, started_at, completed_at, locked_at, mode (`full`, `light`), facts_json, facts_as_of, answers_json, draft_json, draft_status (`none`, `template`, `ai_kept`, `ai_edited`, `ai_discarded`), next_capacity_minutes, usefulness 1-5 | Can start before the close. |
| `carryover_reviews` | week_start, task_id, decision (`keep`, `shrink`, `drop`, `copy_to_tasks`), reason, carried_weeks, carryover_operation_id | Beside the receipt. |
| `review_notes` | id, week_start, text (≤500), from_capture_id, created_at | From W1's "week note" capture. |
| `week_facts_cache` | week_start, as_of, facts_json, schema_version | Only `prepare_week_facts` writes. |

**Reason codes** (one tap, optional): `underestimated`, `interrupted`, `low_energy`, `avoided`, `priorities_changed`, `blocked` [earlier: findings/02 §5.3].

### 3.4 Reality check (outside view)

- A typed estimate is logged as `source = user` **before** any suggestion shows, so accepted suggestions cannot hide the bias [earlier: scores/02].
- **Reference class:** same project if it has 8+ completed, timed targets; else the same size bucket (≤30, 31-90, 91-240, >240 minutes). Standing targets are left out.
- **Ratio** per past target = focus minutes ÷ first estimate, clamped to 0.2-5.0 [inferred]. Output: median ratio, suggested minutes, P80 minutes.
- **Connecting step.** The chip shows three similar past targets ("CS 61B project 2: guessed 120, took 210"), asks "Which is most like this one?", then suggests. In Buehler's study, recall alone did nothing; *connecting* past to present removed the bias [earlier: findings/02 §3 D/E]. The one-tap version is untested, so we measure it.
- **Cold start:** below 20 timed targets the chip says "Learning your pace (8/20)", no number [inferred].

### 3.5 Capacity bar

- **Planned minutes:** `placement_minutes` if set, else remaining estimate split over open placements.
- **Calibrated load** = planned × your median "actual ÷ guess" ratio after 20 samples; before that, raw minutes, labelled.
- **Available:** the smaller of two plain numbers: "Usual focus on Tuesdays: 2h40" (template) and "Free time in your work window: 5h" (W6's `get_calendar_busy_minutes`, decision 30) [inferred].
- **Message**, never red or blocking: "5h20 planned (calibrated), about 2h40 usual. About 2h40 may carry over."
- **Learned capacity:** after 4 closed non-exam weeks, `get_capacity` also suggests the median focus per weekday; "Use this" is his click (`set_capacity`).

### 3.6 Two-minute daily shutdown (Monday to Saturday)

1. **Done today** (automatic list).
2. **Each unfinished placement:** one tap (Tomorrow · Later this week · Unplan · "It's a todo → Copy to Tasks page") and an optional reason. Moves use W1's `assign_task_date` as a direct click (receipt, Undo).
3. **First thing tomorrow:** one focus target, optional next step ("open pset 4, do Q2(a)").
4. **One thing I learned** (optional).

Minimum path: "Looks fine → Done" (2 taps). No streak, no message when skipped [earlier: findings/02 §5.3; findings/07 §5.2]. Hidden on Sunday (triage does that job).

### 3.7 Guided weekly review (End Week, Sunday 6 PM)

- **17:30:** job `prepare_week_facts` (no model, runs on battery too) writes `week_facts_cache`; job `draft_week_review` (8B) runs if plugged in and Ollama is ready. If missed, opening the review enqueues it; the template summary shows meanwhile.
- **18:00:** W1 shows the review card (`today_cards_planning`) until Wednesday, with no red and no counter.

**Step slots.** W5 owns the stepper. A slot = the owner's panel + provider; writes inside a slot use the owner's tools.

| # | Step | Owner, provider | Writes with | Light mode | Min |
|---|---|---|---|---|---|
| 1 | Get Clear: captures, inbox (W6's "Inbox step"), proposals | W1, `get_inbox` | `inbox_accept`, `inbox_dismiss`, `apply_proposal` | pre-exam items only | 3 |
| 2 | Look back: all sections, draft summary, week notes | W5, `get_week_facts` | keep / edit / discard draft | yes | 2 |
| 3 | Reflect: 3 bank prompts, each with Skip | W5 | `save_week_review` | no | 3 |
| 4 | Motivation: SRBAI, check-in every 2 weeks, choices | W4, `review_step_motivation` | `record_srbai`, `record_motivation_checkin` | no | 2 |
| 5 | Close: existing End Week, unchanged; planned minutes frozen | W5 | End Week | yes | 0.5 |
| 6 | Triage unfinished targets | W5 | `carry_over_week`, `record_carryover_decisions`, `add_to_copy_list` | yes | 3 |
| 7 | Next week: capacity, review-session button, Copy all | W5 `get_capacity`, W3 `review_step_study_plan`, W6 `review_step_copy` | `set_capacity`, `plan_week_reviews`, `mark_copy_list_items` | Copy only | 2 |
| 8 | Usefulness 1-5 | W5 | `save_week_review` | yes | 0.5 |

Full: about 16 minutes; light: about 7.

- **Reflect** prompts come from a fixed bank of about 15: concrete what/how/next, never "why are you like this"; a bad week gets a lighter set [earlier: findings/07 §2.8, §5.1].
- **Triage:** Keep (carryover preview), Shrink (logged `review_shrink`), Drop (a decision, not a failure), or Copy to Tasks page, with "carried 3 weeks" from `closed_placements` as the stuck signal (the stuck-task helper is dropped, contracts §4).
- **Next week** reminds him to check his Tasks page (BearPlans cannot read it) and, before an exam week, offers lighter exam days (`set_capacity`).
- **No coins** for the review (contracts decision 14).
- **Facts are frozen** in `facts_json` with `as_of`, so later edits do not rewrite the review [repo: backend/domain/statistics.py]. Answers lock after 48 hours.

### 3.8 `get_week_facts`: the shared contract

W5 owns the contract and assembler (contracts §5); each section has one provider, `week_facts_<section>`.

```
WeekFacts { schema_version: "week_facts.v1", week_start, week_end, as_of,
            week_type: normal | exam | break, sections: [Section] }
Section   { section, owner, provider, status: ok | not_available | low_data, facts: [Fact] }
Fact      { key: "<section>.<name>", label (<= 60 chars), value: int | float | date | null,
            unit: count | minutes | ratio | date | percent, n: int | null,
            status: ok | low_data, source_tables: [..] (debug only) }
```

Rules:
- **Key rule:** `<section>.<name>`, section being one of the seven below (W1's facts are `capture.*`, not `w1.*`).
- **Absent is not zero:** an unbuilt provider's section returns `not_available`, never a false "you did nothing".
- At most 12 facts a section, 60 total; one read transaction; **no free text** (reflections and notes never enter week facts).
- `week_type = exam` when any exam from W3's `list_exams` falls Monday-Sunday.
- W5 maps nobody's output: each owner returns its own section in this shape (W4 has three providers).

| Section | Owner, provider | Facts (v1) |
|---|---|---|
| `planning` | W5 `week_facts_planning` | `targets_planned`, `targets_done`, `minutes_planned_calibrated`, `capacity_minutes`, `over_planning_ratio`, `carried_count`, `oldest_carry_weeks`, `estimate_ratio`, `p80_hit_rate`, `shutdown_days`, `reason_underestimated`, `reason_avoided` (standing targets left out) |
| `capture` | W1 `week_facts_capture` | made, sorted, hours to sort, open at review, found accepted/dismissed, proposals undone |
| `focus` | W4 `week_facts_focus` | minutes per day; sessions done/early/interrupted; minutes after 23:00 |
| `study` | W3 `week_facts_study` | reviews, days queue cleared, retention, due next 7 days, exams next 21 days |
| `habits` | W4 `week_facts_habits` | check-in rate per habit, habits paused, strength trend |
| `rewards` | W4 `week_facts_rewards` | coins earned, trees grown, chain days, passes used, active days this term |
| `connections` | W6 `week_facts_connections` | new exam dates, deadlines next 7 days, suggestions waiting, copy lines not copied, sync health |

`get_week_facts` uses `week_facts_cache` if under an hour old, else assembles live.

### 3.9 Today cards and the copy list

`today_cards_planning` returns W1's `TodayCard` for four cards: **first thing** (morning), **capacity** (bar), **shutdown** (at setting `shutdown_time`), **review** (Sunday 18:00 to Wednesday). W1 decides order.

W6 owns the copy list. The shutdown and triage add plain lines (title, optional due date) with `add_to_copy_list`; a `copy_to_tasks` target is not carried. BearPlans writes nothing outside itself [plan: connections-plan.md C.4].

---

## 4. AI jobs

Model rule (contracts §4): rules, then 8B; a 4B candidate ("4B cand.") replaces it only after passing all its suites 3 of 3 runs.

| Job / tool | Model | Input | Structured output | Code checks | Eval and threshold |
|---|---|---|---|---|---|
| Reality check (`get_estimate_check`) | none | estimate, project, history | `{ratio, suggested, p80, n, examples[3]}` | unit tests | S50: 100% on 30 fixture histories |
| Capacity bar (`get_capacity`) | none | placements, template, busy minutes | `{raw, calibrated, usual, free_window, carry_risk, learned}` | unit tests | S50: 100% on 20 fixture days |
| `prepare_week_facts` (Sun 17:30) | none | week | `WeekFacts` | schema; absent ≠ 0; caps | S51: 100% on 10 synthetic weeks [plan: local-ai-cli-plan.md Milestone 3.1] |
| `draft_week_review` (Sun 17:30; on demand if missed) | **8B**, thinking off | fact keys and labels (no values), tone hint from code (light if done-ratio < 50%), bank `prompt_ids` | `{summary_sentences: 2-3 strings with {key} placeholders, prompt_ids: 3 bank ids, tone: normal or light}` | placeholders are real `ok` keys; no digits; no causal ("because") or shaming words; ids exist; tone matches. Any failure → template. | S5 extended: 100% numeric fidelity, 0 stray digits or banned words, valid ids, light set on bad weeks; 3 of 3 runs; p95 ≤ 30 s [plan: local-ai-cli-plan.md §7.2] |
| `label_reference_kind` (later) | 4B cand. (8B until proven) | focus target title | `{kind: one of 8 fixed labels}` | enum check | S52: ≥ 90% on 100 labelled titles, else project and size bucket only |

The draft model never sees reflections or notes [plan: local-ai-cli-plan.md Milestone 3.2; earlier: findings/07 §5.7]. With Ollama off, the template is used and the AI button hidden (contracts decision 29).

**Jobs as registry entries** (kind `job`; W2 builds a matching JobSpec, its code object per job). Both write only W5-owned rows, so neither needs Apply:
- `job:prepare_week_facts` → a `week_facts_cache` row keyed by week and `as_of` (cache, no user data changed).
- `job:draft_week_review` → `store_review_draft` → `weekly_reviews.draft_json` (draft; Samuel keeps, edits or discards).

---

## 5. User touchpoints

### A normal day (Tuesday in term)
- **Morning, Today:** "First thing" card ("CogSci 1: chapter 5 reading: open the PDF at p. 112") and capacity bar ("2h50 planned (calibrated) / usual 3h").
- **New focus target** (task editor): types "60 min", taps the most similar past target ("ch. 4 reading: guessed 60, took 85"), sees "Suggested 85 min, 80% done within 110", keeps either.
- **9 PM, Today:** "Shut down day": one placement → Tomorrow (`interrupted`), one → Copy to Tasks page (email a TA). About 90 seconds. CLI: `bearplans shutdown`, `bearplans capacity today`.

### A normal week (Sunday 6 PM review)
- **17:30:** facts cached; AI draft ready if plugged in.
- **18:00, Plan → Week → End Week (stepper):** clears 4 inbox items, reads facts and draft, answers two prompts and W4's habit questions, closes, triages 5 targets (3 keep, 1 shrink, 1 copy), sees "next week is 115% of your usual week" and moves one, taps W3's "Plan review sessions", presses Copy all, checks his Tasks page. About 16 minutes.
- **CLI:** `bearplans review facts --json`, `bearplans review week` (answers in his text editor) [plan: local-ai-cli-plan.md Milestone 3.2]. Outside agents (Claude Code) see nothing from W5 unless Samuel turns on W6's Tier B, which adds week-facts numbers only.

### Exam week
- `week_type = exam`. Last Sunday he set lighter exam days (e.g. 60 focus minutes) with one click.
- The shutdown shrinks to "first thing tomorrow"; the review offers **light mode** (about 7 minutes) first. Exam weeks stay out of baselines.

### First two Sundays (Dec 27 and Jan 3), before any build
A "Sunday script": (1) Stats: note focus hours and estimate vs actual; (2) End Week preview: note planned and done counts; (3) close and carry over; (4) answer "Which plan held up, which didn't?" and "One thing to protect next week"; (5) check the Tasks page. These numbers are the first baseline.

---

## 6. Interfaces

### 6.1 Interfaces offered (as in the registry, contracts §2)

Columns follow the contracts §2 legend (R read, P propose, U his own action, D draft row, Prov provider; Tier "-" = never for agents).

| Tool | Kind | Actors | Tier | Apply needed? |
|---|---|---|---|---|
| `get_week_facts(week)` | R | ui, cli, local_model, job | B (numbers only) | No |
| `get_capacity(day or week)` | R | ui, cli, local_model, job | - | No |
| `get_estimate_check(project_id, minutes, title?)`, `get_calibration_summary(range)` | R | ui, cli, local_model | - | No |
| `get_review_status(week)`, `get_shutdown(day)` (W4's shutdown flag) | R | ui, cli, job | - | No |
| `set_capacity(weekday or day, minutes, window?)` | P | ui, cli, local_model, job | - | Yes, when not a ui click |
| `set_placement_minutes`, `carry_over_week` (exists), `add_review_note(week, text)` | P | ui, cli, local_model | - | Yes, when not a ui click |
| `record_estimate` (inside W1's task write), `save_shutdown`, `save_week_review`, `record_carryover_decisions` | U | ui, cli | - | No (his own action) |
| `store_review_draft(week, draft)` | D | job | - | No (draft only) |
| `week_facts_planning`, `today_cards_planning` | Prov | ui, cli, job | - | No |

Every call writes a `tool_events` row with its actor. The router's week specialist reads `get_week_facts` and `get_review_status` (contracts §4).

**Agent access** (W6 owns tiers; W2's gateway enforces them): Tier A (default) gets no W5 tool; Tier B (off, since data leaves the laptop) adds `get_week_facts` numbers. No tier proposes W5 changes or reads reflections, notes or shutdown lines.

**Dropped** (contracts §4): `list_stuck_targets`, `list_earlier_unfinished`, the stuck-task trigger.

### 6.2 Interfaces needed

| From | What | Why |
|---|---|---|
| W1 | Registry, `tool_events`, proposals, `TodayCard`, `get_setting`; `week_facts_capture`; Get Clear panel (`get_inbox`); `assign_task_date`; clear placements at close, accept `placement_minutes`; `tasks.standing`; `record_estimate` in the task write; "week note" → `add_review_note` | Spine, cards, step 1, capacity, first guess |
| W2 | Runner and JobSpecs for both jobs (`prepare_week_facts` not paused on battery); 8B config; harness (S5, S50-S52); `enqueue_ai_job` for the on-demand draft; CLI `review facts`, `review week`, `shutdown`, `capacity` | AI and CLI |
| W3 | `week_facts_study`; `list_exams`; `review_step_study_plan` with `plan_week_reviews` | Facts, exam week, step 7 |
| W4 | `week_facts_focus`, `week_facts_habits`, `week_facts_rewards`; `review_step_motivation`; focus minutes per target (timer tables, read through W4's module, not a tool) | Facts, step 4, reality check |
| W6 | `week_facts_connections`; `add_to_copy_list`; `review_step_copy`; `get_calendar_busy_minutes`; agent tiers | Facts, copy list, capacity, agents |

---

## 7. Plan

Focused days (4-5 hours), "gut → doubled" [earlier: scores/02 C5, scores/07 C5]. A delivery that leaves a hands-on check open adds a gate row in `docs/GATES.md`; no new build starts while more than three user-owned gates sit in its two blocking tables [repo: AGENTS.md "Open gates and the limit on waiting work"]. So W5 keeps to two migrations (fewer gate rows) and waits while the limit is hit.

**W5-M0: Sunday script (0 build days; Dec 19-Jan 3)**
- [x] Write the 5-step Sunday script (section 5) in a note: [../sunday-review-script.md](../sunday-review-script.md) (Dec 21).
- [ ] Run it Dec 27 and Jan 3; record planned, done, carried counts and focus hours.
Done when: two baseline rows (Dec 21-27, Dec 28-Jan 3) with all four numbers exist in the note.

**W5-M1: Week facts v1, cache, review tables (4 → 8 days; January; needs Phase 0-1 registry and CLI)**
- [ ] Migration A: `weekly_reviews`, `carryover_reviews`, `placement_minutes`, `closed_placement_minutes`, `review_notes`, `week_facts_cache`, with triggers.
- [ ] `week_facts.py` (§3.8 contract), `week_facts_planning`; other sections `not_available`.
- [ ] `close_week` hook copies placement minutes in the same transaction.
- [ ] Register `get_week_facts`, `get_review_status`, `add_review_note`, job `prepare_week_facts`; CLI `bearplans review facts [--json]`.
Done when: S51 passes (100% on 10 synthetic weeks); tests show a missing section returns `not_available`, a 13th fact is rejected, and a close keeps planned minutes in `closed_placement_minutes`; `tools/check.py` passes.

**W5-M2: Review stepper with eight slots (6 → 12 days; February; needs W5-M1, W1 `TodayCard` and Get Clear panel)**
- [ ] Stepper in End Week with the §3.7 slots (empty slot hidden) and light mode.
- [ ] Code-filled template summary; reflect bank; triage to `carryover_reviews`; `add_to_copy_list` stub until W6 ships.
- [ ] `today_cards_planning` review card (Sunday 18:00 to Wednesday); 48-hour lock.
Done when: browser tests finish a full and a light review with stub panels in slots 1, 4 and 7; skipping all prompts still saves; `closed_weeks` rows are unchanged; `facts_json` equals `get_week_facts` at `as_of`.

**W5-M3: Reality check and estimate log (4 → 8 days; February-March; needs W1 task write hook)**
- [ ] Migration B: `estimate_log`, `capacity_template`, `capacity_override`, `day_shutdowns`, `shutdown_items`.
- [ ] `estimates.py`: reference class, clamp, median, P80, examples, cold start.
- [ ] Task-editor chip with the "most like this?" tap; calibration card in Stats.
Done when: S50 history fixtures match 100%; tests show the `user` row precedes any suggestion row and update or delete on `estimate_log` fails; below 20 samples the chip shows "Learning your pace (n/20)", no number.

**W5-M4: Capacity bar and Today cards (4-5 → 8-10 days; March; needs W5-M3, W6 `get_calendar_busy_minutes`)**
- [ ] `capacity.py`: planned minutes, calibrated load, two "available" numbers, carry-risk line, learned suggestion.
- [ ] First-thing and capacity cards; capacity settings screen; step 7 uses the bar.
Done when: S50 day fixtures match 100% (3 placements, 2 calendar events, 1 override); a style test finds no red token in the bar; the learned suggestion equals the median of a fixture's 4 weeks.

**W5-M5: Daily shutdown (2-3 → 4-6 days; starts only after 3 of the first 4 guided reviews)**
- [ ] Flow on Today and `bearplans shutdown`: moves via `assign_task_date`, reasons, first thing tomorrow, copy line; hidden Sundays.
- [ ] `get_shutdown` for W4; shutdown card.
Done when: a browser test finishes the minimum path in 2 taps and a typical one in ≤ 8; next morning Today shows the first-thing card; reason counts appear in `planning` facts.

**W5-M6: AI draft (3 → 6-7 days; Phase 3, Mar-May; needs W2 jobs runner and harness)**
- [ ] `draft_week_review` prompt, schema, checks, `store_review_draft`; on-demand run if 17:30 was missed.
- [ ] Draft labelled "draft"; keep, edit, discard saved in `draft_status`.
Done when: extended S5 passes 3 of 3 runs; with Ollama stopped the review shows the template (test); the draft job waits on battery and `prepare_week_facts` does not (jobs-runner test).

**W5-M7: Other sections (0.5 → 1 day each, 6 days; as W1, W3, W4, W6 ship)**
- [ ] Plug in `capture`, `focus`, `study`, `habits`, `rewards`, `connections`.
Done when: one contract test per section checks schema, key rule, 12-fact cap and `not_available`.

**Totals:** W5-M1 to W5-M4 about 36-38 days; all 52-57 (`label_reference_kind` not counted). If short of time, stop after W5-M2: the review works without AI.

---

## 8. Measurement

All local; exam weeks reported separately. Targets are starting defaults [inferred, following scores/02 "Minor"].

| Metric | Formula | Source | Target | Success vs failure |
|---|---|---|---|---|
| Review completion | completed reviews ÷ closed weeks since Dec 27; median minutes | `weekly_reviews`, `closed_weeks` | ≥ 75%; ≤ 16 min full, ≤ 7 light | < 50% after week 6 → light mode as default [earlier: scores/07] |
| Raw estimate bias | median log(focus minutes ÷ first `user` estimate), shown as × factor | `estimate_log`, W4 focus minutes | Toward ×1.0 | Flat is fine: the fix may move plans, not guesses [earlier: scores/02] |
| P80 hit rate | targets finished within shown P80 ÷ targets that showed one | `estimate_log`, W4 focus minutes | 75-85% | > 90% too padded; < 65% too optimistic |
| Over-planning ratio | calibrated planned minutes ÷ capacity minutes per week | `weekly_reviews.facts_json` | 0.8-1.05 | > 1.3 for 3 weeks = bar ignored |
| Focus guardrail | focus minutes per non-exam week vs 4-week median | `focus` facts (W4) in `facts_json` | Not down > 15% | Done-ratio up, focus down = planning less, not doing more [earlier: scores/07] |
| Carryover age | mean `carried_weeks` of "keep" decisions | `carryover_reviews` | ≤ 1.5 weeks | Rising → more Drop or Copy |
| Shutdown days | days with a `day_shutdowns` row ÷ Mon-Sat days with focus | `day_shutdowns`, `focus` facts | ≥ 50% | < 30% after 4 weeks → "first thing" only |
| Usefulness | mean rating | `weekly_reviews` | ≥ 3.5 / 5 | < 3 for 3 weeks → change prompts |
| Draft quality | drafts kept or edited ÷ drafts shown; fallbacks per month | `weekly_reviews.draft_status`, `tool_events` | ≥ 60%; ≤ 1 fallback/month | Mostly discarded → AI draft off |

Baseline: W5-M0 rows plus older `closed_weeks` [earlier: findings/07 §6]. With one person (n = 1), only large changes count [earlier: findings/02 §6.2].

---

## 9. Limitations, risks and opportunities

### Limitations and risks

| # | Risk | Mitigation |
|---|---|---|
| 1 | **The review does not stick**; 16 minutes is heavy; skips become guilt [earlier: scores/07]. | Light mode (7 min), facts ready at 18:00, card until Wednesday, no counter. |
| 2 | **Better guesses, same speed**: Buehler's fix moved predictions, not completion [earlier: scores/02]. | The capacity bar is the real lever; measure over-planning. |
| 3 | **Gaming the done-ratio** by planning less. | Focus guardrail; no coins for done-ratio or calibration [earlier: findings/02 §5.12]. |
| 4 | **Focus minutes miss untimed work**, understating overruns [earlier: findings/02 §7]. | Label "focus time vs estimate"; exclude untimed targets. |
| 5 | **A 6 PM close freezes Sunday evening** [repo: backend/domain/planning.py]. | Facts carry `as_of`; evening sessions still count in Stats; decision 1. |
| 6 | **Double entry** between Tasks page and focus targets. | "It's a todo" choices; drop the copy list if unused for a month [plan: connections-plan.md §5]. |
| 7 | **Four owners' panels in one stepper** can break or slip. | Slot contract with stubs; an empty slot is hidden, never blocking. |

### Opportunities

1. **Exam-aware weeks.** W3's exam dates plus capacity overrides make pre-midterm weeks lighter on purpose; the review shows "2 exams in the next 21 days".
2. **A data-science case study.** His own planning-fallacy curve (bias, P80 hit rate over a term) is a one-person dataset that fits Cognitive Science and Data Science, and a concrete story for summer 2027 internship interviews [inferred].
3. **Reasons become insight.** "Avoided" vs "underestimated" counts point to different fixes (smaller next step vs bigger estimate), no model needed.

---

## 10. Open decisions for Samuel

| # | Decision | Recommendation |
|---|---|---|
| 1 | Close the week at the 6 PM review, or close Monday? | Close at 6 PM: one ritual is easier to keep; late Sunday focus still counts in Stats. |
| 2 | Coins or trees for a review? | None (contracts decision 14): it rewards clicking through [earlier: scores/07]. You may reopen this. |
| 3 | When to build the daily shutdown? | After 3 of the first 4 guided reviews. |
| 4 | Manual or learned capacity? | Manual for 4 weeks, then decide on the learned suggestion. |
| 5 | AI draft on by default? | Off until extended S5 passes; then on. |
| 6 | May outside agents read week facts? | Numbers only, and only if you turn on W6 Tier B. Keep it off. |
| 7 | Lock answers after 48 hours? | Yes: honest history, typos forgiven. |
| 8 | Goal layer (scores/07 ranked it second)? | Ask W1 to plan it after W5-M2; until then, a "next week focus" line in step 7. |

---

## 11. Sources

Repo claims are labelled in place. **Earlier research:** findings/02-planning.md §3 D/E, §5.3, §5.10, §5.12, §6.2, §7; findings/07-reflection.md §2.8, §5.1, §5.2, §5.7, §5.8, §6; scores/02-planning.md; scores/07-reflection.md.

**Plans:** local-ai-cli-plan.md Milestones 3.1-3.2, §7.2 (S5); connections-plan.md §5, C.4. **Contracts:** 01-contracts.md §2-§9. **Web:** none.

**Inferred (not tested):** one-tap connecting step, ratio clamp, 20-sample limit, "3 of the first 4 reviews" rule, one-hour cache, metric targets, 48-hour lock, efforts.

**Could not verify:** desktop notifications at 18:00; that End Week can become a stepper without changing its preview-token contract (frontend skimmed); spring 2027 term dates.
