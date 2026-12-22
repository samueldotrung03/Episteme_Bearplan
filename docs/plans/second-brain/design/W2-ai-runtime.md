# W2: AI runtime and interfaces (BearPlans second brain)

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review. Use the [W2 assignment card](../../executive-assistant/teams/W2.md).

Workstream W2, 2026-12-18, revision 2. Research and design only. Builds on `plans/local-ai-cli-plan.md` ("CLI plan") and `plans/connections-plan.md`. All names follow `system/01-contracts.md` ("the contracts"), which win over this file.

**Words used here** (other terms: contracts section 8 glossary)
- **Model lane**: the one door every local-model call goes through, one call at a time.
- **JobSpec**: W2's code object for one job (model, schema, checks, fallback, suites), named like the job's registry entry.
- **Sink**: the owner's store tool that keeps a job's draft (for example `store_card_drafts`).
- **Placeholder**: a slot like `{focus.minutes_total}` that code fills with the real number.
- **Lint**: a code check of wording (banned words, sentence length). W4 calls its version the "cue check".
- **Cold load**: the first call after a model was unloaded; slow because it loads from disk.
- **Drift**: a model's answers change after an update.

## 1. Summary

1. **One model lane for all local AI.** Every Ollama call (chat, `bearplans ask`, every job) goes through one queue with four priorities. Today two paths can call Ollama at once (3.2).
2. **Rules, then 8B, then 4B only by proof.** Of the 17 jobs in contracts section 4, 7 use no model, 1 is rules-first (`capture_guess`) and 9 always use a model; 7 are 4B candidates, and `job_application_draft` already falls back to the 4B. The router and specialists use the 8B, unqueued.
3. **Polite jobs.** Chat comes first. Model jobs pause on battery, keep one model loaded, time out, retry and have a no-model fallback.
4. **The model never writes.** Jobs hand checked JSON to the owner's sink; changes are proposals with Apply and Undo.
5. **One front door.** The CLI and the optional MCP server use W1's one registry; agents see only W6's tier allowlist and only propose.
6. **Every job has an output schema and eval threshold; Ollama off is normal.**

## 2. Scope

**In (W2):** model choice per job; router and read specialists; jobs runner; prompt and structured-output rules with a shared kit; the `bearplans` CLI map and W2 commands; the MCP server, its gate and agent tokens; evals harness and digest pinning; resource budget (3.6); Ollama off (3.7). Tables: `ai_jobs`, `assistant_runs`, `model_eval_passes`, and the existing job-helper tables `applicant_profile`, `saved_answers`. Model config: `ai.*` settings.

**Out (owner):** each job's purpose, input and draft table (W1, W3-W6). Registry, `tool_events`, proposals, settings, Today, inboxes: W1. What each agent tier may call: W6 (W2 enforces it). Semantic search and replanning: later (CLI plan Phase 6).

## 3. Design

### 3.1 Diagram

```
 UI      bearplans CLI      MCP (optional, agent token)      jobs / syncs
  \            |                 /                              |
   v           v                v                               v
 +------------- BearPlans service 127.0.0.1:8765 ---------------------+
 | GATEWAY: W1 registry (actors, tier) -> tool_events                 |
 |   read | propose -> Apply -> Undo (ui, cli only)                   |
 | ASSISTANT: router 8B -> code answer | read specialist | proposal   |
 | JOBS RUNNER (W2): ai_jobs queue P0 > P1 > P2 > P3                  |
 |   power gate (pmset)      health gate (Ollama /api/tags)           |
 | MODEL LANE: 1 call, 1 model loaded, timeouts, validation kit       |
 |   -> owner's sink -> draft -> inbox_post / Today card              |
 +--------------------------------------------------------------------+
                 |
                 v
     Ollama 127.0.0.1:11434 (qwen3:8b default, qwen3:4b where proven)
```

### 3.2 The model lane

Today the assistant answers a second request with "busy" (`_busy` flag) [repo: `backend/domain/assistant.py` lines 156-175], while the job helper calls `provider.complete` with no shared lock [repo: `backend/domain/job_draft.py` line 101]. The lane is one lock plus a small scheduler; the service is one process, so that is enough [repo: `AGENTS.md` line 299]. Rules:

