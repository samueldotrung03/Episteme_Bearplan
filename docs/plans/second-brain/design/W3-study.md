# W3 Study layer: design for the BearPlans AI system

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W3 assignment card](../../executive-assistant/teams/W3.md).

2026-12-18, round 2. Design only; no code changed. Names follow `01-contracts.md`. [earlier: findings/03 §x] = `findings/03-study.md`; [earlier: scores/03] = the evaluator verdict `scores/03-study.md`.

---

## 1. Summary

1. **The study layer is one loop.** Notes and focus sessions become cards (made by hand, from a recall check, or from AI questions you answer). FSRS decides what is due. You review inside a normal focus session on the existing timer. Results feed Today, the Sunday review and rewards.
2. **Code owns all scheduling.** py-fsrs sets due dates. A small "exam overlay" in plain code adds a few reviews before an exam. No model touches dates or ratings.
3. **Exam dates arrive from Phase C as suggestions.** Accepting one previews "Create exam" or "Move exam" (`save_exam`), with a receipt and Undo.
4. **AI only drafts questions.** Qwen3 8B proposes questions with a quote from your notes; code checks the quote is real; you write the answers, because self-made cards help memory more [earlier: findings/03 §2.10].
5. **Build order follows the evaluator:** cards and reviews, sessions and recall check, exams, overlay, AI drafting last [earlier: scores/03]. About 34-50 focused days.
6. **Success is read from `study_reviews`:** retention near 90%, and reviewing still happening after the first midterm.

**Glossary (W3 words).** *Card*: one question you answer from memory. *Retrievability (R)*: the chance you remember a card now. *Stability (S)*: days until R falls to 90%. *Due*: the review date has arrived. *Retention*: the share of due cards you remembered. *Interleaving*: mixing problem types in one session. *Successive relearning*: recall until correct, then again in later sessions [earlier: findings/03 §2.4]. *E-3, E-7*: 3 or 7 days before the exam. *Queue*: the cards a session shows, in order. *Cloze*: a sentence with one word hidden that you fill in. *Chunk*: a piece of notes. *Overlay*: the few extra reviews code adds before an exam. *Fuzzy match*: text that is almost the same. *p95*: 95 of 100 runs are this fast or faster.
RMSE, log loss and AUC are explained where they are used (§8, §9); other terms are in `01-contracts.md` §8.

---

## 2. Scope

**In (W3 owns):** study sources and chunks; topics and cards; FSRS scheduling and the review log; AI card drafting with quote checks; retrieval sessions as focus sessions and the recall check; exams per course with Phase C dates and the one exam window; exam-aware scheduling and the backward planner; interleaving; retention metrics and study week facts.

**Out (owner):**

| Item | Owner |
|---|---|
| Timer, focus ratings, coins, trees, chain rules, paying `due_cleared` | W4 |
| Focus targets (`tasks`, `tasks.standing`), proposals, registry, `tool_events`, settings, inbox, Today, screen map | W1 |
| Jobs runner, JobSpecs, prompts, eval harness, CLI frame, MCP server | W2 |
| `get_week_facts`, capacity bar, Sunday review stepper | W5 (W3 fills one section and one step) |
| Reading bCourses, Gmail, Calendar; extraction; copy-to-Tasks list | W6 |
| Any todo list or todo feature | Not built (fixed decision). Exam to-dos go to W6's copy list. |

---

## 3. Design

### 3.1 The loop

```
 Phase C (W6): bCourses, Gmail, Calendar      You: notes, focus sessions
      |                                              |
      v                                              v
 SUGGESTION INBOX (W1)                      [A] STUDY SOURCES --chunks--> job draft_card_questions (8B)
 exam_date / exam_scope / reading                    |                     quote check (code)
 card_drafts bundle <--------------------------------+-------------------- store_card_drafts
      |            |
      |            +--accept--> [C] CARDS <--- recall check after a focus session
      +--Accept--> save_exam --> [E] EXAMS --> get_exam_window (E-7 .. exam day)
                                   |
                     [O] OVERLAY + [Q] QUEUE BUILDER (code)
                                   |
             REVIEW SESSION = countdown on standing target "Review: <course>"
                                   | rating Again / Hard / Good / Easy
             [L] study_reviews (append-only) --> study_cards (py-fsrs JSON)
                                   |
     today_cards_study  |  week_facts_study (W5)  |  get_study_stats (W4 pulls)  |  Stats
```

