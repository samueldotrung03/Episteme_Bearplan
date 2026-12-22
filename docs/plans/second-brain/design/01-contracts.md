# 01 Contracts: the one source of names for W1-W6 (2026-12-18)

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

The following registry is the original design. Retire proposed `get_copy_list`, `add_to_copy_list`, `mark_copy_list_items` and `copy_list_items` from new dispatches. Replace the old S61 destination test with a check that review creates or links one internal task on replay and never writes externally. Keep source evidence separate from decisions. Existing bCourses Add and approved Google behavior remain covered by regression tests. No registry entry here authorizes implementation.

## 1. Actors

| Registry actor | Who | `tool_events.actor` | Apply / Undo? |
|---|---|---|---|
| `ui` | Samuel, app | `user` | Yes |
| `cli` | Samuel, Terminal | `cli` | Yes, typed `y` |
| `local_model` | Assistant | `local_model` | No |
| `agent` | Outside agent | `agent:<name>` | No |
| `job` | W2 runner | `job:<name>` | No |
| `connector` | W6 adapter | `connector:<source>` (`bcourses`, `gmail`, `slack`, `gcal`) | No |

- Only `ui` and `cli` Apply or Undo. Agents never get `--yes`.
- `origin` = who first suggested (Gmail finds a date; Samuel applies: actor `user`, origin `connector:gmail`).
- A domain module calling another is not a tool call; it runs under the caller's actor. Rules that W3 or W4 run alone are named jobs, never "domain code".
- The agent token, not `BEARPLANS_ACTOR`, sets name and tier. W2 builds tokens; W6 sets tiers; W1 tests every pair (S17).

## 2. Tool table (the registry)

**Legend.** Each tool appears in one row only; a row's tools share every property.
- Kind (R/W): **R** read; **Prov** provider read, called only by `get_today` or W5's assemblers; **U** user write (his click or command is the action); **P** propose (a `ui` click acts with receipt and Undo; `cli` applies on `y`; m, a, j only create a waiting proposal); **D** post (only inbox rows or the owner's draft or cache rows); **X** never (app screens only).
- Actors: u ui, c cli, m local_model, a agent, j job, n connector.
- Tier: lowest agent tier that allows it (A default, B designed but off, - never). Section 6.
- No tool starts with `propose_` (dry-run prefix).

**W1 Core spine**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `get_service_health` (service, migration, registry version) | R | u c m a j | A |
| `list_tools` (filtered by tier) | R | u c a | A |
| `get_today` | R | u c m a | B |
| `list_tasks`, `get_task`, `search_tasks`, `get_day_plan`, `get_week_plan`, `get_time_summary` | R | u c m j | B |
| `create_task` (focus target) | P | u c m a j | A |
| `assign_task_date` | P | u c m a | B |
| `update_task`, `complete_task` | P | u c m | - |
| `capture`, `sort_capture`, `keep_capture`, `trash_capture`, `inbox_accept`, `inbox_dismiss`, `inbox_snooze`, `set_setting` | U | u c | - |
| `list_captures` (private), `get_inbox` (titles untrusted) | R | u c m | - |
| `inbox_post(envelope)` | D | j n | - |
| `list_proposals`, `get_proposal` | R | u c; a own only | A |
| `history` | R | u c | - |
| `list_tool_events` (no text) | R | j | - |
| `apply_proposal`, `undo_action` | Apply | u c | - |
| `get_setting` | R | u c m j | - |
| `week_facts_capture` | Prov | u c j | - |

Renames: `get_registry_version` → `get_service_health`; `submit_inbox_item` → `inbox_post`; public `propose_from_suggestion` → `inbox_accept` (W6 keeps an internal handler `route_suggestion`, not in the registry); `dismiss_suggestion` → `inbox_dismiss`; `list_suggestions` → `get_inbox`; `week_facts_w1` → `week_facts_capture`.

**Shipped CLI commands (updated Dec 19 to match the Dec 18 code).** `bearplans_cli.py` on branch `review/dec18-atelier-rewards` has three read commands that map to registry names: `tools` → `list_tools`, `status` → `get_service_health` (calls `/api/health` today), `tasks` → `list_tasks` (calls `/api/tasks`, `--limit` 1-50). They call REST routes directly until the Phase 1 registry and `/api/tools` exist; then they go through the registry under these names.