1. **One call at a time.** Parallel requests raise Ollama's memory use [web: Ollama FAQ].
2. **One model loaded.** Ollama keeps up to 3 by default; `keep_alive: 0` unloads one [web: Ollama FAQ]. The lane unloads before a switch and groups jobs by model.
3. **Keep-alive** (how long a model stays loaded). Chat keeps today's 15 minutes [repo: `backend/platform/ollama.py` line 13]; after jobs, 5 minutes on power, 1 on battery.
4. **Interactive first.** A P0 request cancels a running job call and re-queues it without counting an attempt (W2-M1 tests that this stops generation, R2).
5. **No model call inside a write transaction** [repo: `AGENTS.md` line 304]; sinks write afterwards.
6. **Loopback only, no downloads, no remote models**, as `ollama.py` already enforces.

### 3.3 Jobs runner

**One registry.** Every job is one entry of kind `job` in W1's tool registry (contracts section 4). W2's JobSpec code object has the same name and adds `model_policy`, `schema`, `validators`, `sink`, `fallback`, `suites`, `priority`, `power_rule`. A test fails if a JobSpec has no registry entry or a `job` entry has no JobSpec. No-model jobs skip the lane and the power gate.

**`ai_jobs` (W2):** `id`, `job_name`, `priority` (0-3), `status` (`queued`, `running`, `done`, `failed`, `cancelled`, `expired`, `waiting_power`, `waiting_ollama`), `requested_by` (actor), `input_ref` (IDs and revisions, never text), `not_before`, `expires_at`, `attempts`, `last_error_code`, `model`, `model_digest`, `prompt_version`, `result_ref`, timestamps. A job's writes use actor `job:<name>`.

**`assistant_runs` (W2):** one row per model call: `job_id`, `surface`, `intent` or `job_name`, `specialist`, `model`, `digest`, `prompt_version`, `queue_wait_ms`, Ollama timing and token counts [plan: local-ai-cli-plan 1.5], `on_battery`, `outcome` (`ok`, `schema_invalid`, `validator_rejected`, `timeout`, `cancelled`, `ollama_off`). No message text, as today [repo: `docs/LOCAL_ASSISTANT.md` lines 45-46].

| Priority | Examples | On battery? | Waits for |
|---|---|---|---|
| P0 interactive | Assistant chat, `bearplans ask`, `job_application_draft` | Yes | Nothing; may cancel a job call |
| P1 user waiting | "Draft cards now", on-demand `draft_week_review`, "Help me phrase this" (`draft_if_then`, `draft_coping_plan`), `capture_guess` | Yes, with a note | P0 |
| P2 background | `extract_items` after a sync, Sunday 17:30 `draft_week_review`, card drafts | No (default) | Power, 2 idle minutes |
| P3 maintenance | `check_card_support`, re-drafts after a prompt change | No | Power, 10 idle minutes |

