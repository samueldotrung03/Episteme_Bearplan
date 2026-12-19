# Update check: branch `review/dec18-atelier-rewards` against the system design (2026-12-19)

Checked read-only with `git show`, `git diff` and `git log` in `(repo root)/`. Base `main` = `7298f8e`; branch tip `48867902`; 8 commits (Dec 15-18), 113 files, +6,798 / -756 lines (`git diff --stat main...origin/review/dec18-atelier-rewards`). No tests were run here; all test numbers below are what the branch's own docs claim.

## Summary

1. The update builds a first slice of **Study (W3-M1, partly)**: manual cards, a due queue and local FSRS review, in migration **0028** with its own table names (`study_cards`, `study_operations`, `study_reviews`), not the design's `cards`, `card_fsrs`, `review_log` (`backend/storage/migrations/0028_study_cards.sql`, commit `65171f77`).
2. It adds a **read-only CLI** (`bearplans_cli.py`: `tools`, `status`, `tasks`), much smaller than Phase 1 and with different exit codes, no registry and no `bearplans` entry point (commit `8732b70c`).
3. It adds a **Hide rewards** switch and relabels the streak card as "days focused in the last 7 days". That is part of W4-M2, but the switch lives in browser storage, and the new "focus activity" is a third definition of an active day. The 60-minute streak and coins are unchanged (commit `bf1efa1f`).
4. Nothing writes from the model, nothing adds a todo feature, and nothing new sends data off the laptop. Study and Assistant chat no longer wake Google sync (`backend/app.py`, commit `48867902`).
5. Gates: the six trial/alpha gates were **deferred, not passed**, so the counted total in `docs/GATES.md` is now **0** (limit 3). G-20 (Study) is also deferred, and G-19 (rewards) sits under "can wait". The branch is **not merged** into `main`, and no doc claims a full green `tools/check.py`.

## What the update adds