**W2 AI runtime**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `get_ai_status` (Ollama, power, eval scores) | R | u c m a j | A |
| `list_ai_jobs`, `get_ai_job`, `get_assistant_metrics` | R | u c | - |
| `enqueue_ai_job` | U | u c j | - |
| `cancel_ai_job`, `pause_ai_jobs`, `resume_ai_jobs`, `run_ai_eval` | U | u c | - |
| `ask_assistant` | R | u c | - |

Renames: `get_eval_summary` (W6) → `get_ai_status`; `ask_assistant` drops `agent`.

**W3 Study**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `list_due_cards`, `list_exams`, `get_exam_window`, `get_exam_readiness` | R | u c m j | - |
| `get_study_stats` (per-day summary for W4) | R | u c m j | B |
| `get_card` | R | u c m | - |
| `get_study_queue`, `list_card_drafts` | R | u c | - |
| `get_source_chunk` | R | u c j | - |
| `get_active_review_session` | R | u j | - |
| `create_card` | P | u c m a | B |
| `save_exam` (create or move), `set_exam_topics`, `plan_exam_reviews` | P | u c m | - |
| `plan_week_reviews`, `adopt_scheduler_params` | P | u c j | - |
| `update_card`, `set_card_status`, `create_study_source`, `start_review_session` (no Undo), `suspend_course_cards` | P | u c | - |
| `record_review` (no Undo), `accept_card_draft`, `reject_card_draft`, `save_recall_check` | U | u c | - |
| `store_card_drafts` (cards with status `draft`) | D | j | - |
| `week_facts_study`, `today_cards_study`, `review_step_study_plan` | Prov | u c j | - |

**Interim REST routes.** The manual-card slice on branch `review/dec18-atelier-rewards` has routes under `/api/study`, not registry rows yet. Mapping: `GET /queue` = `list_due_cards` / `get_study_queue`; `GET /cards` and `GET /cards/{id}/answer` = `get_card`; `POST /cards` = `create_card`; `PATCH /cards/{id}` (front, back, `archived`) = `update_card` and `set_card_status` (archive = retired, restore = active); `POST /cards/{id}/reviews` = `record_review`. Until W1-M3, these writes keep per-feature `study_operations` receipts (exact retry, no Undo), so `create_card`, `update_card` and `set_card_status` have no W1 Undo yet. The routes have no actor concept, only the app's same-origin check on browser writes; the `record_review` refusal for `local_model`, `agent` and `job` becomes a registry test when Phase 1 lands.

Renames: `upsert_exam`, `set_course_exam_date`, `propose_exam_date` → `save_exam`; `add_study_source`, `propose_study_source` → `create_study_source`; `create_card_draft` → `create_card`; `get_exam_dates` → `list_exams`; `get_study_week_facts` → `week_facts_study`; `propose_exam_plan` → `plan_exam_reviews`; `propose_review_sessions_for_week` → `plan_week_reviews`; `propose_course_suspend` → `suspend_course_cards`.

**W4 Motivation**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `get_streak` (chain), `get_habit_strength` | R | u c m j | B |
| `get_forest`, `get_shop`, `list_reward_events`, `list_habits` (private), `get_focus_insights` | R | u c m j | - |
| `start_timer`, `pause_timer`, `resume_timer`, `finish_timer` (exist, no Undo), `mark_rest_day`, `set_pause`, `create_habit`, `update_habit` | P | u c m | - |
| `save_habit_plan`, `checkin_habit` | P | u c m j | - |
| `rate_focus_session`, `record_srbai`, `record_motivation_checkin` | U | u c | - |
| `set_rewards_visibility` (a W1 setting with dated on/off history; see note) | U | u | - |
| Grant coins, edit chain history, buy species | X | u screens | - |
| `week_facts_focus`, `week_facts_habits`, `week_facts_rewards`, `today_cards_motivation`, `review_step_motivation` | Prov | u c j | - |