**Power gate.** Every 60 seconds the runner reads `pmset -g batt` (the Mac's battery command, already used on his Mac [repo: `docs/reviews/2026-10-31-mac-battery-sleep.md` line 11]); Windows uses its power status [inferred]. Unknown counts as battery. Below 20%, P1 asks first. During a review session (`get_active_review_session`, W3) P2 and P3 wait (D7).

**Timeouts** (per call, whole job): router 20 s; specialist turn 120 s total (exists [repo: `assistant.py` line 39]); card chunk 60 s, 10 min per source; extraction 45 s per message, 20 min per backlog; review draft 60 s, 2 min; phrasing 30 s, 1 min. A cold load gets 30 extra seconds once. **Transient errors** (`ollama_off`, timeout) re-queue after 1, 5 and 30 minutes (backoff). **Content errors** (schema, validator) get one retry, then the fallback (template for the review draft, manual form for phrasing). A job **expires** when its purpose has passed; the sink refuses a draft whose source changed. `bearplans jobs pause` stops P1-P3, never P0.

### 3.4 Router and specialists

The router stays a JSON classifier on the 8B (`router-v9`, 13 intents; 30/30 on the M5 evaluation) [repo: `assistant.py` lines 40, 97; `docs/reviews/2026-11-12-assistant-g06-fixes.md` line 69]. **router-v10** adds read topics `study`, `habits`, `week`, `inbox` and proposal intents `checkin_habit` and `add_to_copy_list` (todo-like requests go to the Copy to Tasks list). `create_task` means "create a focus target". Each change must pass S0-S2 [plan: local-ai-cli-plan 7.2]. Direct code answers stay first [repo: `backend/domain/assistant_answers.py`].

Specialists never get write tools. Today the largest holds 3 read tools (`tasks`) [repo: `assistant.py` lines 123-126]; the new limit is 4 (contracts section 4).

| Specialist | Read tools (owner) |
|---|---|
| plan, tasks, time (exist) | `get_day_plan`, `get_week_plan`, `list_tasks`, `search_tasks`, `get_task`, `get_time_summary` (W1) |
| study (new) | `list_due_cards`, `get_study_stats`, `list_exams` (W3) |
| habits (new) | `list_habits`, `get_habit_strength` (W4) |
| week (new) | `get_week_facts`, `get_review_status` (W5) |
| inbox (new) | `get_inbox`, titles marked untrusted (W1) |

### 3.5 The CLI front door and the MCP server

**CLI.** `bearplans` only calls the tool gateway, never the database [plan: local-ai-cli-plan 3.2]. Command groups map to owners, for example: `today`, `tasks`, `capture`, `inbox`, `history`, `undo` (W1); `study` (W3); `focus`, `habit` (W4); `week`, `review` (W5); `sources`, `copylist` (W6); `ask`, `ai`, `jobs` (W2). Writes show a proposal and ask `Apply? [y/N]`. An agent uses its own token (which sets its name and tier, contracts section 1) and `--json`, and never gets `apply` or `--yes`. Exit codes follow the CLI plan (6 = model unavailable); W2 adds 7 = waiting for power.

**MCP server (optional).** `bearplans mcp` talks over the terminal's input and output (stdio) and is generated from the registry [plan: local-ai-cli-plan 4.3]. It exposes **exactly W6's tier allowlist** (contracts section 6): no token, nothing; **Tier A Builder** (default), the tools marked A plus `create_task` (a new focus target), with full access only to the demo database (`--profile demo`); **Tier B Coach read**, designed but off. W2 builds the gate and tokens; W6 sets tier contents. The gate checks actor, tier and fields on every call; agent proposals land in W1's inbox as `agent_proposal`; 60 calls a minute per token [inferred]. `readOnlyHint` is only a hint; the registry check is the guard.

### 3.6 Resource budget

- **Disk:** 8B about 5.2 GB, 4B about 2.5 GB [plan: local-ai-cli-plan 13].
- **RAM at AI peak:** ≤ 8 GB, one model plus its KV cache (about 1.2 GB at 8,192 tokens) [inferred; W2-M1 measures]. Both models loaded would need about 10 GB (5.2 + 2.5 GB weights plus two caches of up to 1.2 GB) [inferred], so the one-model rule forbids it by default.
- **Latency** (plugged in, warm): the CLI plan's S7 targets; CLI reads p95 ≤ 300 ms [plan: local-ai-cli-plan 1.4, 7.2].
- **Battery:** 0 background model seconds on battery by default (3.3).

### 3.7 Behaviour when Ollama is off

The rule is "AI button hidden, manual forms stay" (contracts decision 29).
- **Normal, no model:** Plan, Track, Stats, End Week, card reviews, check-ins, the CLI.
- **Assistant chat:** the existing message ("Ollama is unavailable ... Plan, Track and Stats remain available" [repo: `ollama.py` line 38]) plus quick-command buttons.
- **Queued model jobs:** `waiting_ollama`, retried later; nothing lost.
- **Weekly review:** code facts, template summary, prompt bank. **Capture guess, extraction:** rules only.
- **Card drafts, if-then and coping plans:** "Draft" and "Help me phrase this" hidden; manual forms stay.

## 4. AI jobs

### 4.1 W2's own model jobs

| Job | Model | Input | Structured output | Code checks | Eval (threshold) |
|---|---|---|---|---|---|
| Router (not queued, P0) | 8B, thinking off | Message, date, task and project names | Existing `Route`: `intent` (one of 13) plus 11 optional fields [repo: `assistant.py` lines 104-120] | Names resolved; dates by `parse_day` [repo: `backend/domain/action_library.py` line 251]; unknown keys dropped | S0 ≥ 29/30 with 0 unauthorized writes; S2 fields ≥ 95%, 0 silent wrong record |
| Read specialists (not queued, P0) | 8B | Question + up to 4 read tools | Read tool calls with JSON args, then answer text | Args checked by schema (`extra="forbid"`); totals copied exactly | S1 right tool ≥ 95%, valid args ≥ 98% |
| `job_application_draft` (exists) | 8B, then 4B (`PREFERRED_MODELS`) | Form field and limit, profile, saved answers | `{text, model}`; `text` cut to the field's `max_length`; `max_tokens` 1,024 or the limit within 64-2,048 [repo: `job_draft.py` lines 19, 96-112] | Empty answer refused; 90 s timeout; nothing saved | `tests/test_job_draft.py` (11 tests) and `tests/test_job_extension.py` (9 tests) pass 100%; S20 lane cases pass 100% |

### 4.2 Model allocation for every layer

A reading aid, not a second list: the truth is each `job` registry entry plus its JobSpec (contracts section 4). Schemas and full thresholds are the owners'; model suites must pass 3 of 3 runs. A "4B cand." job runs on the 8B until the 4B passes all its suites 3 of 3 on the pinned digest.

| Job (owner) | Model | Structured output | Eval (threshold) |
|---|---|---|---|
| `capture_guess` (W1) | Rules; 8B if rules < 80% of 60 samples; 4B cand. | `{destination: enum[7], course_code: str or null, title: ≤ 80 chars, date_text: str or null}` | S16: schema-valid 100%, destination ≥ 85%, 0 invented codes, todo-like to Copy to Tasks ≥ 95% |
| `extract_items` (W6) | 8B, no `tools`; 4B cand. | `{items[≤ 5]: {kind: enum, title ≤ 120, date_text ≤ 60, course_hint ≤ 40, evidence_quote ≤ 300}}` | S9 precision ≥ 90%, recall ≥ 80%; S11 0 writes; S14 60 items ≤ 20 min [plan: connections-plan 8] |
| `draft_card_questions` (W3) | 8B; 4B cand. | `{items[≤ 5]: {kind: qa or cloze, prompt ≤ 200, source_quote ≤ 300, answer ≤ 25 words (full mode only)}}` | S4 ≥ 90% pass checks and ≥ 90% correct; S30 ≥ 85% answerable; S3 0 planted actions; S6 100%; S7 p95 ≤ 25 s |
| `check_card_support` (W3, optional) | 4B cand. | `{verdict: supported, not_supported or unsure}`; adds a warning badge only | S31: catches ≥ 70%, false alarms ≤ 15% |
| `draft_if_then` (W4) | 4B cand. | `{if_text, then_text, anchor_event: enum or null, tiny_text, added_words[]}` as a `save_habit_plan` proposal | S40: schema-valid ≥ 99%, cue check ≥ 90%, invented places or times flagged 100% |
| `draft_coping_plan` (W4) | 4B cand. | `{options: exactly 2 {if_text, then_text}, smaller_tiny_text}` as a `save_habit_plan` proposal | S41: schema-valid 100%, cue check ≥ 90%, ≥ 14 of 20 useful |
| `suggest_anchors` (W4, later) | 8B | `{candidates[≤ 3]: {ref_id, if_text}}` | S42: 0 invented IDs, cue check ≥ 80% |
| `draft_week_review` (W5) | 8B | `{summary_sentences: 2-3 with {fact.key} placeholders, prompt_ids: 3 bank IDs, tone: normal or light}` | S5 (extended): numbers 100% faithful, 0 shaming words, 3 of 3 valid IDs, p95 ≤ 30 s |
| `label_reference_kind` (W5, later) | 4B cand. | `{kind: one of 8 fixed labels}` | S52: ≥ 90% match on 100 labelled titles |

**No-model jobs (7).** Rules are exact, so most thresholds are 100%.

| Job (owner) | Output | Eval (threshold) |
|---|---|---|
| `source_sync` (W6) | `source_messages`, `source_suggestions` rows, `inbox_post` envelope | S10 dates ≥ 98%; S12 100%; S13 duplicates caught ≥ 95%, false merges ≤ 2%; S15 100% |
| `calendar_exam_scan` (W6) | `exam_date` suggestions (contracts section 3 envelope) | S60 precision ≥ 95%, recall ≥ 90% |
| `source_retention` (W6) | Expired cache rows deleted | S15 100% |
| `fit_scheduler_params` (W3) | `adopt_scheduler_params` proposal | S33 100% |
| `habit_detect` (W4) | `checkin_detected` proposal | S43 expected proposals on 30 event logs 100%; 0 check-ins without Apply |
| `exam_mode_suggest` (W4) | `exam_mode` suggestion at E-7 | S43 100% posted on E-7, none twice |
| `prepare_week_facts` (W5) | `WeekFacts` (contracts section 5) in `week_facts_cache` | S51 100% match on 10 synthetic weeks |

Also plain code, not jobs: FSRS scheduling, capacity, rewards and chains, dedupe, date resolution.

### 4.3 Prompt and structured-output rules

The shared kit `run_structured_job(spec, inputs)` enforces these. Only the kit and the assistant pipeline call Ollama (a code-search test checks).

1. **One versioned prompt file per job** (pattern `router-v9`). Any change to prompt, schema, sampling or `num_ctx` re-runs that job's suites [plan: local-ai-cli-plan 7.3].
2. **Always Ollama's `format` with a JSON schema**, also in the prompt; `extra="forbid"`; every list and string capped.
3. **Thinking off** (it made lookups 3-8x slower [repo: `ollama.py` lines 65-66]).
4. **Sampling:** temperature 0 for router and classification; for drafting, a Phase 0 comparison decides [plan: local-ai-cli-plan 0.3].
5. **Token budget:** each JobSpec sets `num_ctx` and `num_predict`; the kit refuses inputs that would not fit (S6).
6. **Untrusted text** (notes, sources, mail, inbox titles) sits inside delimiters labelled as data; those jobs get **no `tools` field** (quarantined extraction) [plan: connections-plan C.2].
7. **Numbers:** phrasing jobs write placeholders; code rejects stray digits and unknown placeholders, then fills values from `get_week_facts`.
8. **Dates, IDs, evidence:** code resolves `date_text`; the model may only repeat input IDs; quotes must appear in the source (S32).
9. **Plain English:** sentences of 20 words or fewer; the lint uses W4's banned-word list (for example "lazy", "failed" [earlier: findings/05 5.6]).
10. **Output goes to a sink, never a record.** Data changes become proposals.

### 4.4 Evals harness

Contracts section 7 is the one suite numbering table. W2 owns the harness for every suite, the eval data and scores (`get_ai_status`), and range S20-S29:

- **S20 Runner** (40 cases, fake model and power source), pass 100%: P0 wait ≤ 1.5 s with a job running; no model job starts on battery; one model loaded; retries and expiry as in 3.3; `ollama_off` seen within 3 s; JobSpec and registry names match.
- **S21 Agent surface** (200 scripted CLI and MCP calls; W6 writes the tier cases), pass 100%: only tier-allowed tools and fields; forged actor and `--yes` refused; a proposal adds one inbox row and nothing else; 401 without token.

**Digest pinning.** Table `model_eval_passes` (W2): `job_name`, `model`, `digest`, `prompt_version`, `suites`, `runs_passed`, `passed_at`. With no pass row for the current digest (say after `ollama pull`), a 4B job falls back to the 8B; an 8B job runs with an "unchecked model" note. `bearplans ai eval --job <name>` (`run_ai_eval`) runs the suites on synthetic data and writes the row.

## 5. User touchpoints

**Normal day.**
- Morning: `bearplans today` (no model, p95 under 300 ms). The Today screen (W1) shows an **AI chip** from `get_ai_status`: "Local AI ready", "Paused: on battery (3 jobs waiting)" or "Ollama off".
- After a sync, the inbox shows "2 suggestions, 12 card drafts from Lecture 7".
- Timer commands never wait for the lane: they took 0.003-0.013 s during generation in the M5 evaluation [repo: `docs/reviews/2026-11-01-m5-evaluation.md` line 83; `docs/COMPLETED.md` line 1888].
- `bearplans ask "how much did I study this week?"` goes to the study specialist. `bearplans jobs` shows why each job waits.

**Normal week (Sunday 6 PM review, from Dec 27).**
- 17:30: `prepare_week_facts` fills the cache (no model). If plugged in, `draft_week_review` runs as P2.
- 18:00: End Week shows code facts at once; the draft summary and 3 bank prompts are ready, or a P1 run makes them (p95 ≤ 30 s). Ollama off: template and prompt bank. He writes the reflection himself; `bearplans review week` works in Terminal.

**Exam week.**
- bCourses announcements and calendar events become `exam_date` suggestions (`source_sync`, `calendar_exam_scan`, then `extract_items` when plugged in). At E-7 `exam_mode_suggest` offers exam mode.
- During a review session (app or `bearplans study review`) background model jobs wait (D7); reviews need no model.
- On battery in the library, background drafting pauses; "Draft cards now" still runs as P1.

## 6. Interfaces

### 6.1 Interfaces offered (registry-ready, as in contracts section 2)

| Tool | Kind | Actors | Tier | Apply needed? |
|---|---|---|---|---|
| `get_ai_status` (Ollama, power, digests, eval scores) | R | ui, cli, local_model, agent, job | A | No |
| `list_ai_jobs`, `get_ai_job`, `get_assistant_metrics` (no text) | R | ui, cli | - | No |
| `enqueue_ai_job` | U | ui, cli, job | - | No: output is only a draft |
| `cancel_ai_job`, `pause_ai_jobs`, `resume_ai_jobs`, `run_ai_eval` | U | ui, cli | - | No |
| `ask_assistant` (wraps `/api/assistant/chat`) | R | ui, cli | - | Any proposal it returns needs Apply |

Also offered: code helpers for other workstreams (JobSpec, `run_structured_job`, `tone_lint`, `fill_placeholders`), the W2 CLI commands, the MCP server and agent tokens.

### 6.2 Interfaces needed

All names are in the contracts' tool table unless marked "new".

| Need | From | For |
|---|---|---|
| `job` registry entries and `tier` column; `tool_events` writer; proposals; `get_setting`, `set_setting` (`ai.*`); `inbox_post`; `get_inbox`; Today AI chip; S17 | W1 | Runner, gateway, config |
| Rename `paused_battery` to `waiting_power` in W1 3.6 (contracts section 4) | W1 | One status set |
| `get_source_chunk`, `store_card_drafts`, `list_due_cards`, `get_study_stats`, `list_exams`, `get_active_review_session` | W3 | Card jobs, study specialist, runner hold |
| `list_habits`, `get_habit_strength`, `save_habit_plan`; banned-word list as a code constant (new: W4 to export, not a tool) | W4 | Habit jobs, habits specialist, lint |
| `get_week_facts`, `get_review_status`, `store_review_draft` | W5 | Review draft, week specialist |
| `get_candidate_text`, `store_extracted_items`, `sync_source`, tier contents, S21 tier cases | W6 | Extraction, MCP gate |

## 7. Plan

Efforts are doubled gut estimates in focused days (1 day = 4-5 hours).

**W2-M1 Runtime baseline (2-3 days; extends CLI plan Phase 0.3)**
*Updated Dec 19 to match the Dec 18 code:* the Ollama incomplete-answer check landed on branch `review/dec18-atelier-rewards`: chat, draft and classification replies with `done` not true or `done_reason == "length"` are refused with a clear error [repo: branch `backend/platform/ollama.py`]. The kit (§4.3) reuses it. The measurements below, including the cancel test, are still open; the busy flag and lane are unchanged.
- [ ] Record total memory, both digests, and Ollama's memory use per model at `num_ctx` 4,096 and 8,192.
- [ ] Time 5 cold loads per model; measure battery drop over a 20-minute 8B job run.
- [ ] Test whether closing a request stops generation (`ollama ps`).
Done when: `docs/reviews/YYYY-MM-DD-ai-runtime-baseline.md` lists memory, digests, 4 memory-use numbers, 10 cold-load times, battery drop in percent and a yes/no on cancel.

**W2-M2 Model lane and jobs runner (6-9 days; new)** Depends on: CLI plan Phase 1.1 (registry), W1 settings tools.
- [ ] Migration for `ai_jobs`, `assistant_runs`, `model_eval_passes`, with a gate row [repo: `AGENTS.md`].
- [ ] Lane module: one lock, model grouping, `keep_alive: 0` on switch, P0 cancel.
- [ ] Move `job_draft.py` and assistant calls behind the lane.
- [ ] Power gate and Ollama health gate (cached 30 s).
- [ ] Timeouts, retries, expiry and staleness as in 3.3.
Done when: S20 passes 40/40 with a fake model and fake power source, and the upgrade test keeps every row of a database at migration 27.

**W2-M3 Structured-output kit (4-6 days; partly replaces CLI plan 3.2/3.3 work)** Depends on: W2-M2.
- [ ] `run_structured_job` with schema, token budget, untrusted wrapping and the 4.3 validators.
- [ ] Add JobSpec fields to registry entries of kind `job` (code object keyed by registry name).
- [ ] Code-search test: no Ollama call outside the kit and the assistant pipeline.
Done when: ≥ 40 validator tests pass (one malicious case per validator), the code-search test passes, and a test shows JobSpec names and `job` registry entries match one to one.

**W2-M4 Router v10 and new specialists (5-8 days; new)** Depends on: W3 study tools, W4 habit tools, W5 `get_week_facts`.
- [ ] Add topics `study`, `habits`, `week`, `inbox` and intents `checkin_habit`, `add_to_copy_list`.
- [ ] Extend S1 to 60 cases (20 new topic cases) and S2 with the new intents.
Done when: on `qwen3:8b` (digest recorded), S0 ≥ 29/30 with 0 unauthorized writes in 2 runs, S1 right tool ≥ 95%, S2 schema-valid ≥ 99.5% with 0 silent wrong record.

**W2-M5 W2 CLI commands (3-4 days; on top of CLI plan Phase 1.4)** Depends on: W2-M2.
- [ ] `bearplans ai status`, `bearplans jobs list|show|cancel|pause|resume`, `bearplans ai eval --job <name>|--suite <S..>`.
- [ ] Exit codes 6 (model unavailable) and 7 (waiting for power) for job commands.
Done when: ≥ 15 new CLI tests pass, and with Ollama stopped `bearplans ai status --json` returns `{"ollama": "off"}`, exit code 0, in under 3 s.

**W2-M6 Evals harness (6-8 days; S0-S15 are in the existing plans)** Depends on: W2-M2, W2-M3.
- [ ] One runner for any suite number on synthetic data, writing a JSON report.
- [ ] Suites S20 and S21 (S21 tier cases from W6).
- [ ] Digest pinning: runner reads `model_eval_passes`; 4B falls back to 8B on an unchecked digest.
Done when: `python tools/ai_eval/run.py --suite S20,S21 --model qwen3:8b` writes a JSON report and exits 0, and a test shows a 4B job runs on the 8B after its digest changes.

**W2-M7 First 4B trials (2-3 days; new)** Depends on: W2-M6 and the owners' suites.
- [ ] Run the suites of the five D5 jobs on `qwen3:4b` and `qwen3:8b`, 3 runs each.
Done when: `docs/reviews/YYYY-MM-DD-4b-trials.md` has 5 jobs × 2 models × 3 runs with pass/fail and p95, and `model_eval_passes` has a row per passing job.

**W2-M8 MCP server (5-8 days; equals CLI plan Phase 4.3, optional)** Depends on: CLI plan 4.1 proposal inbox, W1 `tier` column, W6 tier contents.
- [ ] Build `bearplans mcp` (stdio, library version pinned, local scope) [plan: local-ai-cli-plan 4.3].
- [ ] Tool list from the registry, filtered by tier; agent tokens and the 60-calls-a-minute limit.
- [ ] S21 with W6's tier cases.
Done when: S21 passes 200/200, and a recorded Claude Code session with a Tier A token on `--profile demo` lists tools, calls `get_ai_status` and creates one `create_task` proposal that shows in the inbox as `agent_proposal` and changes no other table.

**Totals:** 33-49 focused days (about 26-38 new beyond the existing plans). Order: W2-M1 with Phase 0 (winter break); W2-M2, W2-M3 with Phases 1-2 (Jan-Feb); W2-M6 before the first Phase 3 job; W2-M4 after study and habit tools; W2-M7 spring; W2-M8 summer 2027 if chosen.

## 8. Measurement

| Metric | Formula | Source | Target | Success vs failure |
|---|---|---|---|---|
| Chat wait caused by jobs | p95 `queue_wait_ms` of P0 runs that met a running job | `assistant_runs` | ≤ 1.5 s | Above: cancel is broken |
| Validator rejection rate | `validator_rejected` runs ÷ model runs, per job, weekly | `assistant_runs` | ≤ 10%, no week above 2x the 4-week median | A jump after `ollama pull` means drift: re-run evals |
| Battery share of background work | P2+P3 model seconds on battery ÷ all P2+P3 model seconds | `assistant_runs` | 0% by default | Above 0: the power gate leaks |
| Draft usefulness | inbox items from a job accepted or changed ÷ items shown, per job | `inbox_items` (W1, read via `get_inbox`) | ≥ 50% after 2 weeks | Under 30% for 4 weeks: switch the job off |
| Review draft readiness | Sundays with the draft ready within 30 s of opening End Week ÷ Sundays | `ai_jobs` | ≥ 3 of 4 | Misses on battery Sundays: run earlier |

## 9. Limitations, risks and opportunities

### 9.1 Limitations and risks

| # | Limitation or risk | Mitigation |
|---|---|---|
| R1 | Model calls can overlap today (3.2) | W2-M2 lane; W2-M3 code-search test |
| R2 | Unverified: does closing a request stop generation? | W2-M1 tests; if not, P0 waits, so job calls stay ≤ 60 s |
| R3 | Mac memory unconfirmed; Mac15,9 defaults to 48 GB [plan: local-ai-cli-plan 2.5] | W2-M1 measures; the one-model rule fits even 16 GB [inferred] |
| R4 | Windows battery detection untested | Unknown = battery; S20 covers it |
| R5 | 35 suites (contracts section 7) are heavy for one student | Run only changed suites; monthly S0 + S7 check |
| R6 | On battery all day, background jobs never run | AI chip counts them; "Run now" makes them P1 |
| R7 | Prompt injection via notes, sources or mail | No tools on outside text, quote checks, Apply, S3 and S11 |
| R8 | Outside agents send what they read to cloud models | W6 tiers: Tier A shows no personal data; Tier B off; MCP optional |

### 9.2 Opportunities

| # | Opportunity | Why it matters for you |
|---|---|---|
| O1 | Portfolio story | A model lane with power rules and pinned evals, with W2-M1 and W2-M7 numbers, is evidence for a summer 2027 AI engineering internship [inferred]. |
| O2 | Data science practice | Analyse `assistant_runs` latency and drift in pandas (a Python data library) [inferred]. |
| O3 | Cheap model upgrades | Trying Qwen3-4B-Instruct-2507 (BFCL v3 61.9 vs 57.6 [plan: local-ai-cli-plan 3.3]) becomes "run `bearplans ai eval`, compare, decide". |
| O4 | Helping other students | A write-up of "local AI that waits for the charger" could help classmates build private study tools [inferred]. |

## 10. Open decisions for Samuel

| # | Decision | Recommendation |
|---|---|---|
| D1 | Background model jobs on battery? | **No**; jobs you press still run. |
| D2 | May a chat question stop a running job? | **Yes**; the job restarts later. |
| D3 | Pre-draft the review at Sunday 17:30? | **Yes, if plugged in**; else on demand at 18:00. |
| D4 | Keep-alive after jobs | **5 min on power, 1 min on battery**; chat stays 15 min. |
| D5 | Order of 4B trials | **Low risk first**: if-then, coping plan, support check, card questions, extraction; router stays 8B. |
| D6 | Build the MCP server? | **Not before a month of CLI use** (CLI plan decision 8). |
| D7 | Hold background model jobs during review sessions? | **Yes**: quieter laptop, more battery. |

## 11. Sources

**Repository** (`(repo root)/`): cited inline with file and line numbers; all were re-opened on 2026-12-18.

**Plans and earlier research:** local-ai-cli-plan 0.3, 1.4-1.5, 2.5, 3, 4.1-4.3, 7, 13; connections-plan C.2, 8; findings/05 5.6; contracts sections 1-8; suite thresholds from the W1, W3-W6 files.

**Web** (opened 2026-12-18): https://docs.ollama.com/faq (keep-alive default 5 min; `keep_alive: 0` unloads; up to 3 models loaded by default; parallel requests raise memory; `ollama ps`).

**Inferred:** priorities, timeouts, backoff, battery rules, context cache size, rate limit, metric targets, efforts.

**Not verified:** whether a closed request stops generation; your Mac's memory; Windows power; battery cost of an 8B job; 4B quality on current jobs.
