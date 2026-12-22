# W4 Motivation layer: habits, focus sessions and rewards

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W4 assignment card](../../executive-assistant/teams/W4.md).

BearPlans AI system design, workstream W4, 2026-12-18, round 2 (matches 01-contracts.md). Design only; no code was changed.

## 1. Summary

- **Fix the streak first.** Today one day under 60 minutes of focus drops the streak to 0 [repo: backend/domain/streaks.py]. Replace it with a **chain**: a low daily bar (25 min of focus *or* one finished review session), **2 free passes a week**, rest days, a 48-hour repair, an exam or illness pause, and "active days this term", which never resets. No zero is shown.
- **Rewards inform more than they pay.** Keep coins, trees and the shop, cap focus coins per day. Coins for learning, plans kept, rest and comebacks come later (Stage B), only if your check-ins say the game helps. No coins for the weekly review.
- **Habits are small, anchored and forgiving:** an "After I ..." anchor, a tiny version, a 0-100 strength score instead of a streak, a coping prompt after misses, at most 3 in training.
- **Focus sessions get a 2-tap rating** that never earns coins, so faking it gains nothing.
- **AI is optional.** Rules are code. The local model only drafts if-then and coping plans, as `save_habit_plan` proposals (Apply, Undo).
- **Self-determination theory (SDT) is the test**, checked by a 6-item check-in every 2 weeks and a "hide rewards" experiment. W4 owns the timer, coin, forest and streak tables (contracts section 3).

**Words.** Shared terms (effect size d, FSRS, IMI, n-of-1, ABAB, rebound, SRBAI, overjustification, E-7, digest, gate row, migration, registry, schema, trigger) are in 01-contracts.md section 8. W4's own:
- **Informational feedback**: how you are doing ("6 of 8 blocks kept"), not what you must do.
- **If-then plan**: "If [situation], then I will [action]".
- **Anchor**: something you already do that starts the habit ("after lunch").
- **Tiny version**: the smallest form that still counts (one card).
- **Habit strength**: 0-100 score, up with check-ins, slowly down with misses (Loop app formula).
- **Wind-down**: your evening time (e.g. 23:00) after which sessions earn no coins.
- **Pay once**: the database refuses a second payment for one event.
- **Multiple-baseline**: a one-person study starting habits at different times.
- **Fixture**: a small made-up data set for a test. **Receipt**: the saved record of a change that Undo uses.

## 2. Scope

**In:** habits (anchors, if-then plans, check-ins, misses, strength, SRBAI); focus sessions (timer, rating, insights, reward hook); coins, trees, shop and chain rules; learning and wellbeing rewards; SDT; guards against overjustification, guilt, gaming and compulsive use; the hide-rewards experiment.

**Out:** W1: focus targets, settings, Today layout and `TodayCard`, suggestion inbox, registry, `tool_events`, proposals. W2: jobs runner, prompts, models, CLI, evals, MCP server. W3: cards, FSRS, review sessions, exams and the exam window. W5: calibration, shutdown, review stepper, `get_week_facts`. W6: connectors, calendar, copy-to-Tasks list. Todos stay on the Tasks page: W4 adds **no** todo features; habits are behaviours to automate, not recurring todos [plan: local-ai-cli-plan.md section 4].

## 3. Design

### 3.1 What exists today (read from the repo)