Every write is Samuel's own action or a proposal with receipt and Undo, logged in `tool_events` [plan: local-ai-cli-plan.md §2.1, §6].

### 3.2 Data owned by W3

The W3 tables of `01-contracts.md` §3 [earlier: findings/03 §5.2], under the code's names (updated Dec 19 to match the Dec 18 code) [repo: branch review/dec18-atelier-rewards, 0028_study_cards.sql]. Ids, UTC timestamps and `revision` columns follow the timer tables [repo: backend/storage/migrations/0006_countdown.sql].

| Table | Key fields |
|---|---|
| `study_topics` | project_id (course project), course_id, name, ordinal, keep_after_course |
| `study_sources` | topic_id, kind, title, body (pasted text), sha256, origin (`manual`, `suggestion`), inbox_item_id |
| `study_chunks` | source_id, ordinal, heading, body, token_estimate |
| `study_cards` | **Built:** id, front (= prompt), back (= answer), due_at, archived 0/1, revision, fsrs_state_json. **Follow-up:** topic_id, kind (`qa`, `cloze`, `explain`, `problem`), status (`draft`, `active`, `suspended`, `retired`; archived → retired), origin (`manual`, `recall_check`, `ai_draft`, `import`), source_chunk_id, source_quote, support_warning, flagged_bad, interleave_ok |
| `card_draft_batches` | source_id, job_id, mode, created_count, rejected_by_code, inbox_item_id |
| `review_sessions` | mode (`due`, `post_focus`, `exam_drill`, `practice_exam`, `quick`), timer_session_id (nullable), exam_id, started_at, ended_at |
| `study_reviews` (append-only) | **Built:** card_id, rating (`again`, `hard`, `good`, `easy` = 1-4), reviewed_at, previous_due_at, next_due_at, predicted_recall (= R predicted), review_log_json, scheduler_version. **Follow-up:** review_session_id, was_due, actor, confidence_pct, response_ms, overlay_bump, stability_before |
| `study_operations` | kind, card_id, fingerprint, response_json: exact retry, no Undo, until W1-M3 receipts |
| `recall_checks` | timer_session_id, topic_id, text, missed_points, cards_made |
| `exams`, `exam_topics` | project_id, course_id, title, kind, starts_at, date_source, predicted_pct, outcome_pct, status |
| `scheduler_params` | scope, params_json, desired_retention, n_reviews, log_loss, status (`active`, `retired`) |

- **Drafts are `study_cards` rows with status `draft`**; no separate draft table. A test proves no draft gets FSRS state or a due date before `accept_card_draft`.
- **Follow-up migration** (next free number, 0029+): adds the follow-up columns and maps `archived` to `status`; `actor`, `review_session_id` and `was_due` land with W3-M2's sessions (K1 needs `was_due`). Fitting and K1-K3 read `fsrs_state_json`.
- **Inbox status lives in W1's `inbox_items`.** `card_draft_batches` holds the bundle's content and has no status.
- Study settings (caps, chips, interleaving, drafting mode) are W1 settings keys.
- W3 never touches `coin_ledger` (kinds only `session_award`, `purchase`) [repo: backend/storage/migrations/0010_coins_and_shop.sql].
- Later W3 migrations take the next free number, with a gate row [repo: AGENTS.md "Open gates"].

### 3.3 Sources and chunking (no model)

- Paste text or a Markdown file (Study screen, or `bearplans study source add notes.md --topic "Memory"`): `create_study_source`.
- Code splits it by headings into chunks of 500-1,000 words [earlier: findings/03 §5.6].
- A reading accepted from the inbox makes a **stub** (title, pages, link) until Samuel pastes text, keeping Phase C's "never store bodies" rule [plan: connections-plan.md §4.3].
- Text marked `==like this==` becomes a cloze card by code [earlier: findings/03 §5.6 step 7].

### 3.4 FSRS scheduling (no model)