| Change | Files | Maps to milestone | Status |
|---|---|---|---|
| Manual cards, due queue, answer reveal, 4-button rating, archive/restore, retry receipts | `backend/domain/study.py`, `backend/routes/study.py`, `frontend/src/Study.tsx`, `study.css`, migration `0028_study_cards.sql` (`65171f77`) | W3-M1 | **Partly.** Missing: topics/course link, `kind` (qa/cloze), status `draft/active/suspended/retired`, flag, CSV import, next-interval shown on the buttons, sampled chips, registry rows, 40+ tests with S33 200-review parity (`tests/test_study.py` has 11 test functions; its FSRS check is one review per rating), and the `record_review` actor refusal |
| py-fsrs pinned | `pyproject.toml` `fsrs==6.3.4`, `requirements*.lock` | W3-M0 (pin), W3 §3.4 | **Covered.** `Scheduler(enable_fuzzing=False)` uses the library default retention, 0.9, which is implicit, not stored |
| Study sessions, recall check, `get_study_stats` | none | W3-M2 | **Not started.** Reviews have no `timer_session_id` or session row |
| Read-only CLI: `tools`, `--port N status`, `--port N tasks --limit` | `bearplans_cli.py`, `tests/test_local_cli.py`, `tests/test_cli_readiness.py` (`8732b70c`) | Phase 1.4 (and part of 1.1's tests) | **Partly, different from design** (see Conflicts) |
| Synthetic bCourses "source proof" validator (not wired into the app) | `backend/domain/source_proof.py`, `tests/test_source_proof.py`, `tools/ai_eval/fixtures/source_proof_cases.json` | W6-M2 / C.1 groundwork; W3 §3.6 quote guard | **Partly.** Fixtures only. No C.0 access spike (W6-M1) was run (`docs/reviews/2026-12-18-phase-c-fixture-readiness.md`) |
| Hide rewards switch (Settings → Appearance) | `frontend/src/rewardVisibility.ts`, `Settings.tsx`, `Statistics.tsx`, `DailyStreak.tsx`, `tests/test_rewards_visibility_browser.py` (`bf1efa1f`) | W4-M2 (`set_rewards_visibility`) | **Partly, different from design.** Browser `localStorage` only; no coin cap, check-in or week facts (`docs/reviews/2026-12-18-rewards-display.md`, "Not part of this pass") |
| "N days focused, last 7 days" card | `frontend/src/DailyStreak.tsx` | W4-M1 chain | **Different from design.** Display only; backend still uses the 60-minute rule (`backend/domain/streaks.py` `THRESHOLD_MICROSECONDS = 3_600_000_000`) |
| Assistant specialists' read scope enforced in code; lookup hints limited to allowed tools | `backend/domain/assistant.py`, `tests/test_assistant_specialist_scope.py` (`fb56537c`) | Phase 1.1 safety; G-06 prep | **Covered** for what it claims |
| Ollama incomplete-answer detection (`done`, `done_reason == "length"`) | `backend/platform/ollama.py`, `backend/domain/job_draft.py` | W2 fallbacks (not W2-M1 baseline) | **Partly**; W2-M1 measurements not done; busy flag and lane unchanged |
| Chat no longer wakes Google sync; Study requests never do | `backend/app.py` middleware, `tests/test_assistant_sync_boundary.py` (`48867902`) | 01-contracts §1 (only ui/cli writes have side effects) | **Covered** |
| G-06 regression journey (duplicate title, Apply, retry, Undo) | `tests/test_assistant_g06_journey.py` | Phase 0.1 (G-06 retry prep) | **Partly**; the owner retry is still needed |
| Electron launcher hardening | `desktop/main.cjs`, `desktop/main.test.cjs` | Not in design | Outside the design |
| Design rules, dark mode, accessibility, Week reorder fix | many `frontend/src/*.css`, `DESIGN_RULES.md` (`445f0ded`, `c966eb6c`, `81de72e4`) | G-12 (UI) | Outside the design's workstreams |
| Read-only Projects → Map design (not built) | `docs/reviews/2026-12-18-mind-map-design.md` | Not in design | Plan only |

New routes (all under `/api/study`): `GET /cards`, `POST /cards`, `PATCH /cards/{id}`, `GET /queue`, `GET /cards/{id}/answer`, `POST /cards/{id}/reviews` (`backend/routes/study.py`). No new Assistant tools: the Assistant still has six read tools, and Study is not among them (`docs/reviews/2026-12-18-assistant-sync-boundary.md`).

## Conflicts with the design

| Item | Code says | Design says | Suggested fix (doc) |
|---|---|---|---|
| Migration numbers | `0028_study_cards.sql` is taken | Connections plan assumed `0028_source_items.sql` (`plans/connections-plan.md` C.1); W3/W4/W1 say "next free number" | Next free is **0029**. Update connections-plan C.1 and add a migration ledger to 01-contracts §3 |
| Study table names | `study_cards`, `study_operations`, `study_reviews` | `cards`, `card_fsrs`, `review_log` (01-contracts §3; W3 §3.2) | Adopt the code's names in 01-contracts §3 and W3 §3.2 (renaming shipped tables costs a migration). Record `study_cards` = cards, `study_reviews` = review_log |
| FSRS state storage | JSON column `study_cards.fsrs_state_json` plus `due_at` | Separate `card_fsrs` table (state, stability, difficulty, reps, lapses) | Accept the JSON column. W3-M6's fitting job and K1/K2 metrics read it from JSON; note this in W3 §3.2 and §5 |
| Card status | `archived` 0/1 | `status` draft/active/suspended/retired; drafts are `cards` rows | A later migration adds `status` (and `kind`, `topic_id`, `origin`); map archived → retired. W3-M1 checklist |
| Review log columns | rating text `again/hard/good/easy`; `predicted_recall`; `review_log_json`; `scheduler_version`; no actor, session, `was_due`, `confidence_pct`, `response_ms`, `stability_before` | rating 1-4 plus those fields (W3 §3.2) | Add `review_session_id`, `was_due`, `actor` in W3-M2's migration. K1 "true retention" needs `was_due`. W3 §3.2, §5 |
| Receipts and Undo | Per-feature `study_operations` (idempotent replay, no Undo) | `create_card`, `update_card`, `set_card_status` are kind P with W1 receipts and Undo (01-contracts §2) | Accept as interim. W1-M3 later replaces it, as O1 did for proposals. Add an "O9: study_operations" row in 02-integration §6.2 |
| Reviews only on due cards | `_check_due` refuses a review before `due_at` | W3 modes `quick`, `exam_drill`, `practice_exam` | W3-M2/M4 must add a non-scheduling practice path. Note in W3 §3.5 |
| `record_review` actor refusal | No actor concept; REST route only, same-origin guard | Refused for `local_model`, `agent`, `job` (W3-M1 done-when) | Keep as a registry test when Phase 1 lands (O8). W3-M1 done-when |
| CLI shape | Module `python3 -m bearplans_cli`; commands `tools`, `status`, `tasks`; explicit `--port` required; JSON only; exits 0/2/3 unavailable/4 bad response; calls `/api/health`, `/api/tasks` directly | `bearplans` entry point; discovery from `instance.json` → `BEARPLANS_PORT` → 8765; `status`, `today`, `week`, `tasks list/search/show`, `focus`, `streak`, `forest`, `coins`, `stats`, `tools list/call`; exits 3 = conflict, 4 = ambiguous, 5 = not running; goes through `/api/tools` and `registry_version` (local-ai-cli-plan Phase 1.3-1.4) | Decide once: keep the code's codes and renumber the plan, or change the code. Phase 1.4 then wraps this module. Names: `status` → `get_service_health`, `tools` → `list_tools`, `tasks` → `list_tasks` (01-contracts §2) |
| CLI token | None (loopback only; review says loopback is not identity) | Phase 2.5 token; G9 agent tokens | No conflict yet (read-only). Keep the rule: no write or agent use before tokens. 02-integration G9 |
| Hide rewards storage | `localStorage` key `bearplans.hideRewards`; visit-only if storage blocked | `set_rewards_visibility` (U, ui), a W1 setting; week facts say rewards `not_available` in hidden weeks; ABAB experiment needs `experiment_periods` (W4-M2, decision 7) | Move to `app_settings` (W1-M8a) with dated on/off rows, or the ABAB test can't be measured. W4 §M2, 01-contracts §3 |
| Which screens hide | Plan, Track, Stats (Forest tab hidden in Stats) | Today, Track, Stats, Forest (W4-M2 done-when) | Align names (Plan = Today?) in W4-M2 done-when |
| Active-day rule | "Focus activity": any saved focus > 0 counts; rolling 7 days; can show "0 days focused"; study reviews don't count. Full card still shows the 60-minute streak and "Below goal" | Chain: 25 min **or** one finished review session (decision 16), 2 passes, "active days this term", no zero shown, banned-words check (W4 §M1) | W4-M1 should replace both labels with the chain. W4 §M1: state that "focus activity" is interim; add "0 days" to the copy check |
| Build order | W3-M1 slice shipped before W4-M1, W1-M8a and the Phase 1 registry | Stage 1: W1-M8a → W4-M1 → W3-M1 (02-integration §5) | Accept and record it as done out of order; I5-2 no longer blocks. 02-integration §5 |
| Proof extractor | Rules-only regex for 3 line forms; quote must match a whole visible line; `provider: bcourses` | W6 `extract_items` (8B) plus W3 quote guard (fuzzy ≥ 0.9) | Use `source_proof` as the code check after the model in W6-M3. W6 §M2-M3 |

**Checked and found clean:** no model writes (the Assistant scope is narrower, `backend/domain/assistant.py`); no todo feature (Study is cards; the CLI only reads existing tasks); no new outbound network (CLI loopback only, proof offline, Study and chat sync nudges removed, `backend/app.py`); FSRS is code-owned, pinned at 6.3.4, with retention 0.9 by default (`backend/domain/study.py`). No ownership clash: all new tables are W3's.

## Still missing for the core path (Stages 0-3), most important first

1. **Phase 0.2 clean start:** the branch isn't merged and has no full green check. The last full `tools/check.py` failed at browser availability, with 2 Chrome-channel failures and 107 skips (`docs/reviews/2026-12-18-assistant-sync-boundary.md`). `docs/reviews/2026-12-18-integrated-build-checkpoint.md` says "in progress; no new slice has passed".
2. **W5-M0 Sunday script** for the **Dec 27** first review: nothing on the branch.
3. **W4-M0 baseline** and **W4-M1 chain**: no `streak_marks`, no chain engine; the 60-minute rule stays in `backend/domain/streaks.py`.
4. **W1-M8a** (`app_settings`, `tasks.standing`) plus G3 `link_course_project` and G4 term dates: none exist (`git grep app_settings` finds nothing). These are needed for the hide switch, the "Review: <course>" target and W3-M2.
5. **W3-M1 remainder** (topics, kinds, status, CSV, intervals, S33) and **W4-M3** sheet slot, then **W3-M2** sessions, recall check and `get_study_stats`.
6. **Phase 0.3 / W2-M1** model baselines (8B/4B runs, memory, cancel test): none.
7. **Phase 0.4** answers to the 10 open decisions in 02-integration §7: not recorded in `docs/PROGRESS.md`.
8. **Phase 1** registry (`tool_registry.py`, `/api/tools`), full read CLI, eval harness v2: absent.
9. **W5-M1** week facts and **W4-M2** coin cap and check-in: absent.
10. **Stage 3** (Phase 2 proposals, `tool_events`, CLI token, W1-M1/M2/M3/M6/M7a, W6-M0 copy list, W5-M2/M3): absent. G5 backup exists in part already (`backend/backup.py`, `tests/test_backups.py`), but the Study review needs a verified pre-upgrade backup before 0028 runs on real data (`docs/reviews/2026-12-18-study-s1-replay.md`).

## Gates and merge state

- **Counted open user gates: 0** (limit 3). In `docs/GATES.md` on the branch, the "block the trial" and "block the alpha" tables are empty. G-14, G-16, G-18, G-04, G-05 and G-06 moved to "December 18 build-only deferral": deferred and unverified, due at the integrated owner evaluation. The doc quotes his Dec 18 words. On `main` there were 6.
- New rows: **G-20** Study acceptance (deferred, unverified) and **G-19** Hide rewards (under "can wait"). One G-12 sub-check was added: Atelier accessibility.
- **Unverified owner checks overall: 9** (6 deferred, G-20, G-19, G-12). The integrated evaluation will be large.
- Two earlier one-build overrides are recorded in `docs/PROGRESS.md` ("Override for rewards/streak only"; "Override for manual study cards and spaced review only"). This satisfies Phase 0.1's done-when by deferral, not by passing.
- Branch docs disagree with each other. `docs/reviews/2026-12-18-overnight-handoff.md` and `2026-12-18-cli-readiness.md` still say six or five open gates and "no gate deferred". These are older snapshots.
- **Merge:** `origin/review/dec18-atelier-rewards` is not an ancestor of `main` (`git merge-base --is-ancestor` fails). Its only branch is the remote review branch.
- **Test claims (scoped, not full):** Study 56 backend/browser passed, frontend 452 passed / 1 skip (`docs/COMPLETED.md`); CLI 38, plus 195 combined (`2026-12-18-local-cli-slice.md`); CLI readiness 45, plus 157 combined; sync boundary 280 combined, backend 1,299 passed / 2 failed / 107 skipped; the overnight run's frontend had 2 timeouts, "not claimed green". No doc claims a passing full `tools/check.py`, a native Mac build or a live-model run.

## Design changes recommended

1. **01-contracts §3 (W3 row):** replace `cards`, `card_fsrs`, `review_log` with `study_cards` (FSRS in `fsrs_state_json`), `study_reviews` and `study_operations`. Add a "Migration ledger" line: 0028 = study cards; next free 0029.
2. **01-contracts §2 (W3 table):** note the interim REST routes and how they map (`list_due_cards`/`get_study_queue` = `GET /api/study/queue`; `record_review` = `POST .../reviews`; `set_card_status` = archive flag). Also record that `create_card` has no W1 Undo until W1-M3.
3. **W3 §3.2 and §6, W3-M1 checklist:** mark the manual-card slice done. Add the follow-up migration (`topic_id`, `kind`, `status`, `origin`; review `actor`, `review_session_id`, `was_due`) and a practice path for non-due cards. Keep S33 (200 reviews) and the 40+ test bar as open items.
4. **W3 §3.4:** state that retention 0.9 is the library default today and should be set explicitly in code with a test, with fuzzing off.
5. **W4 §M1:** say that "focus activity" (any focus > 0, 7 days) is interim and the chain replaces it. Add review sessions to the active-day rule and a "no zero" copy check.
6. **W4 §M2 and 01-contracts §2 (`set_rewards_visibility`):** move the switch from `localStorage` to a W1 setting with dated history, so hidden weeks and the ABAB test can be measured. Mark the hide switch "partly done".
7. **local-ai-cli-plan Phase 1.4, §2.7, and 01-contracts §7:** take `bearplans_cli.py` as the base. Settle the exit codes (code: 3 unavailable, 4 bad response; plan: 3 conflict, 4 ambiguous, 5 not running), port discovery and the entry point, and map command names to registry names.
8. **connections-plan C.1 and W6 §M2:** change `0028_source_items.sql` to "next free (0029+)". Name `source_proof.py` as the code validator that `extract_items` output must pass.
9. **02-integration §5 and §6:** record that W3-M1 (part) shipped before W4-M1 and W1-M8a, and that I5-2 no longer blocks. Add overlap "study_operations vs W1 receipts" (W1-M3 absorbs it). Update G1: counted gates are 0 by deferral, 9 owner checks still unverified.
10. **02-integration §7, decision 2:** reword it from "clear the gate limit" to "plan the integrated owner evaluation (about 2-3 hours across 9 checks) before the alpha".
11. **W2 §M1:** note that the Ollama incomplete-answer check landed, so W2-M1's cancel and memory measurements are still the open work.