- **Streak:** a day counts at exactly 60 min of saved focus (`THRESHOLD_MICROSECONDS`), computed, never stored [repo: backend/domain/streaks.py]; the UI shows "{n}-day streak" and `missed` dots [repo: frontend/src/DailyStreak.tsx]. A rigid goal with reset to 0 gives the worst rebound after a miss (37% vs 55% with a weekly reserve) [earlier: findings/04 2.5].
- **Dec 18 branch (updated Dec 19 to match the Dec 18 code).** The compact and Stats cards now say "N days focused, last 7 days": any saved focus > 0 counts, days need not be in a row, "0 days focused" can show, and study reviews do not count. The full card and the backend keep the 60-minute streak and "Below goal" (Dec 21: the full card in Track's Streak details now shows the chain from `GET /api/chain`; `/api/streaks` is unchanged). A Hide rewards switch (Settings → Appearance) is stored only in browser `localStorage` [repo: branch review/dec18-atelier-rewards, frontend/src/DailyStreak.tsx, rewardVisibility.ts].
- **Coins:** 1 per confirmed minute, paid at timer finish (`award_session`) [repo: backend/domain/rewards.py]: pay for time on task, though real harm is probably smaller than d = -0.40 [earlier: scores/04].
- **Ledger:** `coin_ledger` allows only `session_award` and `purchase`; corrections go to unchangeable `coin_adjustments` [repo: backend/storage/migrations/0010, 0013]. New kinds need a careful rebuild.
- **Shop and trees:** Pine free, Birch 30, Oak 60, Cherry 120; one tree per countdown, `mature` or `unfinished` [repo: rewards.py; backend/domain/forest.py]. 3.5 hours buys everything [earlier: findings/04 5.1].

"Prominent streak and on-demand rewards" stays the UX direction [repo: AGENTS.md]; only the rule changes. The timer engine stays as it is [repo: backend/domain/timer.py].

### 3.2 Components

```
timer_intervals + get_study_stats (W3) + streak_marks --> CHAIN ENGINE ---+
habit_checkins ------------------------------------------> HABIT STRENGTH -+--> today_cards_motivation --> get_today (W1)
focus_session_ratings -----------------------------------> FOCUS INSIGHTS -+
tool_events (W1) --> job:habit_detect --> checkin_habit proposal + inbox_post
finish_timer --> REWARD ENGINE --> coin_ledger (Stage B: reward_events) --> shop, forest
week_facts_focus / _habits / _rewards --> get_week_facts (W5) --> Sunday review step 4
job:draft_if_then, job:draft_coping_plan --> save_habit_plan proposal --> Apply / Undo
```

**1. Chain engine.** A calculation that only reads records, like today's `get_streaks`. Each date gets one state:

| State | Rule (code) | Dot |
|---|---|---|
| active | focus >= day bar (default 25 min, choose 10-60) **or** 1 finished review session, `quick` included (W3) | filled leaf |
| rest | marked as rest **before** the day | clearing |
| pass | not active, a pass left this week (default 2, choose 0-3) | outline leaf |
| repaired | no pass left, but double the bar within 2 days | stitched leaf |
| paused | inside a pause (exam, illness, travel) with a note | grey snowflake |
| open | none of the above | grey circle, never red |

The chain ends only at an open day older than 2 days. A hard goal with reserves had better rebound (55%) than an easy 5-of-7 goal (44%), and a lower bar raised Duolingo's retention [earlier: findings/04 2.5]. After an open day the card says "New chain starts with your next session."

**2. Reward engine.** Coins for "plans kept" still pay for finishing, which also lowered interest (d = -0.36 / -0.28) [earlier: scores/04]. So, two stages:

- *Stage A (with the chain fix):* 1 coin per confirmed minute, first 180 a day (timed reviews included); optional wind-down; a "hide rewards" switch. Untimed quick reviews pay nothing yet.
- *Stage B (after the W4-M6 gate):* rebuild `coin_ledger` into `reward_events`, with these kinds (amounts are proposed defaults [inferred]):
  - `focus_minutes`: 1 a minute, cap 180.
  - `due_cleared`: 20 once a day when all due cards are reviewed (`get_study_stats`); FSRS sets the work, so it cannot be farmed.
  - `plan_kept`: 10, max 3 a day, when a planned focus target got a session >= min(estimate, 25 min) [earlier: findings/04 5.2A].
  - `rest_kept`: 15 for a marked rest day with under 30 min focus.
  - `comeback`: 10 for the first active day after an open day, 5 for the first habit check-in after a miss; in a large gym study, rewarding a return after a miss worked best (+27%) [earlier: findings/05 2.3].
  - `surprise_unlock`: a species at unannounced term milestones; unexpected rewards did not lower interest (d = 0.01) [earlier: findings/04 2.2].
  - `purchase`: shop spending, as today.

**How rewards come in: W4 pulls; nobody pushes** (contracts decision 15). No reward job and no pay tool for others. Payments settle inside your own actions, under your actor: at `finish_timer` and when a `checkin_habit` is applied (habit comeback). Each source pays once (unique on kind + source id). Ratings, ordinary check-offs and SRBAI never pay. No random loot.

**3. Forest and shop.** A new view, no new data: trees grouped by course and week via each session's `task_id` and `project_id` [repo: backend/storage/migrations/0006_countdown.sql]; rest days as clearings. Stage B adds 3 species to buy and 3 to unlock; a "semester map" waits [earlier: scores/04].

**4. Habit layer** (findings/05 5.1-5.7, trimmed to the evaluator's smallest useful version [earlier: scores/05]).

- *A habit* has a title, kind (build or break), required anchor, behaviour, tiny version and frequency (1/1 daily, 3/7 three a week); optional pause dates and a 66-day review.
- *If-then plan:* versioned, with an optional coping plan. A code "cue check" wants "after", "when" or "at" plus an event, place or time, and flags "when I have time" [earlier: findings/05 5.5].
- *Check-ins:* done, tiny, skipped (planned, left out of the score) or missed (default). Tiny counts 1.0 at first (D5).
- *Strength (Loop):* `multiplier = 0.5 ^ (sqrt(freq) / 13)`, `score = prev * multiplier + value * (1 - multiplier)`. A daily habit reaches 80 after 30 perfect days; one miss at 96 gives 91 [earlier: findings/05 4].
- *Misses.* One miss changes only the score. After 2 in a row the card asks "What got in the way?" (no time, forgot, cue did not happen, too big, not useful). Each chip leads to one action: shrink, new anchor, coping plan (optional AI draft), pause or retire.
- *Limit:* at most 3 habits in training (younger than 66 days), against tracking burden [earlier: scores/05].
- *Event anchors:* `finish_timer`, `close_week`, first app open, a finished review session (from `tool_events`). A match lifts that habit card **only among W4's cards**; focus targets stay first (contracts section 5). Clock reminders may slow automaticity [earlier: findings/05 2.3].
- *Detected check-ins.* The no-model job `habit_detect` reads `list_tool_events` and `get_study_stats`. When a habit clearly happened (e.g. a review session after its anchor), it calls `checkin_habit`, which only creates a waiting proposal, then `inbox_post` (type `proposal`, kind `checkin_detected`, the `proposal_id`). The item also shows as a one-tap Today card: "Looks done: review at 2:10 PM. Confirm?" Both run W1's one `apply_proposal` path, with Undo; status lives only in `inbox_items`.
- *Habit ideas from elsewhere.* A "Habit idea" capture (W1) or a `habit_hint` suggestion (W6): `inbox_accept` opens the New Habit form prefilled, since you choose the anchor and tiny version. Saving is your `create_habit` click, with Undo; origin stays the source.

**5. Focus session rating.** After `finish_timer`, a skippable sheet asks focus (1-5 faces), energy (low / ok / high) and an optional blocker chip (phone, noise, tired, unclear target). Below it sits one slot for W3's recall check (contracts decision 31). With 10+ rated sessions, code shows "Best-rated focus: 9-11 AM (avg 4.2, 14 sessions)."

**6. Check-in and experiment.** Every 2 weeks in review step 4: 6 items (1-7) in our words after the IMI: enjoyment, choice, competence, pressure, guilt, overuse [earlier: findings/04 6.2]. ABAB periods (rewards visible or hidden, 2 weeks each) are stored [earlier: findings/04 6.3].

### 3.3 SDT check and guards

- **Autonomy:** you pick bar, passes, rest, habits; rewards can be hidden; AI only drafts [earlier: findings/04 2.1].
- **Competence:** informational feedback (strength trends, rebound, best focus window), the one reward type that raised interest (d = +0.33) [earlier: findings/04 2.2].
- **Relatedness:** forest dedications, a weekly card to share by hand, no leaderboards [earlier: findings/04 5.2H].
- **Overjustification:** coins cosmetic and capped; learning rewards gated by data; no review coins; unexpected unlocks.
- **Guilt:** no zero, no red, no streak-risk notifications; pause and rest; banned-word check on all copy.
- **Gaming:** pay once per source; due cleared set by FSRS; ratings and check-offs never pay.
- **Compulsive use:** daily cap, wind-down, overwork note at 8 h (a code template, not a model message), no random rewards [earlier: findings/04 7].

### 3.4 Tables W4 owns

| Table | Key fields | Milestone |
|---|---|---|
| `timer_sessions`, `timer_intervals`, `timer_operations`, `timer_interruptions`, `session_corrections`, `session_correction_baselines` | as today; **engine unchanged** | existing |
| `trees`, `trees_with_species`, `coin_enrollments`, `coin_ledger`, `coin_adjustments`, `owned_species`, `shop_operations` | as today | existing |
| `streak_marks` | kind (rest, pause_start, pause_end; mode exam / illness / travel), date, note, actor | W4-M1 |
| `motivation_checkins`, `experiment_periods` | date, item_id, score 1-7; starts_on, ends_on, condition | W4-M2 |
| `focus_session_ratings` | session_id (one per `timer_sessions` row), focus, energy, blocker | W4-M3 |
| `habits`, `habit_plans`, `habit_checkins` | anchor, tiny_text, frequency, status; versioned plan text; one check-in per habit per day | W4-M4 |
| `srbai_responses` | habit_id, week_start, q1-q4 | W4-M9 |
| `reward_events` | kind, amount, source_id, unique (kind, source_id) | W4-M6 (rebuilds `coin_ledger`) |

W4 owns `timer_sessions`, so each rating's session link stays inside W4; W3's `review_sessions.timer_session_id` only reads it. AI drafts have **no draft table**: they wait as `save_habit_plan` proposals in W1's `proposals` (contracts decision 23). Chain settings live in W1's `app_settings` (`motivation.*`). Each migration (after 0027) adds a gate row.

## 4. AI jobs

Chain states, coins, scores, insights, gaming guards and copy checks are **code, no model**. Model outputs are proposals, logged as `job:<name>`. Contracts section 4 rule: rules first, then 8B; a 4B replaces it only after passing all its suites 3 of 3 runs on the pinned digest ("4B cand.").

| Job | Model | Input | Structured output | Code checks | Suite and threshold |
|---|---|---|---|---|---|
| `draft_if_then` | 8B now; 4B cand. | Habit, anchor text, allowed events | `{if_text, then_text, anchor_event: enum or null, tiny_text, added_words: [string]}` | Schema; cue; enum; new words highlighted; banned words | **S40**, 40 cases: schema-valid >= 99%; cue >= 90%; 100% of invented places or times flagged; 0 banned words |
| `draft_coping_plan` | 8B now; 4B cand. | Habit, last 14 check-in codes, blocker chip | `{options: [{if_text, then_text}] (exactly 2), smaller_tiny_text}` | Schema; cue; banned words ("lazy", "failed", "should have", "excuse") | **S41**, 20 cases: schema-valid 100%; 0 banned words; cue >= 90%; >= 14 of 20 useful (your check) |
| `suggest_anchors` (later) | 8B | 7 days of `get_day_plan` and `get_calendar_events` titles, with ids | `{candidates: [{ref_id, if_text}] (max 3)}` | Every `ref_id` in the input; cue | **S42**, 20 weeks: 0 invented ids; cue >= 80% |
| `habit_detect` | none | `list_tool_events`, `get_study_stats`, habits | `checkin_habit` proposal + `inbox_post` (`checkin_detected`) | Rules | **S43** detection: 30 event logs give the expected proposals 100%; 0 `habit_checkins` rows without Apply |
| `exam_mode_suggest` | none | `list_exams`, `get_exam_window` | `inbox_post` (`exam_mode`) at E-7 | Rules; one per exam | **S43** exam cases: 100% posted on E-7, none twice |

Both draft jobs end in a `save_habit_plan` proposal; W2's job definitions copy these field names. `suggest_anchors` fills a habit-form proposal; saving is your `create_habit` or `update_habit` click. S43 also holds chain and pay-once cases. No habit week summary job: W5's `draft_week_review` (8B, S5) phrases W4's facts, with W4's banned words in S5. "Help me phrase this" calls `enqueue_ai_job`; if Ollama is off, the button hides. All models are local Qwen3.

## 5. User touchpoints

### Normal day (term)

| Time | What Samuel sees and does | Where |
|---|---|---|
| 9:10 | Chain card: "Chain 12 days. 2 free passes left. 47 active days this term." Habit card: "Plan your first focus block (tiny: drag 1 target)" | Today |
| 9:20 | 50-min session on "CogSci 1: chapter 5 reading"; the tree grows | Track |
| 10:10 | Rating 4, "ok" (2 taps); W3's recall check below. Habit card lifts: "After my first session: review cards (tiny: 1)" | Track, Today |
| 10:15 | 12-min review session (W3); "Looks done. Confirm?" One tap; day active | Study, Today |
| 23:20 | Past wind-down: "Time saved, no coins tonight." | Track |
| Terminal | `bearplans streak`, `bearplans habit done "Plan tomorrow"` (y to confirm) (proposed; W2 owns the CLI) | CLI |
| Lab day, no session | "Free pass used Tuesday. 1 left." No red, no notification | Today |

### Normal week (Sunday 6 PM review, from Dec 27)

W5 runs the review on End Week. W4 fills step 4, "Motivation" (2 minutes, skipped in light mode), via `review_step_motivation`:
1. Facts from the three `week_facts_*` providers: active days 5 of 7, passes used, habit strength trends, best focus window.
2. SRBAI (4 taps per training habit); every second week, the 6-item check-in.
3. Choices: passes (0-3), a rest day, shrink or retire a habit, the day bar.

No coins for the review (contracts decision 14). Monday brings one fresh-start card: "New week. Adjust one habit?" [earlier: findings/05 2.3].

### Exam week

- On E-7, `exam_mode_suggest` posts to the **suggestion inbox**: "CogSci 1 midterm on Mar 10. Turn on exam mode Mar 3-10?" Accept runs `set_pause` (mode exam) as your action, with Undo.
- Exam mode: 10 min of focus or any review makes a day active; other days are paused. Habits go "tiny only". The overwork note (a code template) comes at 6 hours, not 8. Review, the best exam preparation, still counts [earlier: findings/03 summary].
- After the exam: "Exam done. Plan a rest day?" One tap runs `mark_rest_day` (keeps the chain; `rest_kept` in Stage B).

## 6. Interfaces

### Offered (registry-ready, as contracts section 2)

Kind (W1 registry): R read, P propose, U your direct action, X never (screens only), Prov provider read for `get_today` or W5. Tier: B designed but off, - never; no W4 tool is open to agents by default.

| Tool | Kind | Actors | Tier | Undo, private text |
|---|---|---|---|---|
| `get_streak` (chain), `get_habit_strength` | R | ui, cli, local_model, job | B | - |
| `get_forest`, `get_shop`, `list_reward_events`, `get_focus_insights` | R | ui, cli, local_model, job | - | - |
| `list_habits` | R | ui, cli, local_model, job | - | **private text** (titles, anchors, plans) |
| `start_timer`, `pause_timer`, `resume_timer`, `finish_timer` (exist) | P | ui, cli, local_model | - | **no Undo** |
| `mark_rest_day`, `set_pause`, `create_habit`, `update_habit` | P | ui, cli, local_model | - | Undo |
| `save_habit_plan`, `checkin_habit` | P | ui, cli, local_model, job | - | Undo |
| `rate_focus_session`, `record_srbai`, `record_motivation_checkin` | U | ui, cli | - | your own answers |
| `set_rewards_visibility` | U | ui | - | toggle back; dated W1 setting |
| Grant coins, edit chain history, buy species | X | ui screens only | - | - |
| `week_facts_focus`, `week_facts_habits`, `week_facts_rewards`, `today_cards_motivation`, `review_step_motivation` | Prov | ui, cli, job | - | - |

P tools: a `ui` click acts at once with Undo; `cli` applies on `y`; `local_model` and `job` only create a waiting proposal. Each P name is its receipt kind.

**Week facts** (W5's Fact shape, keys `<section>.<name>`):
- `week_facts_focus`: `focus.minutes_d1` to `focus.minutes_d7` (confirmed minutes); `focus.sessions_done`, `focus.sessions_early`, `focus.sessions_interrupted` (count); `focus.minutes_after_2300`. 11 facts.
- `week_facts_habits`: `habits.checkin_rate_1` ... one per active habit, max 10 (ratio; labelled "Habit 1", as titles are private); `habits.paused`; `habits.strength_trend`.
- `week_facts_rewards`: `rewards.coins_earned`, `rewards.trees_grown`, `rewards.chain_days`, `rewards.passes_used`, `rewards.active_days_term` (count).

Sections are `low_data` when n is small, `not_available` when absent; in hidden-reward weeks `week_facts_rewards` is `not_available`.

**Today cards** (`today_cards_motivation` returns W1's `TodayCard[]`; W1 shows 2 per provider, by W4's rank):

| Card kind | Slot | Primary action | Rank |
|---|---|---|---|
| `checkin_detected` | anytime | `apply_proposal` (or `inbox_dismiss`) | 1 |
| `rest_offer` (day after exam) | morning | `mark_rest_day` | 2 |
| `habit_checkin` (shows strength, tiny version) | anytime | `checkin_habit` | 2 if anchor matched, else 3 |
| `chain` (chain days, passes left, active days) | morning | open Track | 4 |
| `fresh_start` (Monday) | morning | open Habits | 5 |
| `wind_down` (after wind-down or `get_shutdown` done) | evening | none (note) | 6 |

`valid_until` is day end; `dismiss_key` is kind + date (+ habit). **Session signal for W3:** the `finish_timer` row in `tool_events` (session id, outcome) plus the recall-check slot in the sheet.

### Needed

| Need | From | Spine name |
|---|---|---|
| Cards, settings, Apply and Undo, anchor events, inbox, planned targets, registry | W1 | `TodayCard`, `get_today`, `get_setting`, `set_setting`, `apply_proposal`, `undo_action`, `list_tool_events` (job), `inbox_post`, `inbox_accept`, `inbox_dismiss`, `get_day_plan`, registry (Phase 1) |
| Jobs, suites S40-S43, CLI, Ollama state | W2 | runner, `enqueue_ai_job`, evals, `get_ai_status` |
| Reviews per date, due cleared; exams and E-7 window; recall check panel | W3 | `get_study_stats`, `list_exams`, `get_exam_window`; decision 31 |
| Step 4 slot; facts assembly; shutdown flag | W5 | review stepper, `get_week_facts`, `get_shutdown` |
| Calendar titles; `habit_hint` suggestions | W6 | `get_calendar_events`, suggestion inbox |

## 7. Plan

Focused days, already doubled. W4-M1 and W4-M2 are the "reward and streak fix", first in build order [plan: local-ai-cli-plan.md 5.1]. Nothing starts until Phase 0.1 brings open gates to 3 or fewer (the Dec 18 branch counts 0 by deferral) [plan: local-ai-cli-plan.md Phase 0; repo: AGENTS.md].

**W4-M0 Baseline (1 day).** Depends on: Phase 0.1.
- [ ] Read-only script over `timer_intervals`: 60 days of minutes, old-rule streaks, rebound, coins.
Done when: `docs/reviews/YYYY-MM-DD-motivation-baseline.md` holds 60 dated rows and the 4 baseline numbers.

**W4-M1 Chain fix (6-8 days).** (updated Dec 19 to match the Dec 18 code) "Days focused, last 7 days" is interim; the chain replaces it and the 60-minute streak, so one active-day rule shows. Depends on: W4-M0; W3 `get_study_stats` (until then focus alone counts); Phase 1 registry; W1 receipts in Phase 2 (for proposal Undo).
- [ ] `streak_marks` migration + gate row; `mark_rest_day`, `set_pause` as clicks with "Remove mark" until W1 receipts land, then proposal kinds with Undo.
- [x] Chain engine over daily minutes and saved Study reviews, reusing `allocate_confirmed_time` (Dec 21 slice: `backend/domain/chain.py`; marks and settings still to add). Until review sessions exist, one saved review counts for the day.
- [ ] `/api/streaks` v2 (old fields kept one release); `chain` card; Today and Stats UI with new dots, "active days this term", no `missed` dots. Dec 21 slice: new read-only `GET /api/chain` beside the unchanged `/api/streaks`; Track's Streak details uses it and shows "active days so far" (term dates do not exist yet). Today's card and Stats still read `/api/streaks`.
- [x] Copy check test for banned strings ("0-day", "0 days", "broke", "lost your", "failed", "you must", "missed") on the streak view (Dec 21: `tests/test_chain.py`, `DailyStreak.test.tsx`).
- [ ] When Phase 1 lands: `get_streak` registry entry (kind R, tier B).
Done when: S43 chain fixture (21 days: 2-pass week, repair, pause, rest) gives the expected state every day; the copy check finds 0 banned strings; `python3 tools/check.py` passes; after Phase 1, the registry test lists `get_streak` (ui, cli, local_model, job).

**W4-M2 Coin cap, hide switch, check-in, week facts (5-6 days).** (updated Dec 19 to match the Dec 18 code) Hide switch partly built (browser storage only). Depends on: W4-M1; W1-M8a `app_settings`; W5 review stepper (until then the check-in opens from Stats).
- [ ] Daily cap inside `award_session`; optional wind-down rule.
- [ ] Move the hide switch to `set_rewards_visibility`: an `app_settings` row with dated on/off history (feeds `experiment_periods`), so hidden weeks and the ABAB test can be measured; screens Plan (Today view), Track, Stats and its Forest tab.
- [ ] Check-in tables, 6-item form, `review_step_motivation`; `week_facts_focus`, `week_facts_rewards`.
Done when: 240 min of sessions in a day award exactly 180 coins; a browser test finds no coin, chain or tree element on those screens when hidden, and the history shows each switch date; a saved check-in reads back 6 scores; a fixture week returns 11 focus and 5 reward facts, and rewards are `not_available` in a hidden week.

**W4-M3 Focus ratings and insights (3 days).** Depends on: W4-M1; W3 recall check (slot empty until then).
- [ ] `focus_session_ratings`; skippable sheet with the W3 slot; `get_focus_insights` with the 10-session minimum.
Done when: tests show a rating never changes coins, insights need 10+ rated sessions, and the sheet renders the W3 slot.

**W4-M4 Habits, first version (9-11 days).** Depends on: W4-M1; W1 Today cards. Mid spring term.
- [ ] Tables `habits`, `habit_plans`, `habit_checkins` + gate rows; Loop score module; skip, pause; limit of 3.
- [ ] `habit_checkin` and `fresh_start` cards; detail view with score chart; missed-twice chips; `week_facts_habits`.
- [ ] Register `list_habits` (private), `get_habit_strength`, `create_habit`, `update_habit`, `save_habit_plan`, `checkin_habit`.
Done when: tests reproduce 31 / 80 / 96 / 99 after 7 / 30 / 60 / 90 perfect days and 96 -> 91 after one miss; a 4th training habit is refused; CLI and UI check-ins give the same score (local-ai-cli-plan Phase 5 milestone 5.1); the registry test shows no W4 tool with actor agent.

**W4-M5 Event anchors and detected check-ins (3-4 days).** Depends on: W4-M4; W1 `list_tool_events`, `inbox_post`; W2 runner.
- [ ] Job `habit_detect`; anchor lift among W4 cards; `checkin_detected` card; job `exam_mode_suggest`.
Done when: S43 detection and exam cases pass 100%; a finished timer lifts the anchored card above other W4 cards, not above focus targets; 0 `habit_checkins` rows appear without Apply.

**W4-M6 Learning and wellbeing rewards (7-9 days).** Depends on: W4-M2, W4-M4. Gate: 4+ weeks of check-ins with pressure and guilt up no more than 1 point, and D3 = yes.
- [ ] Rebuild `coin_ledger` into `reward_events`, keeping `coin_adjustments` and its triggers; kinds, caps and pay-once rules from 3.2; 6 new species.
Done when: on a fixture with awards, purchases and corrections, balances match before and after; S43 pay-once cases pass.

**W4-M7 AI drafts (4-6 days).** Depends on: W4-M4; W2 harness; W1 proposals (Phase 2).
- [ ] Prompts, schemas, cue check and banned list for both draft jobs; S40 and S41 cases from invented habits, not real data.
Done when: S40 and S41 meet thresholds in 3 of 3 runs on 8B, with the model digest recorded.

**W4-M8 Forest by course and week, term recap (6-8 days, later).** Depends on: W4-M6.
- [ ] Grouped forest view; clearings and weather; recap from code numbers.
Done when: a fixture of 30 sessions, 3 projects, 4 weeks renders 3 x 4 groups with correct tree counts (browser test).

**W4-M9 SRBAI and export (2-3 days).** Depends on: W4-M4; W5 review stepper.
- [ ] Weekly SRBAI for training habits; CSV export of chain, ratings, check-ins, experiments.
Done when: a test saves 4 SRBAI answers and finds them in the export under the right week.

**Total: 46-59 focused days.** W4-M0 to W4-M3 in winter break; W4-M4, W4-M5, W4-M9 in spring; W4-M6 to W4-M8 in summer; `suggest_anchors` optional.

## 8. Measurement

| Metric | Formula | Source | Target | Failure sign |
|---|---|---|---|---|
| Rebound rate | active days right after an open or pass day / all open or pass days | chain engine (`timer_intervals`, `get_study_stats`, `streak_marks`) | >= 55%, above W4-M0 baseline | Under 45% for 4 weeks: bar too high |
| Habit return after miss | P(done on next planned day given missed) | `habit_checkins` | >= 60% [inferred] | Falling: habits too big |
| Automaticity | slope of mean SRBAI over 8 weeks | `srbai_responses` | > 0 for 2 of 3 habits | Flat while check-ins high: the app does the remembering |
| Free-choice study | unplanned study sessions per week, hidden / visible weeks | `timer_sessions`, `planned_items`, `experiment_periods` | >= 0.8 | Lower: reward dependence |
| Pressure and guilt | mean of the 2 negative check-in items | `motivation_checkins` | <= 3 of 7, never +1 over the first | Rising: hide rewards, fix copy and caps |
| Gaming guard | days with late coins, stops just after the cap, or over 8 h / all days | `coin_ledger`, `timer_sessions` | < 10% | Rising: tighten caps |

## 9. Limitations, risks and opportunities

Risk, then mitigation:
1. Coins for learning or plans may still crowd out interest [earlier: scores/04]. Stage B is gated by data; ABAB test; free-choice metric.
2. Samuel builds the game instead of studying or applying for summer 2027 internships [earlier: findings/04 7]. W4-M0 to W4-M3 are timeboxed (about 3 weeks); W4-M6 to W4-M8 wait for summer.
3. Habit logging stops in a busy term [earlier: scores/05]. Limit of 3; one-tap and detected check-ins; tiny-only exam mode.
4. Passes, repair and pause make the chain "always green". Max 3 passes; repair needs double effort; pauses need a note; "active days" stays honest.
5. Evidence is from gyms, language apps and labs, not student planners [earlier: scores/05]. Rules are defaults; one-person tests decide.
6. A small model writes a judgemental or invented plan. Banned words, highlighted added words, Apply card, S40-S41.
7. The Stage B rebuild could corrupt balances. Exact-balance migration test; `coin_adjustments` stays unchangeable.

**Opportunities**
1. **A portfolio piece.** The ABAB test and habit multiple-baseline are one-person studies Samuel can write up for CogSci and Data Science [earlier: findings/05 6.4].
2. **Learning keeps the chain.** Review sessions count, so the game pushes toward retrieval practice, not seat time [earlier: findings/03 summary].
3. **Relatedness without a network.** Forest dedications ("for first-gen students") and a weekly card for a study group [earlier: findings/04 5.2H].
4. **The term as a season.** Exam mode and the rest card make the hardest weeks planned; each term starts fresh [earlier: findings/04 2.7].

## 10. Open decisions for Samuel

| # | Decision | Recommendation |
|---|---|---|
| D1 | Headline: chain days or weeks that met the bar? | Chain days, plus "active days this term" |
| D2 | Default bar and passes | 25 min or 1 review session; 2 passes a week |
| D3 | Build Stage B coins at all? | Decide after 4 weeks of check-ins; if guilt rises, keep only cap and feedback |
| D4 | Wind-down on by default? | Yes, at your time (e.g. 23:00); affects coins only |
| D5 | Does "tiny" count fully in the score? | Yes for 8 weeks, then compare with SRBAI |
| D6 | Run the hide-rewards ABAB test this spring? | Yes, 8 weeks, avoiding finals |
| D7 | Should a habit check-in make a day active? | No; too easy to tap |
| D8 | Reward doing the weekly review? | No coins (contracts decision 14); reopen after the ABAB test |

## 11. Sources

**Repo (read-only):** backend/domain/streaks.py, rewards.py, forest.py, timer.py; backend/storage/migrations/0006, 0010, 0013; frontend/src/DailyStreak.tsx; AGENTS.md.

**Earlier research:** findings/04-gamification.md 2.1-2.7, 5.1-5.2, 6.2-6.3, 7; findings/05-habits.md 2.3, 4, 5.1-5.7, 6.4; findings/03-study.md summary; scores/04 and 05 (both 3.95).

**Plans and contracts:** local-ai-cli-plan.md 4, 5.1, Phase 0, Phase 5; system/01-contracts.md sections 2-8 (decisions 14, 15, 16, 23, 31). **Web:** none needed.

**Inferred, not verified:** coin amounts, the 180-min cap, the 25-min bar, the 60% habit target, the 10-session minimum, efforts, card ranks. Effect sizes come from findings 04 and 05, not re-opened here.