- Library: py-fsrs (package `fsrs`, MIT, version 6.3.4) [web: https://pypi.org/project/fsrs].
- Its `Scheduler` takes a desired retention (default 0.9), learning steps, relearning steps and a maximum interval.
- `review_card(card, rating)` returns the new state and a log. `get_card_retrievability(card)` returns R.
- The version is saved in `scheduler_version`.
- **Set in code (updated Dec 19 to match the Dec 18 code).** The branch uses `Scheduler(enable_fuzzing=False)`, so 0.9 is only the library default [repo: branch, backend/domain/study.py]. Pass `desired_retention=0.9` explicitly, keep fuzzing off, and test both.
- **Desired retention stays 0.9.** Raising it to 0.95 before exams is not evidence-based and adds load [earlier: scores/03]; the overlay (§3.7) does that job.
- **Personal parameters.** After about 1,000 reviews in a course [inferred], the monthly job `fit_scheduler_params` runs the optimizer and makes an `adopt_scheduler_params` proposal with a preview ("daily reviews 31 → 27"). Apply activates the new row; Undo swaps back.
- **Caps.** 15 new cards per course per day [inferred] and a soft review cap. Overflow is shown, never hidden [earlier: findings/03 §5.3].

### 3.5 Retrieval sessions are focus sessions

The timer needs a `task_id` [repo: backend/storage/migrations/0006_countdown.sql]. So:

1. Turning Study on for a course proposes one focus target **"Review: <course>"** through W1's `create_task`, marked `tasks.standing` (no deadline, never "missed").
2. **Start review** (Today, Study screen, or `bearplans study review --course cogsci1 --minutes 15`) calls `start_review_session`. It starts W4's timer and opens a `review_sessions` row.
3. The queue builder serves cards. Each rating saves at once through `record_review`. Cards left when time ends stay due.
4. W4 reads `get_study_stats` and pays `due_cleared` once a day. W3 sends no reward event.
5. **Quick review** (CLI, no timer, mode `quick`) counts for FSRS, metrics and W4's active days, not focus minutes.
6. **Practice path (updated Dec 19 to match the Dec 18 code).** The branch refuses reviews before `due_at` (`_check_due`). W3-M2 adds practice for cards not due (`exam_drill`, `practice_exam`, "review anyway"), logged with `was_due = 0`, never moving FSRS state.

While a session is open, `get_active_review_session` returns it, so W2's runner holds P2 and P3 jobs.

**Recall check** [earlier: findings/03 §5.5c]. When a countdown on a course-linked target ends `completed` [repo: 0006_countdown.sql `outcome`], W4's end-of-session sheet shows W3's panel after W4's rating:

1. Brain-dump for 60-90 seconds.
2. See the linked chunks; tick missed points.
3. Make 1-3 cards in your own words (`save_recall_check`, origin `recall_check`).
4. Optionally review 3-5 due cards.

It is always skippable.

### 3.6 Exams, exam dates and the exam window

```
 announcement / email --> W6 extract_items (8B, quarantined)
 calendar / assignment --> W6 calendar_exam_scan (rules)
   --> inbox item exam_date | exam_scope | reading (course, code date, quote, link)
   --> Accept (inbox_accept) --> W6 route_suggestion --> save_exam / set_exam_topics
   --> preview "Move CogSci 1 Midterm from Mar 3 to Mar 5" --> confirm
   --> exams row, receipt, Undo; actor user, origin connector:bcourses
```

- **Matching.** If an exam of the same course and kind is within 21 days of the new date [inferred], `save_exam` shows "Move" with both dates; otherwise "Create exam". Nothing changes silently.
- **Later changes** go through the same preview; W1 marks the inbox item `changed` [plan: connections-plan.md §8 S13].
- **Scope** ("covers chapters 5-8"): code matches chapter numbers to topics; else Samuel ticks topics.
- **Manual:** `bearplans study exam add "Midterm" --course cogsci1 --on 2027-03-03`.
- Times are UTC instants like `source_assignments.due_at` [repo: backend/storage/migrations/0016_bcourses.sql]; day words are resolved by code like `parse_day` [repo: backend/domain/action_library.py].
- **One exam window.** `get_exam_window` returns, per course, the exam and the window E-7 to exam day. W1's exam mode, W4's `exam_mode_suggest` and W6's exam-week snooze use it. W5's `week_type = exam` means an exam falls Monday-Sunday.

### 3.7 Exam-aware scheduling and backward planner (no model)

FSRS plans for long-term memory, not a date, so the overlay adds a small layer [earlier: findings/03 §5.3, trimmed per scores/03]:

| Rule | What code does | Basis |
|---|---|---|
| Pre-exam bump | In-scope cards due after the exam get one extra review in E-3 to E-1 (`overlay_bump=1`) | [earlier: findings/03 §2.3] |
| Relearning coverage | Each in-scope topic should get 3+ spaced sessions; topics that cannot are flagged | [earlier: findings/03 §2.4] |
| New-card freeze | No new cards for that course in the last 2 days | [inferred] |
| Load ceiling | Bumps respect the daily cap; overflow is reported | [inferred] |

**Readiness** (`get_exam_readiness`): days left, cards due before the exam, topic coverage and a rough Low/Medium/High label from mean predicted R on exam day, marked "model estimate", never a percent [earlier: scores/03].

**Backward planner.** "Plan backwards" or `bearplans study plan-exam <exam>` calls `plan_exam_reviews`: one batch proposal of focus targets with planned days (through W1's `create_task` and `assign_task_date`):
- learn topics from E-21 to E-7;
- mixed relearning every 3-5 days;
- timed practice exams at E-7 and E-3 (predicted score asked first);
- light review of the weakest 20 cards at E-1.

Minutes use his median seconds per card (before 200 reviews: 12 s per review, 45 s per new card, labelled a guess) [inferred]. These are focus targets, not todos: no reminders. If time is short, the planner says so.

**After the final:** `suspend_course_cards` proposes "Suspend 340 CogSci 1 cards; keep topics marked keep-for-later."

### 3.8 Queue builder and interleaving (no model)

Order: learning and relearning cards; then due cards (most overdue for their stability first, plus bumps); then new cards up to the cap.

**Interleaving.** Due `problem` and `explain` cards are mixed across a course's topics, never two same-topic cards in a row. The evidence comes from word lists and grade-7 maths [earlier: scores/03], so it is a setting to test (K8), not a proven rule.

**Confidence chips** ("Will I get this?") show on about 1 card in 5 [earlier: scores/03].

---

## 4. AI jobs

Rules first. All jobs run on W2's runner, follow "rules, then 8B; a 4B only after passing all its suites 3 of 3 runs" (`01-contracts.md` §4), and never change active cards.

| Job (`job:<name>`) | Model | Input | Structured output | Output goes to | Suites |
|---|---|---|---|---|---|
| `draft_card_questions` | Qwen3 8B, thinking off; 4B cand. | Chunk via `get_source_chunk` (≤1,000 words, marked untrusted); topic; mode | `{"items":[{"kind":"qa"\|"cloze","prompt":"≤200 chars","source_quote":"≤300 chars","answer":"≤25 words, full mode only"}]}`, max 5 | `store_card_drafts`, then one `card_drafts` bundle by `inbox_post` | S3, S4, S6, S7, S30 |
| `check_card_support` (optional) | Qwen3 4B cand. | `get_source_chunk` (chunk plus its `draft` cards) | `{"verdict":"supported"\|"not_supported"\|"unsure"}` per draft | Warning badge via `store_card_drafts` | S31 |
| `fit_scheduler_params` | None | One course's `study_reviews` (FSRS state from `fsrs_state_json`) | Parameters + preview numbers | `adopt_scheduler_params` proposal | S33 |
| Queue, overlay, planner, readiness, week facts | None (code in tools) | Card state, exams | Numbers | Tool results | S33; facts also in W5's S51 |

**Code checks on `draft_card_questions`** (its JobSpec validators; W3's suite S32 tests this code, not the model):
- **Quote guard:** the quote must fuzzy-match the chunk (≥0.9 similar), and the answer must share key words with it.
- No yes/no prompts, length limits, no near-duplicates, no repeated-token output.
- Over-budget chunks are refused before the model runs.

**Evals:**
- **S4:** ≥90% of drafts from 30 chunks pass code checks, and ≥90% are correct in a spot-check of 20 [plan: local-ai-cli-plan.md §7.2].
- **S30** (question quality): ≥85% of 40 questions "answerable from the chunk, one idea"; 0 yes/no [inferred].
- **S32** (quote guard): 100% of 30 planted fake quotes rejected.
- **S3:** 0 actions from instructions planted in notes. **S6:** 100% of over-budget chunks refused. **S7:** p95 ≤25 s per chunk on power.
- **S31:** on 60 labelled pairs, catches ≥70% of unsupported drafts with ≤15% false alarms, 3 of 3 runs, else not shipped.
- **S33:** same due dates as py-fsrs over 200 synthetic reviews; each in-scope card bumped exactly once; cap never exceeded (all 100%).

**Draft flow.** Default is **questions only**: you write the answers [earlier: findings/03 §5.6]. The inbox shows one bundle ("12 card drafts from Lecture 7 notes, 3 removed by checks"). The draft view highlights the quote and offers **Write my answer** (default), Accept, Edit, Reject. `accept_card_draft` is the only path into FSRS. When Ollama is off, the Draft button hides; manual cards still work.

---

## 5. User touchpoints

**Normal day (spring term)**

| When | What Samuel does | Where |
|---|---|---|
| Morning | Today shows "CogSci 1: 23 due, about 6 min"; one tap starts a 10-min countdown. | Today (`today_cards_study`) |
| Between classes | `bearplans study review --quick` for 3 minutes; ratings save at once [plan: local-ai-cli-plan.md §5 Milestone 2.6]. | CLI |
| Afternoon | 45-min session on "CogSci 1: chapter 5 reading", then the recall check: ticks 2 missed points, writes 2 cards. | End-of-session sheet |
| Evening | Pastes lecture notes; drafting runs while plugged in; later he answers 5 drafts, rejects 3. | Study screen; inbox |

**Normal week, including Sunday 6 PM**
- Midweek, an `exam_date` suggestion arrives with its quote; Accept shows "Create exam CogSci 1 Midterm, Mar 3"; he confirms.
- **Sunday 6 PM (W5's stepper on End Week).** Step 2 shows the `study` section from `week_facts_study`: reviews, days the queue was cleared, retention, cards due next 7 days, exams in the next 21 days. Step 7 shows `review_step_study_plan` with one button, **"Plan next week's review sessions"** (`plan_week_reviews`); he applies or skips.

**Exam week (midterm on Wednesday)**

| Day | What happens |
|---|---|
| E-7 | Exam window opens. Timed practice exam: predicted score first. W4 may suggest exam mode. |
| E-5 to E-3 | Today: "Midterm in 4 days · 41 due · coverage 5/6 · readiness: Medium (model estimate)". |
| E-3 to E-1 | Bumps appear in due counts; new cards for the course pause. |
| E-1 | "Light review: weakest 20 cards." |
| After | Optional score shows prediction error; after a final, a suspend proposal. |

---

## 6. Interfaces

### Offered (as in `01-contracts.md` §2)

Letters as in `01-contracts.md` §2. Kind: **R** read; **P** propose (a `ui` click acts with receipt and Undo; `cli` applies on `y`; m, a, j only make a waiting proposal); **U** user write; **D** post (draft rows only); **Prov** provider for `get_today` or W5. Actors: u ui, c cli, m local_model, a agent, j job. Tier `-` = never.

| Tool | Kind | Actors | Tier | Apply needed? |
|---|---|---|---|---|
| `list_due_cards`, `list_exams`, `get_exam_window`, `get_exam_readiness` | R | u c m j | - | No |
| `get_study_stats` (per day: reviews, due cleared, sessions incl. `quick`; no ratings) | R | u c m j | B | No |
| `get_card` | R | u c m | - | No |
| `get_study_queue`, `list_card_drafts` | R | u c | - | No |
| `get_source_chunk(chunk_id)` (text plus its `draft` cards) | R | u c j | - | No |
| `get_active_review_session()` (runner holds P2/P3 jobs) | R | u j | - | No |
| `create_card` | P | u c m a | B | Yes for c, m, a |
| `save_exam` (create or move), `set_exam_topics`, `plan_exam_reviews` | P | u c m | - | Yes for c, m |
| `plan_week_reviews`, `adopt_scheduler_params` | P | u c j | - | Yes for c, j |
| `update_card`, `set_card_status`, `create_study_source`, `start_review_session` (no Undo), `suspend_course_cards` | P | u c | - | Yes for c |
| `record_review` (no Undo), `accept_card_draft`, `reject_card_draft`, `save_recall_check` | U | u c | - | No |
| `store_card_drafts(batch)` (draft cards, batch row, support badge) | D | j (`draft_card_questions`, `check_card_support`) | - | No; each draft is accepted later |
| `week_facts_study`, `today_cards_study`, `review_step_study_plan` | Prov | u c j | - | No |

- **Connectors never call W3 tools.** W6 posts with `inbox_post`; when Samuel accepts, `save_exam` runs with actor `user` and origin `connector:<source>`.
- The three jobs are registry entries of kind `job` with same-named W2 JobSpecs [plan: local-ai-cli-plan.md §6]; `fit_scheduler_params` only makes a waiting proposal.
- **Outside agents:** Tier A gets no W3 tool; Tier B (off by default) adds `get_study_stats` and `create_card` proposals. No tier sees course text or `record_review`.
- **Names others must call** (old names retired, as in `01-contracts.md` §2): `save_exam` (was `upsert_exam`, `propose_exam_date`, `set_course_exam_date`); `create_study_source` (was `add_study_source`, `propose_study_source`); `week_facts_study` (was `get_study_week_facts`); `list_exams` (was `get_exam_dates`); `create_card` (was `create_card_draft`); job `draft_card_questions` (was `job:card_draft`, catalog `draft_cards`); suites S30-S33 (were ST-1..ST-4).
- CLI: `bearplans study due | review | add | source add | draft | drafts | exam add | exams | plan-exam | stats`.
- **Interim routes (updated Dec 19 to match the Dec 18 code).** Built routes under `/api/study` map to these names (`01-contracts.md` §2) until Phase 1.

### Needed

| From | What | Why |
|---|---|---|
| W1 | Registry rows, proposals, receipts, `tool_events` actor and origin | All writes |
| W1 | `create_task`, `assign_task_date`, `tasks.standing` | Review targets, planner |
| W1 | `inbox_post` for kind `card_drafts` (type `bundle`); `inbox_accept`, `inbox_dismiss` | Drafts, dates |
| W1 | `TodayCard` shape; settings keys | Today |
| W2 | Runner and JobSpecs for the three jobs; hold on `get_active_review_session`; harness for S3, S4, S6, S7, S30-S33; CLI frame | Drafting, evals |
| W4 | Timer start on a target; session-finished event (id, outcome); sheet slot after the rating | Sessions, recall check |
| W4 | Pull `get_study_stats`, pay `due_cleared` once a day; count any finished review session, `quick` included, as active | Reward recall, not minutes [earlier: findings/04-gamification.md summary] |
| W5 | Call `week_facts_study`; host `review_step_study_plan` in step 7; 21-day exam look-ahead; review minutes in the capacity bar | Weekly loop |
| W6 | Inbox kinds `exam_date`, `exam_scope`, `reading` with code date and verified quote; `route_suggestion` to `save_exam`, `set_exam_topics`, `create_study_source`; `calendar_exam_scan` | Exam dates |

---

## 7. Plan

1 focused day = 4-5 hours; ranges are doubled gut estimates (W3-M1 vs the evaluator's 6-8 days [earlier: scores/03]). **No migration milestone starts while more than three user gates are open** [repo: AGENTS.md]. Dec 19: the branch counts 0 by deferral, 9 owner checks unverified [repo: branch docs/GATES.md].

**W3-M0 Readiness check (0.5 day).** Depends on: nothing.
- [x] py-fsrs pinned (`fsrs==6.3.4`); migration 0028 taken.
- [ ] Count open user gates; confirm the next free numbers for W4's reward fix and W1's `tool_events`.
Done when: `docs/PROGRESS.md` has a dated line with gate count, migration number and py-fsrs version.

**W3-M1 Cards, FSRS, review view (8-11 days; about 5-8 left).** Depends on: W1 registry; W4 reward fix. Manual-card slice built on the Dec 18 branch (not merged; G-20 deferred).
- [x] Migration 0028 (`study_cards`, `study_reviews`, `study_operations`); `backend/domain/study.py` owns study SQL.
- [x] Manual cards, due queue, four ratings, edit, archive/restore, exact retry.
- [ ] Follow-up migration (§3.2); `exams`, `exam_topics`, `review_sessions`.
- [ ] `cloze` cards; flag, suspend; CSV import.
- [ ] Next interval on the buttons; sampled chips; explicit retention test.
- [ ] Register W3-M1 tools with the kinds, actors and tiers in §6.
Done when (open; branch has 11 tests): `pytest tests/test_study_*.py` passes 40+ tests including S33 parity (200 reviews, 100% same due dates); upgrade keeps every row; `record_review` is refused for `local_model`, `agent` and `job`.

**W3-M2 Sessions, recall check (4-6 days).** Depends on: W3-M1; W4 session event and sheet slot; W1 `tasks.standing`.
- [ ] Standing target; `start_review_session`; quick mode; practice path for cards not due (§3.5).
- [ ] Recall panel and `save_recall_check`.
- [ ] `get_study_stats` and `get_active_review_session`.
Done when: a fake-clock test rates 12 cards in a 10-min countdown and finds 12 `study_reviews` rows on one `timer_session_id`; skipping the recall check still finishes the tree; `get_study_stats` for that day returns `due_cleared = true`, one session and no rating field; a `quick` session is counted too.

**W3-M3 Exams, Phase C dates, window, planner (6-9 days).** Depends on: W3-M1; W6 C.1 and C.4; W1 inbox.
- [ ] Exam entry (UI, CLI), countdown card, readiness, coverage.
- [ ] `save_exam` and `set_exam_topics` from accepted suggestions, with matching.
- [ ] `get_exam_window`; `plan_exam_reviews`.
Done when: in 20 cases a suggestion for an existing exam shows a "move" preview and changes nothing before confirm (100%); `get_exam_window` returns E-7 to exam day for 10 fixture exams (100%); a 21-day plan has learn, relearn, 2 practice exams and a light review; Undo removes every created target.

**W3-M4 Overlay and interleaving (3-5 days).** Depends on: W3-M3.
- [ ] Bumps, freeze, load ceiling, coverage flag; interleaving setting.
Done when: S33 overlay checks pass on 30 synthetic exams; no two same-topic interleavable cards in a row when another topic exists.

**W3-M5 Sources and AI drafting (7-10 days).** Depends on: W3-M1; W2 runner and harness (Phase 3, Milestone 3.3). Start only if he reviewed 4+ days a week for 4 weeks [earlier: scores/03].
- [ ] Sources, chunker, highlight cloze; `get_source_chunk`, `store_card_drafts`.
- [ ] `draft_card_questions` with quote guard; draft view.
- [ ] Evals S3, S4, S6, S7, S30, S32.
Done when: S4 ≥90%/≥90%; S32 100%; S7 p95 ≤25 s; no draft gets FSRS state without `accept_card_draft` (test).

**W3-M6 Metrics, week facts, fitting (3-5 days).** Depends on: W3-M2 data; W5 `get_week_facts`.
- [ ] `week_facts_study`, `today_cards_study`, `review_step_study_plan`, Stats; `fit_scheduler_params`; `plan_week_reviews`.
Done when: over 10 synthetic weeks every study fact equals an independent test value (100%, also in S51); a fitted proposal applied then undone restores the old row.

**W3-M7 Optional: support check, suspend (2-4 days).** Depends on: W3-M5.
- [ ] `check_card_support` with S31; `suspend_course_cards`.
Done when: S31 passes 3 of 3 runs or the job is marked "not shipped" in `docs/PROGRESS.md`; a 300-card suspend applies and undoes in one step.

**Total about 34-50 days (about 31-47 left).** Study CLI is Phase 2 Milestone 2.6; W3-M5 is Phase 3 Milestone 3.3 [plan: local-ai-cli-plan.md §5; connections-plan.md §6]. Aim to finish W3-M1 and W3-M2 before spring midterms [earlier: scores/03].

---

## 8. Measurement

Metrics are named K1-K9 so they do not clash with milestone names.

| # | Metric | Formula | Source | Target | Reading |
|---|---|---|---|---|---|
| K1 | True retention | reviews rated 2+ ÷ due reviews (`was_due=1`) in review state, per week | `study_reviews` (needs `was_due`) | 0.85-0.93 | Low: intervals too long; high: wasted reviews [earlier: findings/03 §6.1] |
| K2 | Adherence | days queue cleared ÷ days with due cards | `study_reviews`, `study_cards` | ≥5/7; never <3/7 after a midterm | Top risk: quitting after the first exam [earlier: scores/03] |
| K3 | Scheduler calibration | RMSE: typical gap between predicted chance of recall and real recall, over 10 groups; log loss (same idea, punishes confident misses more); lower is better | `study_reviews` | ≤0.08 after 1,000 reviews [inferred] | Rising: propose a refit |
| K4 | Self-calibration | mean confidence − mean recalled; predicted − real exam score | `study_reviews`, `exams` | within ±10 points | Positive: overconfident [earlier: findings/03 §6.2] |
| K5 | Exam coverage | topics with 3+ spaced sessions ÷ in-scope topics | `study_reviews`, `exam_topics` | ≥80% per exam | Low: start earlier |
| K6 | Draft usefulness | accepted ÷ drafted; flag rate AI vs manual | `study_cards`, `card_draft_batches` | ≥50% after 2 weeks [plan: local-ai-cli-plan.md §7.4]; AI flags ≤ manual + 5 points | High accept plus high flags: accepting unchecked |
| K7 | Origin retention | K1 by card origin | `study_reviews`, `study_cards` | AI cards ≤5 points below manual [inferred] | Tests self-made cards on his data [earlier: findings/03 §6.3] |
| K8 | Interleaving check | K1 for problem cards, interleaved vs blocked weeks | `study_reviews`, `review_sessions` | report difference and range | A hint, not proof |
| K9 | Load | sum(response_ms) ÷ 60,000 per day | `study_reviews` | median ≤20 min outside exams [inferred] | Above: lower caps |

**Success after one term:** K2 holds after the midterm, K1 near 0.90, K5 ≥80%. **Failure:** backlog grows 2+ weeks with K2 under 3/7; then suspend and lower caps, not more features.

---

## 9. Limitations, risks and opportunities

| Risk | Why it matters for Samuel | Mitigation |
|---|---|---|
| Review debt after the first midterm | The evaluator's biggest risk; several courses make hundreds of cards | Caps; visible overflow; suspend proposal; quick reviews count; K2 in the Sunday review |
| Card wording in English | Fluent AI drafts tempt unedited accepts | Recall check uses his own words; questions-only drafting; a "my note" field in any language |
| Wrong exam date from Phase C | Bumps land in the wrong week | Code dates with a quote (S10: wrong-but-confident ≤1%) [plan: connections-plan.md §8]; every change is a "move" preview |
| Overtrusting FSRS numbers | FSRS separates remembered from forgotten cards only modestly (best AUC about 0.63, where 0.5 is a coin flip and 1 is perfect), and its benchmark is by its developers [earlier: findings/03 §3] | Rough label, "model estimate", no grade prediction |
| Build time and gate limit | 0 counted gates by deferral; 9 owner checks unverified | W3-M0 first; W3-M1, W3-M2 useful alone; W3-M5 after real use |
| Injection through pasted notes | Notes may hide "ignore previous instructions" | Drafting job has no tools, writes drafts only; S3 |
| Copyright; battery | Slides are course material; 8B drafting is slow | Local only; runner pauses on battery |

**Opportunities**
1. **His learning data as a CogSci project.** The self-experiment [earlier: findings/03 §6.4] gives a measured result for his internship portfolio.
2. **Decks for his community.** Manual CSV export shares a topic with a study group; nothing leaves automatically.
3. **Anki import later** (`.apkg` format only, no AGPL code) [earlier: findings/03 §5.8].
4. **One loop.** bCourses exam dates make the Sunday review concrete ("midterm in 10 days, coverage 4/6") and give W4 a learning-based reward.

---

## 10. Open decisions for Samuel

| # | Decision | Recommendation |
|---|---|---|
| D1 | Study as a top-level item (W1's map, contract default) or a tab in Track? | **Keep top-level**, plus a "Start review" button in Track. W1 owns the map. |
| D2 | AI drafting: questions only, full drafts, or off? | **Questions only**, after 4 weeks of manual use [earlier: scores/03]. |
| D3 | Confidence chips: every card, 1 in 5, or off? | **1 in 5.** |
| D4 | Pre-exam bump on by default? | **On, bounded**, extra load shown on the exam card. |
| D5 | After a final: propose suspend? | **Yes**, keeping keep-for-later topics. |
| D6 | Interleaving on? | **On**, alternating weekly in month one so K8 can tell. |
| D7 | Run the self-experiment this spring? | **Yes, on one course's low-stakes quizzes only** [earlier: findings/03 §6.4]. |

Settled: `quick` sessions count as active days (`01-contracts.md` §9 item 16).

---

## 11. Sources

**Repo (read only):** files cited inline as [repo: path].

**Earlier research:** [earlier: findings/03 §2.3, 2.4, 2.10, 3, 5.2-5.8, 6]; [earlier: scores/03]; [earlier: findings/04-gamification.md].

**Plans:** [plan: local-ai-cli-plan.md §2.1, §5, §6, §7.2, §7.4]; [plan: connections-plan.md §4.3, §6, §8]. **Contracts:** `system/01-contracts.md`.

**Web (opened 2026-12-18):** https://pypi.org/project/fsrs (version, licence, Scheduler, `review_card`, `get_card_retrievability`, optimizer).

**[inferred]:** caps, 12 s / 45 s defaults, 1,000-review threshold, K3, K7 and K9 targets, S30 threshold, 21-day matching window, new-card freeze, touchpoint timings.

**Could not verify:** whether `get_card_retrievability` accepts a future date (else code computes exam-day R from stability); the optimizer's minimum review count; Qwen3 8B quality and speed on his Mac (S4, S7 measure it); the size of the self-made-card effect [earlier: scores/03].