**Hide rewards note.** The Dec 18 branch has a Hide rewards switch (Settings → Appearance) stored only in browser `localStorage` (key `bearplans.hideRewards`). The contract stays: `set_rewards_visibility` writes a W1 `app_settings` row (W1-M8a) and keeps dated on/off history, so hidden weeks and the ABAB test can be measured. The browser switch is partly built and moves to app settings when W1-M8a lands.

Renames: `propose_habit`, `propose_habit_suggestion` → `create_habit`; `store_if_then_draft` → `save_habit_plan` proposal; `get_motivation_facts` → split into three `week_facts_*`; `get_motivation_cards` → `today_cards_motivation`.

**W5 Planning and review**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `get_week_facts` | R | u c m j a | B (numbers) |
| `get_capacity` | R | u c m j | - |
| `get_estimate_check`, `get_calibration_summary` | R | u c m | - |
| `get_review_status`, `get_shutdown` (W5's shutdown flag) | R | u c j | - |
| `set_capacity` | P | u c m j | - |
| `set_placement_minutes`, `carry_over_week`, `add_review_note` | P | u c m | - |
| `record_estimate`, `save_shutdown`, `save_week_review`, `record_carryover_decisions` | U | u c | - |
| `store_review_draft` (to `weekly_reviews.draft_json`) | D | j | - |
| `week_facts_planning`, `today_cards_planning` | Prov | u c j | - |

Renames: `get_today_cards_w5` → `today_cards_planning`.

**W6 Connections and agents**

| Tools | Kind | Actors | Tier |
|---|---|---|---|
| `get_source_status` (agents: names, counts, codes) | R | u c m a j | A |
| `get_agent_profile` | R | u c a | A |
| `list_source_suggestions`, `get_source_suggestion`, `get_copy_list` | R | u c m | - |
| `get_calendar_events`, `get_calendar_busy_minutes` | R | u c m j | - |
| `get_candidate_text` (memory only, `extract_items` only) | R | j | - |
| `add_to_copy_list` | P | u c m | - |
| `mark_copy_list_items`, `copy_bcourses_assignment`, `purge_source` (typed confirm) | U | u c | - |
| `sync_source` | U | u c j | - |
| `edit_source_allowlist` | U | u | - |
| `store_extracted_items` (to `source_suggestions` + `inbox_post`) | D | j | - |
| `week_facts_connections`, `today_cards_connections`, `review_step_copy` | Prov | u c j | - |

Renames: `add_copy_list_item` → `add_to_copy_list`; `get_source_week_facts` → `week_facts_connections`; `get_course_news_card` → `today_cards_connections`.

**Proposal kinds** (each P tool name is a receipt kind, checked in code): `create_task`, `update_task`, `assign_task_date`, `complete_task`, `start_timer`, `pause_timer`, `resume_timer`, `finish_timer`, `mark_rest_day`, `set_pause`, `create_habit`, `update_habit`, `save_habit_plan`, `checkin_habit`, `create_card`, `update_card`, `set_card_status`, `create_study_source`, `save_exam`, `set_exam_topics`, `start_review_session`, `plan_exam_reviews`, `plan_week_reviews`, `suspend_course_cards`, `adopt_scheduler_params`, `set_placement_minutes`, `set_capacity`, `carry_over_week`, `add_review_note`, `add_to_copy_list`.

## 3. Data ownership

| Owner | Existing tables (repo) | New tables |
|---|---|---|
| W1 | `tasks`, `projects`, `planned_items`, `placement_times`, `placement_positions`, `task_capture_operations`, `assistant_actions`, `assistant_action_undos`, `migration_fingerprints` | `proposals`, `apply_receipts`, `tool_events`, `captures`, `inbox_items`, `app_settings`, `today_impressions`, `areas` (later); flag `tasks.standing` |
| W2 | `applicant_profile`, `saved_answers` | `ai_jobs`, `assistant_runs`, `model_eval_passes`; model config as `ai.*` settings |
| W3 | `study_cards` (FSRS state in `fsrs_state_json`, plus `due_at`), `study_reviews`, `study_operations` (Dec 18 branch, migration 0028) | `study_topics`, `study_sources`, `study_chunks`, `card_draft_batches`, `review_sessions`, `recall_checks`, `exams`, `exam_topics`, `scheduler_params`; follow-up columns on `study_cards` and `study_reviews` (W3 §3.2) |
| W4 | `timer_sessions`, `timer_intervals`, `timer_operations`, `timer_interruptions`, `session_corrections`, `session_correction_baselines`, `trees`, `trees_with_species`, `coin_enrollments`, `coin_ledger`, `coin_adjustments`, `owned_species`, `shop_operations` | `streak_marks`, `motivation_checkins`, `experiment_periods`, `focus_session_ratings`, `habits`, `habit_plans`, `habit_checkins`, `srbai_responses`, `reward_events` (Stage B) |
| W5 | `closed_weeks`, `closed_placements`, `carryover_operations` | `estimate_log`, `placement_minutes`, `closed_placement_minutes`, `capacity_template`, `capacity_override`, `day_shutdowns`, `shutdown_items`, `weekly_reviews`, `carryover_reviews`, `review_notes`, `week_facts_cache` |
| W6 | `source_courses`, `source_assignments`, `source_sync`, all `google_*` tables | `source_messages`, `source_suggestions`, `copy_list_items`, `source_allowlist` |

**Study table names (updated Dec 19 to match the Dec 18 code).** The code's names win, since renaming shipped tables costs a migration: `study_cards` = the design's `cards`, its `fsrs_state_json` column replaces `card_fsrs`, and `study_reviews` = `review_log`. Elsewhere in these docs, read `cards` as `study_cards` and `review_log` as `study_reviews`.

**Migration ledger.** `0027_job_application_helper.sql` is the last migration on `main`; `0028_study_cards.sql` is on branch `review/dec18-atelier-rewards` (not merged); the next free number is **0029**. Every new migration takes the next free number when it is written, never a number fixed in a plan.

**Inbox split (as the brief says).** `inbox_items` (W1) holds the only status (`new`, `accepted`, `dismissed`, `changed`, `snoozed`, `expired`) and a display copy. Content, with no status, stays in `source_suggestions` (W6), `card_draft_batches` (W3) or `proposals` (W1); that row is the master.

Envelope: `producer`, `producer_ref`, `type` (`suggestion`, `proposal`, `bundle`), `kind`, `title`, `why`, `evidence`, `source_link`, `destinations`, `dedupe_key`, `proposal_id`, `expires_at`.

Inbox kinds: `exam_date`, `exam_scope`, `reading`, `deadline`, `logistics`, `event`, `habit_hint` (W6; `other` is counted, never posted); `card_drafts` (W3, bundle); `exam_mode`, `checkin_detected` (W4); `agent_proposal`. Cap: 20 new items per producer a day; over 5 similar items become one bundle (a first bCourses backfill = one bundle per course).

## 4. Jobs

Jobs live in **W1's one tool registry** as kind `job`. W2 owns the runner and a JobSpec code object with the same name (`model_policy`, `schema`, `validators`, `sink`, `fallback`, `suites`, `priority`, `power_rule`); a test checks the names match.

- Status (W2's names): `queued`, `running`, `done`, `failed`, `cancelled`, `expired`, `waiting_power`, `waiting_ollama`.
- Model rule: rules, then 8B; a 4B replaces it only after passing all its suites 3 of 3 runs on the pinned digest ("4B cand.").
- Only model jobs pause on battery.

| Job (`job:<name>`) | Purpose | Model | Output goes to | Suites |
|---|---|---|---|---|
| `capture_guess` | W1 | Rules; 8B if rules < 80% of 60 samples; 4B cand. | `captures.guess_json` | S16 |
| `source_sync` | W6 | none | `source_messages`, `source_suggestions`, `inbox_post` | S10, S12, S13, S15 |
| `extract_items` | W6 | 8B, no `tools`; 4B cand. | `store_extracted_items` | S9, S11, S14 |
| `calendar_exam_scan` (+ assignment titles) | W6 | none | `exam_date` suggestions | S60 |
| `source_retention` | W6 | none | deletes expired cache rows | S15 |
| `draft_card_questions` | W3 | 8B; 4B cand. | `store_card_drafts` + one bundle | S3, S4, S6, S7, S30 |
| `check_card_support` (optional) | W3 | 8B now; 4B cand. | warning badge on a draft | S31 |
| `fit_scheduler_params` | W3 | none | `adopt_scheduler_params` proposal | S33 |
| `draft_if_then`, `draft_coping_plan` | W4 | 8B now; 4B cand. | `save_habit_plan` proposal | S40, S41 |
| `suggest_anchors` (later) | W4 | 8B | habit-form proposal | S42 |
| `habit_detect` | W4 | none | `checkin_detected` proposal, shown as a Today card | S43 |
| `exam_mode_suggest` | W4 | none | `exam_mode` suggestion at E-7 | S43 |
| `prepare_week_facts` (Sun 17:30) | W5 | none | `week_facts_cache` | S51 |
| `draft_week_review` (Sun 17:30; on demand if missed) | W5 | 8B | `store_review_draft` (bank `prompt_ids`) | S5 |
| `label_reference_kind` (later) | W5 | 8B now; 4B cand. | estimate kind label | S52 |
| `job_application_draft` (exists) | W2 | 8B; 4B only after S20 passes 3 of 3 (existing 4B fallback to be gated) | extension text | existing tests, S20 |

Not queued (W2, P0): router and read specialists (S0-S2), max 4 reads each: study (`list_due_cards`, `get_study_stats`, `list_exams`), habits (`list_habits`, `get_habit_strength`), week (`get_week_facts`, `get_review_status`), inbox (`get_inbox`), plus W1 reads.

Dropped: quiz hint (S3b reserved), stuck-task helper (no `list_stuck_targets`, `list_earlier_unfinished`), habit week summary. Events are `tool_events` rows read with `list_tool_events`.

## 5. Week facts, Today cards, review steps

```
WeekFacts { schema_version: "week_facts.v1", week_start, week_end, as_of,
            week_type: normal | exam | break, sections: [Section] }
Section   { section, owner, provider, status: ok | not_available | low_data, facts: [Fact] }
Fact      { key: "<section>.<name>", label (<= 60 chars), value: int | float | date | null,
            unit: count | minutes | ratio | date | percent, n: int | null,
            status: ok | low_data, source_tables: [..] (debug only) }
```

Absent is not zero (`not_available`); max 12 facts a section, 60 total; one read; no free text.

| Section | Owner, provider | Facts (v1) |
|---|---|---|
| `planning` | W5 `week_facts_planning` | as W5 section 3.8 |
| `capture` | W1 `week_facts_capture` | made, sorted, hours to sort, open at review, found accepted/dismissed, proposals undone |
| `focus` | W4 `week_facts_focus` | minutes per day; sessions done/early/interrupted; minutes after 23:00 |
| `study` | W3 `week_facts_study` | reviews, days queue cleared, retention, due next 7 days, exams next 21 days |
| `habits` | W4 `week_facts_habits` | check-in rate per habit, habits paused, strength trend |
| `rewards` | W4 `week_facts_rewards` | coins earned, trees grown, chain days, passes used, active days this term |
| `connections` | W6 `week_facts_connections` | new exam dates, deadlines next 7 days, suggestions waiting, copy lines not copied, sync health |

**Today:** each `today_cards_<layer>` returns W1's `TodayCard`. Focus targets stay first; an anchor match lifts a habit card only among W4's cards. The review card shows Sunday 18:00 to Wednesday.

**Review steps** (W5 owns the stepper; a slot = owner panel + provider; writes use owner tools):

| # | Step | Owner | Light mode | Min |
|---|---|---|---|---|
| 1 | Get Clear: captures, inbox (W6's "Inbox step"), proposals | W1, `get_inbox` | pre-exam items | 3 |
| 2 | Look back: all sections, draft summary | W5 | yes | 2 |
| 3 | Reflect: 3 bank prompts | W5 | no | 3 |
| 4 | Motivation: SRBAI, check-in every 2 weeks, choices | W4, `review_step_motivation` | no | 2 |
| 5 | Close: existing End Week | W5 | yes | 0.5 |
| 6 | Triage unfinished targets | W5 | yes | 3 |
| 7 | Next week: capacity, review-session button, Copy all | W5, W3 `review_step_study_plan`, W6 `review_step_copy` | Copy only | 2 |
| 8 | Usefulness 1-5 | W5 | yes | 0.5 |

Full: about 16 min; light: about 7.

## 6. Agent and MCP access tiers

W6 owns contents; W2's gateway and MCP server enforce them.

| | Tier A Builder (default) | Tier B Coach read (off) |
|---|---|---|
| Real-data reads | rows marked A (health, tools, AI status, source status, profile, own proposals) | + rows marked B |
| Real-data proposals | `create_task` | + `assign_task_date`, `create_card` |
| Demo database (`--profile demo`) | full read, propose | same |
| Data leaves laptop | only agent-typed text | yes, so off unless Samuel opts in |

Tier 0 = no token. No tier gets Apply, Undo, X or private-text tools, settings, sync, jobs, timer, rewards, source messages, suggestions, copy list, inbox items, captures, reflections, raw `tool_events` or tokens. Checks: actors, tier, field allowlist. Proposals: 20 waiting, 24-hour expiry, kind `agent_proposal`.

## 7. Naming rules

- **Milestones:** `W1-M1` style, same numbers (W6.0 → `W6-M0`). Plans keep `Phase 0-6`, `C.0-C.5`.
- **Tools:** snake_case, verb first; owner's name wins unless jargon (`upsert_exam` → `save_exam`).
- **Exam window:** `get_exam_window` = E-7 to exam day, used by W1, W4 and W6. W5's `week_type = exam` = an exam falls Mon-Sun. Exam-week snooze hits only other courses' undated items.
- **Eval suites:** only `S<number>`; S0-S15 keep plan meanings (W5 extends S5). Reserved: W1 S16-19, W2 S20-29, W3 S30-39, W4 S40-49, W5 S50-59, W6 S60-69.

| Final | Was | Owner: what |
|---|---|---|
| S16 | W1-E1, W2 S16 | W1: capture guess (W1 schema) |
| S17 | W1-E2 | W1: every actor-tool-tier pair |
| S18, S19 | W1-E3, W1-E4 | W1: Today ordering; inbox flow |
| S20 | W2 S20 | W2: runner |
| S21 | W2 S21 + W6 S17 | W2 (W6 writes tier cases): agent surface, 200 calls |
| S30-S33 | W3 ST-1..4 (+ W2 S4b into S31) | W3: question quality; support check (catch ≥ 70%, false alarms ≤ 15%); quote guard; scheduling |
| S40-S42 | W4 M1-M3, W2 S19 | W4: if-then, coping, anchors |
| S43 | new | W4: chain, pay-once, detection rules |
| S50-S52 | W5 S16-S18 | W5: calibration, week facts, kind label |
| S60, S61 | W6 S16, S18 | W6: exam scan; Tasks page boundary |
| retired | W2 S17, S18 | jobs dropped |

## 8. Glossary

- **Allowlist**: The only things allowed; all else blocked.
- **AUC**: How well a score separates remembered from forgotten (0.5 coin flip, 1 perfect).
- **Backoff**: Wait longer before each retry.
- **BFCL**: A public test of tool calling.
- **Cloze**: A sentence with one word hidden to fill in.
- **Chunk**: A 500-1,000 word piece of notes.
- **Dedupe key**: A code marking two items as the same thing.
- **Digest**: Fingerprint of one exact model download.
- **Dry run**: Preview a change, then roll it back.
- **E-7**: 7 days before the exam.
- **Effect size d**: Size of a difference: 0.2 small, 0.5 medium.
- **FSRS**: Card scheduler that predicts when you forget.
- **Fuzzy match**: Text almost the same.
- **Gate row**: A line in GATES.md for work waiting on Samuel (max 3 open).
- **Gateway**: The one door all tool calls pass.
- **IMI**: Questionnaire on enjoying a task.
- **KV cache**: Model memory for the text it reads.
- **Log loss, RMSE**: How far predicted recall is from real recall (lower is better).
- **MCP**: Standard way outside agents call an app's tools.
- **Migration**: Numbered file that changes the database.
- **`num_ctx`, `num_predict`**: How much text the model reads, writes.
- **n-of-1, ABAB**: One-person study; rewards on, off, on, off.
- **Overjustification**: Rewards making an activity less enjoyable.
- **Overlay**: Extra reviews before an exam.
- **P80, p95**: Met 8 of 10 times; 95 of 100 runs this fast.
- **Prompt injection**: Hidden text steering the model.
- **Quarantined extraction**: Model reads outside text with no tools; code checks output.
- **Read model**: View computed from records, not stored.
- **Rebound**: Doing a habit the day after a miss.
- **Registry**: The one list of tools, owners, allowed callers.
- **Schema**: Exact fields and types data must have.
- **SDT**: Self-determination theory: choice, skill, connection drive motivation.
- **SRBAI**: Four questions on habit automaticity.
- **stdio**: Talking via terminal input and output.
- **Structured output**: Model answers in JSON matching a schema.
- **Trigger**: SQLite rule that blocks or adds changes.
- **`extra="forbid"`, `readOnlyHint`**: Reject unknown fields; MCP hint, not a guard.

## 9. Decisions taken

1. Destination tools take the owner's names (`save_exam`, `create_card`, `create_habit`, `add_to_copy_list`): owners build them.
2. One Accept/Dismiss path in W1, so status changes in one table.
3. Content in producer tables, status in `inbox_items`; name `source_suggestions`; C.1/C.2 tests restated.
4. Envelope gains `kind`: W3, W4, W6 route by it.
5. Jobs = registry entries plus W2 JobSpecs: one registry only.
6. W2's job status names win: W2 owns the runner.
7. "Rules, 8B, 4B by proof" for every job.
8. W5's Fact shape wins, plus `source_tables` and W1's `capture` section.
9. Fact cap 12 per section, 60 total: seven sections now.
10. W4 splits facts into three providers: one per section.
11. Chain words replace "streak days".
12. One provider pattern (`week_facts_`, `today_cards_`, `review_step_`) and reserved suite ranges end name and number clashes.
13. Eight review slots, 16 minutes: four layers needed a step.
14. No coins for the review (overjustification); W4 drops `week_reviewed`; Samuel may reopen.
15. W4 pulls study results, pays `due_cleared` daily; nobody else writes rewards.
16. Any finished review session, `quick` included, makes a day active.
17. Timer, coin, forest tables go to W4: focus sessions are its scope.
18. W5 owns `weeks.py`; End Week calls W1 to clear placements; W1 accepts `placement_minutes`.
19. Job-helper tables go to W2 with the job.
20. Tier is a registry column, so no row advertises blocked reads.
21. Token sets identity; W2 builds, W6 sets tiers.
22. Eval data and scores are W2's (`get_ai_status`).
23. Habit drafts return as `save_habit_plan` proposals; no W4 draft table.
24. Missing interfaces added: chunk, draft stores, session signal, candidate text, review note, event read.
25. Quiz hint, stuck-task helper, habit summary dropped: no owner defined them.
26. Review draft uses bank `prompt_ids`, with an on-demand run if 17:30 was missed.
27. Support check follows W3 (badge only, S31).
28. One exam window (E-7) from W3; Sunday look-ahead 21 days.
29. Ollama off: AI button hidden, manual forms stay.
30. W5 reads busy time through W6's tool.
31. W3's recall check sits after W4's session rating.
32. W1 adds `tasks.standing` (no deadline, never missed).
33. Study is top-level (W1 owns the map); W3's tab idea becomes an open decision.


## Round 2 corrections (2026-12-18)
- Tier B agents may call `get_today` and `get_week_facts` (actor `a` added; Tier B is still off by default).
- `get_shutdown` belongs to W5.
- Jobs marked "4B cand." run on 8B until the 4B passes its suites 3 of 3; this includes `job_application_draft`.
