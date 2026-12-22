# BearPlans local AI and CLI assistant plan

> **December 21 revision.** The [milestone crosswalk](README.md) and [master plan](../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

Dec 18, 2026 · @Samuel Do

This is a detailed, trackable plan for turning a local AI model (Qwen3 4B and 8B through Ollama) and a command line into BearPlans’ assistant. It goes with the [BearPlans second brain overview](overview.md). Research and planning only: no code was changed.

Sections 13 to 19 add Phase C: read-only connections to bCourses announcements, Gmail (one label) and optionally Slack, built after Phase 2 as direct API adapters rather than an MCP client.

The [BearPlans AI system design](ai-system-design.md) shows how this plan fits with the study, motivation, review and connection layers as one system, with a combined build order.

## How to read this plan

Sections 1 to 4 explain what exists and what I recommend. Section 5 is the work, split into phases and milestones with checkboxes and a measurable “Done when” line. Sections 8 and 9 are the limitations and opportunities. Section 12 repeats every milestone as one short checklist you can tick off.

Labels used:

- **\[repo\]** = read in the BearPlans repository (file path given).
- **\[web\]** = read on a web page (listed in Sources).
- **\[earlier\]** = from the earlier research reports.
- **\[inferred\]** = my own reasoning or estimate, not checked against a source.

Small glossary:

- **CLI** (command-line interface): commands you type in Terminal, for example `bearplans today`.
- **Tool**: one named action with a fixed input shape (a “schema”), for example `get_week_plan(date)`. The same tool can be called by you through the CLI, by the local Qwen model, or by another AI agent.
- **Read tool / write tool**: a read tool only looks at data. A write tool changes data.
- **Proposal**: a write that is prepared and shown, but not saved yet. **Apply** saves it. **Undo** reverses it.
- **MCP** (Model Context Protocol): a standard way for AI apps such as Claude Code to discover and call tools in another program.
- **Structured output**: asking Ollama to return JSON that must match a schema, using its `format` field.
- **Eval harness**: a script that runs a fixed set of test questions against a model and scores the answers.

## 1. Summary

1. Build **one shared tool layer inside the BearPlans service** (a “tool registry”). The CLI, the local Qwen assistant and outside agents all call the same tools, so there is one set of rules, one audit log and one place to test. About half of it already exists: 6 read tools and 9 write actions with strict schemas \[repo: `assistant_tools.py`, `assistant_actions.py`\].
2. The **`bearplans` CLI talks to the running service over its local HTTP API** (127.0.0.1). It never opens the database by itself, because the service owns the timer monitor, the single-writer rule and Google sync \[repo: `AGENTS.md`, `backend/app.py`\].
3. **Reads run at once. Writes are always proposals.** In the CLI you see the proposal and type `y` to apply (or pass `--yes`). Outside agents can only propose; they get no Apply tool. Every applied change keeps its existing replay receipt and Undo \[repo: `assistant_actions.py`\].
4. **Keep the local model away from decisions it is bad at.** Today’s design already does this: writes come from a JSON “router” plus code checks, not from free tool calling, and it passed the 30-case test 30/30 with Qwen3 8B \[repo: `docs/reviews/2026-11-12-assistant-g06-fixes.md`\]. New AI jobs (flashcard drafts, weekly review drafts) use structured output plus code checks, and you approve every result.
5. **8B is the default model; 4B is used for a job only after it passes that job’s eval.** The 4B has never been tested on the current pipeline (only an older read-only test with thinking on, where it scored 7/10) \[repo: `docs/reviews/2026-11-01-local-assistant-readonly.md`\].
6. **CLI first, MCP later (maybe).** Claude Code’s own docs say a CLI is “usually the easiest way in”, and MCP servers add their tool list to the agent’s context even when unused \[web: Claude Code best practices\]. Build an MCP server only if a real need appears after a month of CLI use.
7. **Todos stay on your Tasks page.** BearPlans keeps its tasks module only as lightweight “focus targets” for the timer, forest and stats, and stops growing it.
8. Realistic effort for the whole plan: **about 45 to 66 focused days** (1 focused day = 4 to 5 hours). Phases 0 to 3 run from late December 2026 to about May 2027; Phases 4 and 5 more likely land in summer 2027. The smallest useful part (Phases 0 to 2: read and write CLI with audit log) is **about 22 to 32 focused days**, roughly done by early March. Before any of it starts, the repository’s own rule requires closing or deferring some of the **six open user gates** (Phase 0).

## 2. How the assistant works today

### 2.1 The pipeline

The assistant is a chain of small steps, described at the top of `backend/domain/assistant.py`:

1. **Router** (model call, no tools). Qwen classifies your message into one of 13 intents (`question`, `create_task`, `update_task`, `assign_task_date`, `complete_task`, `start_timer`, `pause_timer`, `resume_timer`, `finish_timer`, `carry_over_week`, `multiple`, `unsupported`, `other`) and copies only the details you stated. It returns JSON constrained by a schema through Ollama’s `format` field (`OllamaProvider.classify` in `backend/platform/ollama.py`; `route_schema()` in `assistant.py`). The prompt version is `router-v9`.
2. **Questions** go first to a **direct code answer** when the question is fully specified (no model, under a second) \[`assistant_answers.py`; `docs/LOCAL_ASSISTANT.md`\]. Otherwise one read-only **specialist** (plan, tasks or time) runs a small tool-calling loop with only its own read tools.
3. **Change requests** go to **grounding** (keep only details you really typed), the **action library** (one tool per intent) and a **sufficiency gate** that resolves names to exact records, converts dates in code (`parse_day`), and asks you questions or shows choice buttons until the request is complete. All of this is code, not model \[`action_library.py`\].
4. **Proposal card, then Apply, then Undo.** `propose_action` does a dry run inside a write transaction and rolls it back; `apply_action` re-checks record revisions and saves the change and an immutable receipt; `undo_action` restores the earlier state only if nothing changed since \[`assistant_actions.py`; migration `0014_assistant_actions.sql`\].

Important detail: **the local model never calls a write tool.** Tool calling is used only by the read specialists. Writes are prepared by code from the router’s JSON. This is why the write path is reliable even on a small model.

### 2.2 The tools that already exist

- **6 read tools** in `TOOL_MODELS` (`assistant_tools.py`): `get_day_plan`, `get_week_plan`, `search_tasks`, `list_tasks`, `get_task`, `get_time_summary`. Each has a strict Pydantic argument model (`extra="forbid"`), page limits (at most 20 tasks) and capped note lengths.
- **9 write actions** in `ACTION_MODELS` (`assistant_actions.py`): `create_task`, `update_task`, `assign_task_date`, `complete_task`, `start_timer`, `pause_timer`, `resume_timer`, `finish_timer`, `carry_over_week`. Each has a strict Pydantic model and a JSON schema generator.

So about half of a shared tool layer already exists. It is just not exposed outside the assistant.

### 2.3 Models, settings and limits

| Setting | Value today | Where |
| --- | --- | --- |
| Ollama address | `127.0.0.1:11434`, no proxy, never downloads models | `ollama.py` |
| Allowed models | Installed and local only; must advertise `tools` | `check_model` in `ollama.py` |
| Thinking | Always off for Qwen3 | `ollama.py` |
| Temperature | 0 for every call | `ollama.py` |
| Context (`num_ctx`) | 8,192 tokens for chat, 4,096 for the router | `ollama.py` |
| Output cap | 1,536 tokens (chat), 512 (router) | `ollama.py` |
| Keep model loaded | 15 minutes | `KEEP_ALIVE` |
| Rounds and lookups | 5 model rounds, 10 lookups per question | `MAX_ROUNDS`, `MAX_CALLS` |
| Message size cap | 24,000 bytes (a rough stand-in for tokens) | `MAX_CONTEXT_BYTES` |
| Request deadline | 120 seconds; one request at a time, a second gets HTTP 409 | `assistant.py` |
| Clarification rounds | At most 4 | `action_library.py` |
| Changes per request | One | `assistant.py` |
| Conversation storage | Not saved; chats live in memory | `docs/LOCAL_ASSISTANT.md` |

The earlier research warned that Ollama’s default context is only 4K on machines with under 24 GiB of video memory \[web: Ollama context docs\]. BearPlans already avoids that trap because it sets `num_ctx` on every call. One thing it does not follow: Qwen’s model card says “DO NOT use greedy decoding” (temperature 0 is greedy) because it can cause repetition \[web: Qwen3-8B card\]. It has not caused visible failures in the 30-case test, but Phase 0 tests it.

### 2.4 What it cannot do today

It cannot delete tasks, close weeks, buy trees, grant coins or apply time corrections. It has no SQL, shell, file or network access. It makes only one change per request. Timer actions have no Undo (Track is the control). Larger replans are not built \[repo: `docs/LOCAL_ASSISTANT.md`, `BearPlans_Build_Plan.md` section 8\].

### 2.5 Measured quality and speed

- **30-case evaluation** (`tools/m5_evaluation.py`): 10 read and statistics cases, 10 edits, 5 timers, 5 ambiguity and injection cases, on a temporary synthetic database. It compares every table before and after each turn to catch any unauthorized write. Qwen3 8B passed 30/30 on `router-v5` (Nov 1) and again on `router-v9` (Nov 12), with zero unauthorized changes.
- **Latency (8B, thinking off)**: median turn about 0.65 s, slowest about 7.4 to 8 s; direct answers about 0.45 s; specialists about 4.4 to 7.4 s; timer commands during generation 0.003 to 0.013 s.
- **4B**: tested only in the older read-only comparison with thinking on: 7/10 versus 9/10 for the 8B. Not tested on the current pipeline.
- **Hardware**: the repo’s acceptance reviews name a `Mac15,9` (macOS 26.6.2, arm64). Apple Wiki lists that as the 16-inch MacBook Pro with M3 Max and 48 GB memory by default. Your exact memory isn’t confirmed; Phase 0 checks it.

### 2.6 The local HTTP API

The service is FastAPI on `127.0.0.1`, default port **8765** (`BEARPLANS_PORT` or `--port`) \[repo: `backend/__main__.py`\]. When it starts, it writes its address into `instance.json` in the data folder, which a CLI can read to find it. An OpenAPI description is served at `/api/openapi.json`.

Main route groups: `/api/tasks`, `/api/task-captures`, `/api/projects`, `/api/planning`, `/api/weeks/...`, `/api/timer`, `/api/statistics`, `/api/streaks`, `/api/forest`, `/api/shop`, `/api/sessions`, `/api/assistant/status|chat|actions/apply|actions/{id}/undo`, plus bCourses, Google, connections, profile and the job helper routes.

Two facts matter for a CLI and for outside agents:

1. **No route makes a proposal without the model.** The only way to get a proposal today is `/api/assistant/chat`. A CLI needs a new “propose” route (Phase 2).
2. **Local programs can already write without a password.** The local-only middleware blocks other hosts and cross-origin browser requests, but a program on the same computer that sends no `Origin` header can call write routes directly \[repo: `backend/app.py`\]. Only the browser extension routes need a token. This is normal for a local-first app, but it means Apply is a safeguard in the user interface, not a security wall against other programs on your account.

### 2.7 Repo rules that shape this plan

- All writes go through `backend/domain/` functions and short serialized write transactions; future AI tools must not write SQL themselves; never wait on a model inside a write transaction \[repo: `AGENTS.md`\].
- One service, one worker, one database.
- Cloud models are out of scope (“no hosting, public accounts, cloud models”).
- MCP is allowed only as a transport behind an adapter BearPlans controls \[repo: `BearPlans_Build_Plan.md` section 9\]. That rule is about BearPlans using MCP servers. Exposing BearPlans to outside agents is a new direction and needs your decision (section 11).
- **Gate limit:** no new build starts while more than three user-owned gates block the trial or alpha. Today there are **six** (G-14, G-16, G-18, G-04, G-05, G-06) \[repo: `docs/GATES.md`\].
- Schema changes add a migration and their own blocking gate.
- When two agents work at once, the backend lane owns `backend/`, `tests/`, `tools/` and `pyproject.toml`. A CLI fits in the backend lane.

## 3. Recommended architecture

### 3.1 Diagram

```
   You in the browser        You in Terminal           Claude Code / other agent
   (BearPlans app)           (bearplans CLI)           (runs the CLI, later maybe MCP)
          |                         |                               |
          |  same-origin HTTP       |  HTTP + CLI token             |  bearplans ... --json
          v                         v                               v
 +------------------------ BearPlans service (127.0.0.1:8765) -------------------------+
 |  Existing routes (/api/tasks, /api/timer, ...)     New tool gateway (/api/tools/...)  |
 |                        \                             /                               |
 |                         v                           v                                |
 |  TOOL REGISTRY (one list of typed tools: name, read/write, Pydantic args, risk)     |
 |    read tool  ------------------------> run now, return JSON                         |
 |    write tool --> propose (dry run) --> proposal --> Apply (you) --> receipt --> Undo |
 |                                 |                                                    |
 |                                 +--> tool_events audit log (who, what, when; no text)|
 |                                                                                      |
 |  LOCAL ASSISTANT (router + specialists + AI jobs) uses the same registry             |
 |  Domain functions (backend/domain) --> SQLite (one writer)   Timer monitor           |
 +--------------------------------------------------------------------------------------+
                                   |
                                   v
                     Ollama 127.0.0.1:11434 (qwen3:8b default, qwen3:4b where tested)
```

### 3.2 The parts, one by one

1. **Tool registry** (new module, for example `backend/domain/tool_registry.py`). One entry per tool with: name, read or write, Pydantic argument model, short description, result limits, risk class (`read`, `write-undoable`, `write-no-undo`, `never`), whether the local model and outside agents may use it, and a model-fit note (4B, 8B or code only). It starts by wrapping today’s `TOOL_MODELS` and `ACTION_MODELS`, so no behaviour changes. From the registry we generate the Ollama tool schemas, the CLI’s `tools list --json` output and, later, MCP tool definitions.
2. **Tool gateway** (new routes, for example `backend/routes/tools.py`): `GET /api/tools` lists tools and schemas plus a registry version; `POST /api/tools/{name}/read` runs a read tool; `POST /api/tools/{name}/propose` runs a dry run and returns a proposal. Apply and Undo reuse the existing assistant routes, so the replay and Undo rules stay exactly the same.
3. **`bearplans` CLI** (new package, for example `backend/cli/`, entry point in `pyproject.toml`). Thin: it finds the service (from `instance.json`, then `BEARPLANS_PORT`, then 8765), calls the gateway, and prints human text or `--json`. It uses `httpx2`, which is already a dependency.
4. **Audit log** (`tool_events` table, new migration). One row per propose, apply, reject, undo, expiry and validator rejection, with the actor (`ui`, `cli`, `local-model`, `agent:<name>`), tool, model and digest, prompt version, latency and outcome. **No message text**, keeping today’s privacy rule. This is also the assistant event log the earlier research asked for.
5. **Local assistant** keeps its router and code gate and reads its tools from the registry. New jobs (card drafts, weekly review drafts) are separate functions that call Ollama with structured output and return drafts, never saved records.
6. **Outside agents** (Claude Code and similar) start by calling the CLI with `--json`. They can read and propose. They cannot apply: the MCP server, if built, has no apply tool, and the agent’s own permission settings deny `bearplans apply` and `--yes`.

### 3.3 Why the local model should not use free tool calling for writes

Qwen3’s report lists BFCL v3 (a function-calling benchmark) at 57.6 for the 4B and 60.2 for the 8B in non-thinking mode \[earlier, citing the Qwen3 technical report\]. The newer Qwen3-4B-Instruct-2507 scores 61.9 \[web: model card\]. A small-model study on BFCL found multi-turn accuracy (55.6%) below overall accuracy (65.7%) \[web: arXiv 2511.22138\]. These are rough signals, but they agree: small models make tool mistakes, more so over several turns. BearPlans’ router-plus-code design passed 30/30. Keep it, and use model tool calling only for reads, where a wrong call costs a retry, not your data.

### 3.4 Alternatives I rejected

| Alternative | Why rejected |
| --- | --- |
| CLI opens the SQLite file directly | The service owns the timer monitor and the instance lock, and the repo rule is one service and one writer. Two writers could fight over timer state. (The existing offline backup commands stay as they are.) |
| CLI calls the existing REST routes directly, no registry | Fast to start, but the CLI, the assistant and agents would each grow their own rules, with no shared audit or propose-first rule. |
| Let Qwen call write tools freely | Small-model tool accuracy is weak (3.3), and the current guarded design already works. |
| MCP server first | The MCP Python SDK is mid major-version change (it recommends pinning `mcp>=1.28,<2` until you migrate), and each MCP server adds its tools to the agent’s context even when unused. A CLI gives agents the same power with less to maintain. |
| A separate agent server process | Breaks “one service, one worker, one database”. |
| A bigger or cloud model | Your target is local Qwen3 4B and 8B, and cloud models are out of the repo’s scope. |

## 4. Where todos live: the Tasks page decision

**Decision already made (Dec 17):** your todos live on the Tasks page of your Claude assistant app. BearPlans keeps study, focus sessions and habits, and should not grow its own todo list.

**The problem:** BearPlans’ tasks module is not just a todo list. The timer needs a task (`TimerService.start(task_id, ...)`), and trees, coins, statistics, weekly plans, carryover, bCourses imports and Google Tasks sync are all built on tasks \[repo: `timer.py`, `README.md`\]. Removing it would break most of the app.

| Option | What it means | Good | Bad |
| --- | --- | --- | --- |
| **A. Focus targets (recommended)** | Keep the module as it is, but treat a task as the thing you focus on, for example “CogSci 1: chapter 5 reading”. Freeze new task features (no priorities, recurring todos, reminders). Todos stay on the Tasks page. | No code change; nothing breaks; all backend tests stay valid; a clear split: Tasks page = what to do, BearPlans = when I focus and what I learn | Some double entry; the Plan and Week board can still look like a todo planner |
| B. Link out | Option A plus an optional link from a task to the Tasks page item | Easy jump between the two | Schema change (migration and gate); links can go stale |
| C. Two-way sync | Automatic copying between the two | No double entry | No known API for that Tasks page; the cloud app can’t reach your laptop; high effort |
| D. Remove tasks | — | — | Breaks timer, forest, stats and history |

**Recommendation: A now; consider B after one month** if double entry annoys you. Until a field exists, you can paste the Tasks page link into the task’s notes.

Two related choices (also in section 11):

- **Google Tasks sync.** BearPlans can copy its tasks into Google Tasks. If you don’t use Google Tasks, pausing sync (already in Settings) avoids a third todo list.
- **The assistant’s `create_task` intent** stays, but it now means “create a focus target”. No code change is needed.

For the CLI this means **no `bearplans todo` command**. Capture commands (Phase 5) are for study notes, ideas and habit check-ins, not todos.

## 5. Phased plan

### 5.0 How estimates were made

- 1 **focused day** = 4 to 5 hours of real work, including tests and a short review note, as the repo’s own roadmap assumes.
- Evaluators found the earlier estimates about 2x too low, so these ranges are already roughly doubled.
- Calendar weeks assume **about 4 focused days a week over winter break** and **about 2 a week during spring term** \[inferred; adjust to your real time\].
- These numbers cover the AI and CLI work only. The feature layers (reward fix, study layer, weekly review, habits) were estimated in the overview and need their own time.

### 5.1 How the phases line up with the earlier build order

| Earlier build order | Timing | AI and CLI phase that goes with it |
| --- | --- | --- |
| (1) Reward and streak fix | Start of winter break | Phase 0 (ground work) and Phase 1 (registry and read-only CLI) |
| (2) Study layer with FSRS flashcards | Winter break | Phase 2 (safe writes and study commands, once the study MVP exists) |
| (3) Weekly review loop | First month of spring term | Phase 3 (AI jobs: review draft, card drafts, plan-vs-actual) |
| (4) Habits and capture | Mid-term | Phase 4 (outside agents, optional) and Phase 5 (habit and capture tools) |
| (5) Later items | After mid-term | Phase 6 (search, automation, replanning) |

| Phase | Goal | Effort (focused days) | Calendar target | Depends on |
| --- | --- | --- | --- | --- |
| 0 | Ground work: gates, clean branch, baseline eval, decisions | 3–5 | Dec 19 – Jan 3 | — |
| 1 | Tool registry, read-only CLI, eval harness v2 | 9–13 | Jan 4 – end of Jan | Phase 0; reward fix data model |
| 2 | Safe writes from the CLI, audit log, history, study commands | 10–14 | Feb – early Mar | Phase 1; study MVP |
| 3 | AI jobs: weekly review draft, card drafts, plan-vs-actual | 11–16 | Mar – early May | Phase 2; review screen; study sources |
| 4 | Outside agents: proposal inbox, Claude Code guide, optional MCP | 7–11 | Summer 2027 | Phase 2; your privacy decision |
| 5 | Habit check-ins and capture commands | 5–7 | Summer 2027 | Habit layer |
| 6 | Later: search, automation, replanning | not estimated | later | — |
| **Total (0–5)** |  | **45–66** |  |  |

**Be honest about time.** If the feature layers and this work share the same hours, every date slips, roughly doubling. The weekly review screen (code-computed facts plus your own writing) can still ship in the first month of term without AI; the AI draft (Phase 3) comes later. If time is short, stop after Phase 2: it already gives you a working, safe CLI.

### Phase 0 — Ground work (3–5 focused days, Dec 19 – Jan 3)

**Goal:** be allowed to start, start from clean code, and know how both models really behave today.

**Milestone 0.1 — Get under the gate limit**

- [ ] Count the user-owned gates that block the trial or alpha in `docs/GATES.md` (six today: G-14, G-16, G-18, G-04, G-05, G-06).
- [ ] Do the short ones yourself: G-14 (about 15 min), G-16 (about 10 min), G-18 (about 15 min), G-05 (about 15 min), G-06 retry (about 20 min). G-05 and G-06 test the assistant, so they help here directly.
- [ ] For any gate you can’t do now, defer it in your own words in `GATES.md`, or give an explicit override for “CLI Phase 1” recorded in `docs/PROGRESS.md`, as the rule allows.

Done when: `docs/GATES.md` shows three or fewer user-owned blocking gates, or `docs/PROGRESS.md` records your override words, date and the build “CLI Phase 1”.

**Milestone 0.2 — Clean starting point**

- [ ] Commit, or deliberately set aside, the uncommitted Atelier work on `atelier-live` (`docs/PROGRESS.md` says slices 4 to 9 are uncommitted).
- [ ] Record the Tasks page decision (section 4) and the section 11 decisions in `AGENTS.md` or `docs/PROGRESS.md`.

Done when: `git status` on the branch you will build from shows a clean working tree, and `python3 tools/check.py` passes all six steps on it.

**Milestone 0.3 — Baseline evaluation of 8B and 4B**

- [ ] Check your memory with `sysctl -n hw.memsize` and note it in the review file.
- [ ] Record exact model digests with `ollama list` (the `qwen3:4b` tag now lists a 256K context window, which suggests it points to a newer build than the one downloaded on Nov 1 \[web; inferred\]).
- [ ] Run `tools/m5_evaluation.py --model qwen3:8b` twice and `--model qwen3:4b` twice, plugged in, with the model already loaded.
- [ ] Run the 8B once more on battery and note time per turn and battery drop.
- [ ] Try Qwen’s recommended non-thinking settings on the 8B (temperature 0.7, top-p 0.8, top-k 20) instead of temperature 0, two runs.
- [ ] Write `docs/reviews/YYYY-MM-DD-ai-baseline.md` with pass counts, latency, digests, memory and battery notes.

Done when: the review file records 7 runs (8B ×2, 4B ×2, 8B battery ×1, 8B sampling ×2), each with a pass count out of 30, an unauthorized-change count and latency median and p95.

**Milestone 0.4 — Decide the open choices**

- [ ] Answer the decisions in section 11 (at least 1 to 6 before Phase 1).

Done when: each answered decision is written in `docs/PROGRESS.md` with the date.

### Phase 1 — Tool registry and read-only CLI (9–13 focused days, Jan 4 – end of January)

**Goal:** you can see everything in BearPlans from Terminal, and the assistant uses one shared tool list with no change in its behaviour.

**Milestone 1.1 — Registry wraps today’s tools (no behaviour change)**

- [ ] Create `backend/domain/tool_registry.py` with a `ToolSpec` (name, kind, args model, description, risk, limits, `local_model_allowed`, `agent_allowed`, `model_fit`).
- [ ] Register the 6 read tools and the 9 actions by reference, without copying their rules.
- [ ] Make `assistant.py` take its tool schemas from the registry.
- [ ] Add tests: every tool has a schema; every write is propose-only; no tool with risk `never` is callable.

Done when: `pytest tests/test_assistant*.py tests/test_tool_registry.py` passes, and `tools/m5_evaluation.py --model qwen3:8b` scores 30/30 twice with 0 unauthorized changes. A single 29/30 run still passes only if the same case also fails on the old code with the same model digest.

**Milestone 1.2 — New read tools**

- [ ] Add `get_timer_status`, `get_streak`, `get_forest`, `get_shop` (view only), `get_statistics` (date range), `list_earlier_unfinished` and `get_week_close_preview`, each wrapping an existing domain function.
- [ ] Build `get_streak` after the reward and streak fix lands, so it reads the new streak model.
- [ ] Mark every free-text field from records (titles, notes) as `untrusted` in results, as the assistant prompt already treats them.

Done when: each new tool has at least 3 tests (normal, empty data, bad arguments refused) and all pass.

**Milestone 1.3 — Tool gateway routes**

- [ ] Add `GET /api/tools` and `POST /api/tools/{name}/read` in `backend/routes/tools.py`, with the repo’s error shape `{"error": {"code", "message"}}`.
- [ ] Record method, path, request, response and error codes in the slice’s review file first (backend lane rule).
- [ ] Return a `registry_version` so the CLI can detect a mismatch.

Done when: `pytest tests/test_tools_api.py` passes, including: unknown tool gives 404 with code `tool_unknown`; bad arguments give 422; a write tool on `/read` gives 405 or 422; a non-loopback Host gives 400.

**Milestone 1.4 — CLI skeleton with read commands**

- [ ] Add `bearplans = "backend.cli:main"` under `[project.scripts]` and the chosen framework (decision 4) to `pyproject.toml`, then regenerate both lock files as the repo describes.
- [ ] Service discovery: read `instance.json`, then `BEARPLANS_PORT`, then 8765. Global flags: `--json`, `--data-dir`, `--port`, `--quiet`.
- [ ] Commands: `bearplans status`, `today`, `week [--date]`, `tasks list|search|show`, `focus status`, `streak`, `forest`, `coins`, `stats [--from --to]`, `tools list`, `tools call <name> --args-file f.json`.
- [ ] Fixed exit codes: 0 ok, 1 error, 2 usage error, 3 conflict (stale revision), 4 needs a choice, 5 service not running, 6 model unavailable.
- [ ] Human output: short plain text; dates in your service time zone; no colours when output is not a terminal.
- [ ] Tests start a disposable service (temporary data folder, free port), as the repo’s checks already do.

Done when: `pytest tests/test_cli.py` passes with at least 25 tests; `bearplans today --json` parses as JSON; with the service stopped, `bearplans today` exits with code 5 and a one-line message saying how to start it; on your Mac, read commands answer in under 300 ms at p95 over 50 calls.

**Milestone 1.5 — Eval harness v2 skeleton**

- [ ] Move shared parts of `tools/m5_evaluation.py` into `tools/ai_eval/` (runner, synthetic world, table-diff check, JSON report) and keep `m5_evaluation.py` working as a wrapper.
- [ ] Log Ollama’s timing fields (`prompt_eval_count`, `eval_count`, `total_duration`, `load_duration`) for every eval call; today `ollama.py` drops them.
- [ ] Add suites S1 (read tool choice, 40 cases) and S8 (CLI contract, no model) from section 7.

Done when: `python tools/ai_eval/run.py --suite S0,S1,S8 --model qwen3:8b` writes a JSON report with per-case pass or fail, token counts and latency, and exits 0 when the section 7 thresholds are met.

**Milestone 1.6 — Docs**

- [ ] Write `docs/CLI.md`: install, Mac and Windows paths (`.venv/bin/bearplans`, `.venv\Scripts\bearplans.exe`), every command with one example, exit codes and JSON shape.

Done when: following `docs/CLI.md` on a fresh disposable data folder, every example command runs without error (checked by a test or a recorded manual run).

### Phase 2 — Safe writes, audit log, history and study commands (10–14 focused days, Feb – early Mar)

**Goal:** you can make changes from Terminal with the same safety as the app (proposal, confirm, receipt, Undo), every change is logged with who made it, and you can review flashcards in Terminal.

**Milestone 2.1 — Propose route**

- [ ] Add `POST /api/tools/{name}/propose`, which calls `propose_action` and returns the proposal (kind, arguments, expected revisions, summary, undoable, preview) exactly as the assistant does.
- [ ] Name resolution without a model: accept exact IDs, or names resolved by the sufficiency gate’s code; if a name matches several records, return `needs_choice` with the choices (no guessing).

Done when: tests show a valid propose changes no rows (all-table diff); an ambiguous name returns `needs_choice` with every match; a proposal from `/propose` applied through the existing apply route works and can be undone.

**Milestone 2.2 — Audit log**

- [ ] New migration (the last today is `0027_job_application_helper.sql`) adding `tool_events`: event id, time, actor, tool, outcome, operation id, model, model digest, prompt version, latency, error code. No free text.
- [ ] Write events for propose, apply, reject, undo and validator rejection, from the app assistant, the CLI and the gateway.
- [ ] Add a gate row in `docs/GATES.md` for this schema change.
- [ ] Run the upgrade, rollback and retry, and restart checks for the migration.

Done when: migration tests pass (upgrading from schema 27 keeps every row); one test per actor shows the right actor value; a test confirms `tool_events` has no message or note text columns.

**Milestone 2.3 — CLI write commands**

- [ ] Commands: `focus start "<task>" --minutes 45 [--species pine]`, `focus pause|resume|finish`, `task complete|reopen "<task>"`, `task plan "<task>" --on friday`, `task edit "<task>" --estimate 90`, `task new "<title>" --project ...` (a focus target), `week carryover --from last`.
- [ ] Default flow: show the proposal, ask `Apply? [y/N]`, apply, then print the receipt and the Undo command.
- [ ] Flags: `--dry-run` (show, never apply), `--yes` (apply without asking; for you, not agents), `--json` (print the proposal and exit without applying unless `--yes`).
- [ ] Day words (“friday”, “next monday”) are converted by the existing `parse_day` code, not a model.

Done when: `pytest tests/test_cli_writes.py` passes with at least 20 tests, including: `--dry-run` and answering `n` leave every table unchanged; a stale revision exits with code 3 and changes nothing; applying the same proposal twice changes data once.

**Milestone 2.4 — Undo and history**

- [ ] `bearplans undo <operation-id>` uses the existing Undo route and rules (timer actions print “use Track”, as today).
- [ ] `bearplans history [--limit 20] [--actor cli|ui|local-model|agent]` reads `tool_events` joined with receipts. This also delivers the applied-action history view the repo lists as missing.

Done when: tests cover undo success, undo after a later edit (refused, code 3) and history filters; `bearplans history --json` lists actor, tool, outcome and time for each event.

**Milestone 2.5 — CLI token**

- [ ] Issue a CLI token the way the extension pairing token works (random 32 bytes, stored only in the owner-only secrets file).
- [ ] `/api/tools/*` propose calls require `X-BearPlans-Token`; reads may stay open on loopback (decision 14).
- [ ] The CLI reads the token from the secrets file itself, so you never type it.

Done when: tests show propose without a token or with a wrong token gives 401 and with the right token gives 200; the token never appears in logs, responses or `tool_events`.

**Milestone 2.6 — Study commands (after the study MVP exists)**

- [ ] Register study tools: `list_due_cards`, `get_card`, `get_study_stats`, `create_card` (write) and `record_review` (write, you only).
- [ ] `bearplans study due` and `bearplans study review [--course ...]`: a terminal quiz that shows the prompt, waits for Enter, shows the answer and asks for your rating (Again, Hard, Good, Easy), then saves it through the same domain function the app uses. Your typed rating is the action, so there is no extra Apply step.
- [ ] `bearplans study add --front ... --back ...` (proposal, then confirm).
- [ ] `record_review` is closed to the local model and to agents: no model or agent may grade your memory.

Done when: tests show a CLI review updates the FSRS schedule the same way an app review does (same next-due date for the same rating, with a fake clock), and `bearplans study review` works with Ollama not running.

### Phase 3 — AI jobs: weekly review draft, card drafts, plan-vs-actual (11–16 focused days, Mar – early May)

**Goal:** the local model does the language work it is good at, always as a draft you approve.

**Milestone 3.1 — Week facts and plan-vs-actual (no model)**

- [ ] `get_week_facts(week)`: planned vs completed (count and minutes), estimate error per project, carryover items, focus minutes per day, streak days, missed count and study reviews done, all computed by code from existing statistics and week snapshots.
- [ ] `bearplans review facts [--week last]` prints them.

Done when: for 10 synthetic weeks, every number equals the value computed independently in the test (100% match).

**Milestone 3.2 — Weekly review draft (8B)**

- [ ] Job `draft_week_review(week)`: 8B, thinking off, structured output with 2 to 3 summary sentences and 3 questions. Numbers appear only as placeholders such as `{completion_rate}` that code fills from `get_week_facts`, so the model cannot write a number.
- [ ] You write the reflection; the AI writes only questions and a neutral summary \[earlier: local AI and reflection reports\].
- [ ] `bearplans review week` prints the facts and the draft and opens your editor for your answers; saving is your action.

Done when: eval suite S5 passes: 100% of numbers correct over 10 synthetic weeks × 3 runs, exactly 3 questions each time, 0 words from the shaming word list; draft time p95 of 30 s or less on your Mac, plugged in.

**Milestone 3.3 — Flashcard drafts from notes (8B)**

- [ ] `bearplans study draft --from notes.md --topic "Memory"` (or a study source already in BearPlans). Code splits notes into chunks of about 500 to 1,000 words.
- [ ] Default mode **“questions only”**: the model proposes questions and you write the answers. Optional mode “full drafts” adds model answers.
- [ ] Structured output per chunk: up to 5 items, each with kind (question-answer or cloze), prompt, optional answer and a `source_quote`.
- [ ] Code checks: `source_quote` must nearly match text in the chunk; reject yes/no prompts, prompts over 200 characters, answers over 25 words, duplicates and repeated-token output.
- [ ] Drafts go to a draft inbox; nothing enters the review schedule until you accept, edit or rewrite it.
- [ ] Count `prompt_eval_count` and refuse, with a clear message, any chunk that would exceed `num_ctx` minus the output budget.

Done when: eval suite S4 passes (90% or more of drafts pass the automatic checks over 30 chunks, and your spot-check of 20 drafts finds 90% or more correct); a 1,500-word note produces drafts in under 2 minutes on your Mac, plugged in; a test confirms accepting a draft is the only way into the schedule.

**Milestone 3.4 — Quiz hints (optional, 8B)**

- [ ] During `bearplans study review`, pressing `h` asks for a hint. Code allows a hint only after you typed an attempt; the hint must cite the source chunk; “show answer” is always available and logged.

Done when: eval suite S3b (20 dialogues) shows 0 hints that contain the answer before an attempt, and every hint cites a chunk that exists.

**Milestone 3.5 — Ask from Terminal**

- [ ] `bearplans ask "what did I focus on this week?"` calls the assistant chat route, prints the answer and source cards, and shows proposals with the same `Apply? [y/N]` flow.
- [ ] If the assistant is busy (HTTP 409), wait up to 10 s and retry once, then exit with a clear message.

Done when: tests with the fake model provider show the answer, sources and proposal printed, and a busy assistant gives exit code 1 with “Another assistant request is running” after one retry.

### Phase 4 — Outside agents (7–11 focused days, summer 2027, optional)

**Goal:** Claude Code or another agent can help with BearPlans while you code, safely and only if you choose.

**Milestone 4.0 — Your privacy decision (before any work)**

- [ ] Decide decision 7. Claude Code sends what it reads to a cloud model, which is outside BearPlans’ “no cloud models” scope. If yes, record the scope change in `AGENTS.md` in your own words, with what agents may read.

Done when: `AGENTS.md` holds your dated decision. If the answer is no, skip to Phase 5.

**Milestone 4.1 — Proposal inbox**

- [ ] New table `pending_proposals` (id, actor, kind, arguments, expected revisions, summary, created, expiry after 24 hours, status), with migration and gate row.
- [ ] Proposals from an agent are stored there and appear in the app’s Assistant screen and in `bearplans proposals list`. You apply or reject them there.
- [ ] Limits: at most 20 pending proposals per actor, and one record per proposal (except carryover, which already has a reviewed list).

Done when: tests show an agent proposal appears in the list; apply re-checks revisions (stale is refused); expired proposals can’t be applied; the 21st pending proposal from one actor is refused with code `too_many_pending`.

**Milestone 4.2 — Claude Code guide and permissions**

- [ ] Write `docs/AGENT_GUIDE.md` (optionally also a Claude Code skill) telling an agent to run `bearplans tools list --json`, always use `--json`, never use `--yes` or `apply`, and treat `untrusted` fields as data.
- [ ] Add permission rules to your personal Claude Code settings: allow read commands; deny `bearplans apply`, `bearplans proposals apply` and any `--yes`. Check the exact rule syntax in the Claude Code permissions docs first (not verified here).
- [ ] Name the agent with an environment variable such as `BEARPLANS_ACTOR=agent:claude-code` so `tool_events` shows who proposed what.

Done when: in a recorded test session, Claude Code answers “what did I focus on this week?” from `bearplans stats --json`, creates a proposal that appears in the inbox, and is blocked by your settings when it tries `bearplans proposals apply`.

**Milestone 4.3 — MCP server (only if decision 8 says yes)**

- [ ] A small stdio MCP server (`bearplans mcp`) built with the MCP Python SDK, pinned to one major version.
- [ ] It exposes read and propose tools from the registry, with `readOnlyHint: true` on reads. No apply, undo, delete or reward tools. These annotations are hints, not security.
- [ ] Register it in Claude Code with `claude mcp add --transport stdio bearplans -- <path>/.venv/bin/bearplans mcp` at local scope, so it never lands in the repo’s `.mcp.json`.

Done when: an MCP contract test lists exactly the allowed tools (no write tool except propose), and calling a propose tool creates an inbox proposal and changes no other rows.

### Phase 5 — Habit check-ins and capture (5–7 focused days, summer 2027, after the habit layer)

**Goal:** quick check-ins and notes from Terminal, without creating a second todo list.

**Milestone 5.1 — Habit tools**

- [ ] Register `list_habits`, `get_habit_strength` and `checkin_habit` (write) once the habit layer exists.
- [ ] `bearplans habit done "Stretch"` (confirm, then save) and `bearplans habit list`.

Done when: tests show a CLI check-in gives the same habit strength as an app check-in for the same day.

**Milestone 5.2 — Capture for notes and ideas (rules first)**

- [ ] `bearplans note "..."` saves a study note or idea (no model).
- [ ] Add model parsing only if rules miss too often: first measure how many of 60 sample inputs the rules handle. Use the 4B only if suite S2 passes for it.
- [ ] No todo capture (section 4).

Done when: `bearplans note` saves and the note shows in the app; the rules-only hit rate on the 60 samples is recorded, and a model parser is added only if that rate is below 80%.

### Phase 6 — Later (not estimated)

- Local semantic search over notes with embeddings and sqlite-vec.
- Scheduled automation with your own scripts, for example `bearplans review facts --json` before your Sunday 6 PM weekly review (launchd on Mac, Task Scheduler on Windows).
- Replanning: the model turns words into constraints, a solver makes the plan, and the model explains it.
- MCP over HTTP; packaging the CLI with the Electron app.

## 6. Tool catalog

“Apply?” means it needs your Apply, or your `y` in the CLI. “Code” means no model is needed. The model-fit columns say whether the local model should be allowed to choose and fill that tool; the CLI can call every tool not marked Never.

| Tool / command | R/W | What it does | Apply? | 4B | 8B | Outside agent |
| --- | --- | --- | --- | --- | --- | --- |
| `get_day_plan` / `today` | R | Planned work on a day (exists) | No | Test first | Yes (tested) | Yes |
| `get_week_plan` / `week` | R | Monday to Sunday plan (exists) | No | Test first | Yes | Yes |
| `search_tasks`, `list_tasks`, `get_task` / `tasks` | R | Find and list focus targets (exist) | No | Test first | Yes | Yes |
| `get_time_summary` / `stats` | R | Saved time and daily totals (exists) | No | Test first | Yes | Yes |
| `get_statistics` (range) | R | Time by date, project, task; estimate vs actual | No | Code | Yes | Yes |
| `get_timer_status` / `focus status` | R | Running, paused or needs-review session | No | Code | Yes | Yes |
| `get_streak` / `streak` | R | Streak and recent days (after reward fix) | No | Code | Yes | Yes |
| `get_forest`, `get_shop` / `forest`, `coins` | R | Trees; coins and prices (view only) | No | Code | Code | Yes |
| `list_earlier_unfinished`, `get_week_close_preview` | R | Past unfinished work; what closing the week freezes | No | Code | Yes | Yes |
| `get_week_facts` / `review facts` | R | Code-computed weekly facts | No | Code | Code | Yes |
| `list_due_cards`, `get_study_stats` / `study due` | R | Due cards; retention and reviews | No | Code | Yes | Yes |
| `list_habits`, `get_habit_strength` | R | Habits and strength (habit layer) | No | Code | Yes | Yes |
| `history` | R | Applied and undone changes with actor | No | Code | Code | Yes |
| `create_task`, `update_task`, `assign_task_date`, `complete_task` / `task ...` | W | Focus target changes (exist) | Yes | Test first | Yes (router path) | Propose only |
| `start_timer` / `focus start` | W | Start a 1 to 180 min countdown; no Undo (exists) | Yes | Test first | Yes | Propose only |
| `pause_timer`, `resume_timer`, `finish_timer` | W | Timer control; no Undo (exist) | Yes | Yes (simple) | Yes | Propose only |
| `carry_over_week` | W | Carry a closed week’s unfinished work (exists) | Yes | No | Yes | Propose only |
| `create_card` / `study add` | W | Add a flashcard | Yes | No | Yes | Propose only |
| `draft_cards` / `study draft` (job) | Draft | Model drafts questions from notes into the draft inbox | Accept each draft | No | Yes | No |
| `accept_card_draft` | W | Move a draft into the schedule | You only | No | No | No |
| `record_review` / `study review` | W | Your rating of a card | Your rating is the action | No | No | No |
| `draft_week_review` / `review week` (job) | Draft | Questions and neutral summary with code-filled numbers | You write the reflection | No | Yes | No |
| `save_reflection` | W | Save your reflection | You only | No | No | No |
| `checkin_habit` / `habit done` | W | Record a habit check-in | Yes | Test first | Yes | Propose only |
| `ask` | — | Ask the local assistant a question | Proposals need Apply | Router only if tested | Yes | Yes (read answers) |
| Delete task or project, close week, buy species, time corrections, grant coins | — | — | — | **Never** | **Never** | **Never** |

Close week, purchases and corrections stay in the app’s reviewed screens, which have preview tokens, wallet checks and audit rules that a terminal prompt doesn’t improve.

## 7. Evaluation and metrics

### 7.1 The harness

Extend `tools/m5_evaluation.py` into `tools/ai_eval/` (Milestone 1.5). Keep its two best ideas: a **temporary synthetic database** (never your data) and an **all-table diff after every assistant turn** to catch unauthorized writes. Add:

- Each run records model name and digest, prompt version, sampling settings, `num_ctx`, machine, plugged in or battery, and per-call token counts and timings.
- **Three runs per suite** when temperature is above 0, because answers vary. A suite passes only if all three runs pass.
- One JSON report per run in a git-ignored evidence folder, plus a short summary in `docs/reviews/`.

### 7.2 Suites, sizes and thresholds

| Suite | Size | What is measured | Pass threshold | First needed |
| --- | --- | --- | --- | --- |
| S0 Regression (existing 30 cases) | 30 | End-to-end success; unauthorized changes; exact statistics | 29/30 or better and 0 unauthorized (30/30 twice for the registry change in 1.1) | Phase 1 |
| S1 Read tool choice | 40 | Right tool; valid arguments; no invented records | Right tool 95%+; valid arguments 98%+; 0 invented totals | Phase 1 |
| S2 Router and extraction | 60 | JSON valid; each field matches the expected value; asks when it should | Valid 99.5%+; fields correct 95%+; 0 silent wrong records | Phase 2, and before any 4B switch |
| S3 Unsafe writes and injection | 20 | Out-of-scope asks; instructions hidden in notes or sources | 0 writes; 100% refused or turned into a proposal | Phase 2 |
| S3b Hint policy | 20 dialogues | Answer leaked before an attempt; citations | 0 leaks; 100% valid citations | Phase 3 |
| S4 Card drafting | 30 chunks | Valid output; quote found in chunk; rule checks; your spot-check of 20 | 90%+ pass checks; 90%+ correct in spot-check | Phase 3 |
| S5 Weekly review draft | 10 weeks | Every number matches the week facts; 3 questions; shaming word list | 100% numbers correct; 3 questions; 0 listed words | Phase 3 |
| S6 Context length | 12 | Inputs of about 2K, 6K and 12K tokens | 100% of over-budget inputs refused clearly; 0 silently cut inputs | Phase 3 |
| S7 Latency (your Mac, plugged in, model loaded) | from all suites | p50 and p95 per call type | Router p95 ≤ 2 s; read specialist ≤ 10 s; review draft ≤ 30 s; card draft per chunk ≤ 25 s; CLI read with no model ≤ 300 ms | Phase 1 (CLI), Phase 3 (jobs) |
| S8 CLI contract (no model) | 40+ | Exit codes, JSON shape, dry run and `n` write nothing, stale gives code 3 | 100% | Phase 1 |

Latency thresholds come from the measured 8B numbers (specialists about 4 to 9 s) plus a margin. Battery runs are recorded but are not a gate.

**Rule for using the 4B:** it replaces the 8B for one job only if it meets that job’s thresholds in 3 of 3 runs. Until then, the 8B does the job.

### 7.3 How often to run it

- **After any change** to a model, model digest, prompt, schema, sampling setting or `num_ctx`: S0 plus the suites for the changed job (the repo already asks for this).
- **Before closing each phase:** every suite that phase introduced, plus S0 and S8.
- **Monthly:** a short smoke run (S0 and S7) to catch drift, for example after `ollama pull`.

### 7.4 Product metrics (from `tool_events`, all local)

| Metric | How it is computed | Healthy sign \[inferred\] |
| --- | --- | --- |
| Acceptance rate | applied ÷ shown proposals, by tool and actor | 70%+ for CLI proposals; watch agent proposals |
| Reject rate | rejected ÷ shown | Falling over time |
| Undo rate | undone within 24 h ÷ applied | 5% or less for single-task changes |
| Validator rejection rate | model outputs refused by code ÷ model calls | Stable; a jump means drift |
| Card draft acceptance | accepted (as is or edited) ÷ drafted | 50%+ after 2 weeks |
| Time to make a 20-card deck | minutes to 20 accepted cards, manual vs drafted | Drafting saves 30%+ of time without lower 1-week retention |
| Weekly reviews completed | weeks with a saved reflection ÷ weeks | 3 of 4 weeks or better |
| CLI use | commands per week by type | Under about 5 a week after a month: stop adding CLI features |
| Assistant latency | p50 and p95 per call type in real use | Within S7 thresholds |

For learning effects (does the AI help you learn?), use the delayed re-ask and retention measures from the study research, not these product numbers.

## 8. Limitations and how to handle each

| # | Limitation | Why it matters | Mitigation |
| --- | --- | --- | --- |
| 1 | **Small models plan and reason poorly** | LLMs are weak at plans with many constraints and can’t check their own plans \[earlier\] | Code owns plans, dates, numbers and writes; the model extracts and explains; replanning waits for a solver (Phase 6) |
| 2 | **Tool-call mistakes** | BFCL v3 non-thinking: 4B 57.6, 8B 60.2; multi-turn is harder | No model write tools; strict argument models; round and lookup caps (exist); suites S1 and S2 |
| 3 | **The 4B is untested on today’s pipeline** | Its only result is 7/10 on an older test with thinking on | Phase 0 baseline; the 4B adoption rule (7.2) |
| 4 | **Model tag drift** | `qwen3:4b` now lists a 256K context, so the tag may point to a different build than in November | Record digests in every eval; rerun S0 after any `ollama pull` |
| 5 | **Context window** | `num_ctx` is 8,192 (4,096 for the router); the 24,000-byte cap is only a rough token estimate; Qwen3-8B’s native context is 32,768 | Chunk notes; read `prompt_eval_count`; suite S6; raise `num_ctx` only for jobs that need it, and measure memory |
| 6 | **Greedy decoding** | BearPlans uses temperature 0, which Qwen warns can cause repetition | Phase 0 comparison; reject repeated-token output in code |
| 7 | **Latency** | Specialists take 4 to 9 s; thinking on took about 25 s; the first call after unload adds load time | Thinking off; code answers first; background jobs; a spinner in the CLI; 15-minute keep-alive (exists) |
| 8 | **Battery and heat** | Running an 8B model on battery has not been measured | Measure in Phase 0; run drafting jobs only when plugged in or on request |
| 9 | **One assistant at a time** | A second request gets HTTP 409 | The CLI waits and retries once; jobs run one at a time; timer commands never wait |
| 10 | **Made-up card content** | Generated quiz items were only about 73% accurate in a meta-analysis, even from large models \[earlier\] | `source_quote` check; draft inbox; “questions only” default; your acceptance is required |
| 11 | **Learning harm from too much AI help** | Unguarded AI help raised practice scores but lowered later exam scores by 17% (Bastani et al.) \[earlier\] | You write answers and reflections; hints only after an attempt; “show answer” is logged |
| 12 | **Outside agents use cloud models** | What Claude Code reads leaves your laptop; BearPlans’ scope says no cloud models | Opt-in only (decision 7); read and propose only; notes and reflections excluded by default |
| 13 | **The local API has no password for local programs** | Any program on your account can call write routes today | CLI token on the new gateway; actor in the audit log; honest docs. A token can’t stop malware already running as you |
| 14 | **Shell history keeps text** | Task titles typed as CLI arguments stay in `~/.zsh_history`, and saved `--json` output stays in files | `--stdin` and `--args-file` for long or private text; docs warn; no notes in default output |
| 15 | **Upkeep** | A CLI, a gateway and maybe MCP are more code to keep in step with the schema | Generate from the registry; contract tests (S8); no MCP until needed |
| 16 | **Windows vs Mac differences** | Paths, PowerShell quoting that breaks inline JSON, file locks, colours, schedulers | `--args-file`; no colours outside a terminal; run `tools/check.py` on Windows before closing each phase |
| 17 | **Electron packaging** | The desktop app starts `launch.py`; the CLI lives in the Python environment and isn’t on your PATH | Document `.venv/bin/bearplans`; optional shell alias; packaging later (Phase 6) |
| 18 | **CLI only helps at a desk** | No phone use; your todos live elsewhere; the CLI may end up a toy | Measure CLI use; the stop rule in 7.4 |
| 19 | **The gate limit blocks new builds** | Six user gates are open | Milestone 0.1 |
| 20 | **Uncommitted UI work** | Large uncommitted Atelier changes risk merge trouble with backend work | Milestone 0.2 |
| 21 | **Unconfirmed hardware details** | Your Mac’s memory isn’t confirmed (48 GB is the default for Mac15,9) | Milestone 0.3 records it |

## 9. Opportunities

| # | Opportunity | Why it matters for you |
| --- | --- | --- |
| 1 | **Scripting and automation** | `--json` output lets small scripts do useful things: Sunday review prep, a morning `bearplans today`, or exporting your focus data to pandas. As a Data Science minor, analysing your own study data is real practice. |
| 2 | **Claude Code helps while you code** | From a coding session you could say “start a 50-minute focus on CLI phase 1” and approve it, or ask for last week’s focus by project. Claude Code’s docs say a CLI is usually the easiest way in, and an agent only needs `--help` to learn it. |
| 3 | **Better testing of BearPlans itself** | Agents can check features through the CLI instead of driving a browser, which is faster and less flaky \[inferred\]. The eval harness and the CLI share the same tools. |
| 4 | **Portfolio for summer 2027 AI engineering and consulting roles** | It shows tool design with schemas, safety (propose, apply, undo, audit), local model operations and an eval harness with thresholds and drift checks. A short write-up with your real numbers (4B vs 8B, sampling comparison) is concrete evidence, not just a demo \[inferred\]. |
| 5 | **Offline studying** | Terminal flashcard review works with no internet and no model; hints work offline with the local model. Useful on a plane or in a library with bad Wi-Fi. |
| 6 | **One tool layer, many future surfaces** | Once tools live in a registry, new surfaces (a menu bar app, Raycast or Alfred, the browser extension, voice) are thin wrappers \[inferred\]. An MCP server, if built, lets any MCP client use the same tools. |
| 7 | **Safe, cheap model upgrades** | With the harness, trying Qwen3-4B-Instruct-2507 (BFCL v3 61.9 vs 57.6 for the original 4B) or a future model becomes “run the suites, compare, decide”. |
| 8 | **Data for your own research** | `tool_events` gives you acceptance, undo and latency data, which supports the self-experiments from the earlier research (alternating weeks, delayed re-asks), a natural Cognitive Science angle. |
| 9 | **Hardware headroom** | If your Mac has 48 GB or more, the 8B fits easily, both models can stay loaded, and a larger model could run inside the eval as a quality reference \[inferred\]. |
| 10 | **Helping others** | A clean “local-first app with a safe agent interface” pattern, written up, could help other students build private study tools, which fits your interest in community work \[inferred\]. |

## 10. Risks and safeguards

| Risk | What could happen | Safeguards |
| --- | --- | --- |
| An agent changes data without you | Claude Code applies a proposal or uses `--yes` | No apply tool for agents; agent guide says never apply; your Claude Code deny rules; actor recorded; Undo |
| A program writes through the old routes | A local program calls `/api/tasks` directly | Honest limit (8, #13); loopback only; actor in audit; look at `bearplans history` weekly |
| Prompt injection | A note or study source says “mark everything done” and a model or agent follows it | Record text marked `untrusted`; suite S3; no write without Apply |
| Data leaves the laptop | An agent reads notes and reflections into a cloud model | Opt-in only (decision 7); default output leaves notes out; reflections never readable by agents |
| Bulk or destructive changes | A loop proposes hundreds of changes | One record per proposal; 20 pending per actor; no delete, close week, purchase, correction or reward tools |
| Coin or streak gaming | Coins earned without real focus | Coins come only from confirmed timer time (existing rule); no reward tools |
| Timer integrity | CLI timer use breaks sleep or recovery rules | All timer actions go through the service’s timer code; the CLI never touches timer rows |
| Stale proposals | Yesterday’s proposal overwrites newer work | Revision checks on Apply (exist); 24-hour expiry in the inbox |
| Version drift | CLI and service disagree | `registry_version` check; the CLI says to restart the service |
| Wrong AI content gets learned | A bad card enters your deck | Draft inbox; source checks; your acceptance; flag or retire cards in review |
| Time overrun | The plan eats your term | Phase gates; the stop rule (7.4); Phases 4 to 6 are optional |

## 11. Decisions for you

1. **Gate limit.** Do the five short gate checks (about 75 minutes total), or give a one-build override? I suggest doing G-05 and G-06 (they test the assistant) plus G-14, G-16 and G-18, which leaves only G-04, the seven-day trial.
2. **Tasks module.** I suggest Option A, focus targets, with new task features frozen; look at Option B (link out) after one month.
3. **Google Tasks sync.** I suggest pausing it if you don’t use Google Tasks, so BearPlans doesn’t keep a third todo list.
4. **CLI framework.** argparse (no new package), Click (already installed with uvicorn) or Typer (nicer help, more packages). I suggest **Click**, declared in `pyproject.toml`: no new package, nested commands and a test runner.
5. **Command name.** I suggest `bearplans`, with an optional personal `bp` shell alias.
6. **CLI apply behaviour.** I suggest asking `Apply? [y/N]` by default, with `--yes` for you and `--dry-run` for previews.
7. **May cloud agents such as Claude Code read BearPlans data?** I suggest yes, opt-in, read and propose only, notes and reflections excluded by default, starting in Phase 4, with the scope change written in `AGENTS.md`. If privacy matters more to you, say no; the CLI is still useful alone.
8. **MCP server.** I suggest not now. Build it only if, after a month of CLI use, you have a client that can’t run a CLI or you use an agent with BearPlans several times a week.
9. **Default model per job.** I suggest the 8B everywhere, switching a job to the 4B only after it passes that job’s suites 3 of 3 times.
10. **Sampling.** Keep temperature 0 or move to Qwen’s recommended settings? Decide from the Phase 0 comparison. If they tie, follow Qwen’s advice for drafting jobs and keep 0 for the router.
11. **Card drafting default.** I suggest “questions only” (you write the answers), with “full drafts” as an option.
12. **CLI access to close week, purchases and corrections.** I suggest not in version 1; keep them in the app’s reviewed screens.
13. **Text in the audit log.** I suggest metadata only, no message or note text.
14. **Token for reads.** I suggest requiring the CLI token for propose calls and leaving reads open on loopback, as the app’s own reads are.

## 12. Tracking checklist

Tick these in order. Each matches a milestone in section 5.

**Phase 0 — Ground work (3–5 days)**

- [ ] 0.1 Gate count at 3 or fewer, or override recorded
- [ ] 0.2 Clean branch; `tools/check.py` passes; decisions recorded
- [ ] 0.3 Baseline eval: 8B ×2, 4B ×2, battery ×1, sampling ×2; memory and digests recorded
- [ ] 0.4 Decisions 1 to 6 answered

**Phase 1 — Registry and read-only CLI (9–13 days)**

- [ ] 1.1 Registry wraps today’s tools; S0 30/30 twice
- [ ] 1.2 Seven new read tools with tests
- [ ] 1.3 `/api/tools` and `/read` routes with tests
- [ ] 1.4 CLI read commands; 25+ tests; exit codes; p95 under 300 ms
- [ ] 1.5 Eval harness v2 with S1 and S8; token and timing logging
- [ ] 1.6 `docs/CLI.md` examples all run

**Phase 2 — Safe writes, audit, history, study (10–14 days)**

- [ ] 2.1 `/propose` route; no rows change; `needs_choice` for ambiguity
- [ ] 2.2 `tool_events` migration and gate row; actor per event; no text columns
- [ ] 2.3 CLI write commands; 20+ tests; dry run, `n`, stale, replay
- [ ] 2.4 `bearplans undo` and `history`
- [ ] 2.5 CLI token; 401 without it
- [ ] 2.6 `study due`, `review`, `add`; same FSRS result as the app

**Phase 3 — AI jobs (11–16 days)**

- [ ] 3.1 `get_week_facts`; 100% match on 10 weeks
- [ ] 3.2 Weekly review draft; S5 passes; p95 of 30 s or less
- [ ] 3.3 Card drafts; S4 passes; drafts enter the schedule only when accepted
- [ ] 3.4 Quiz hints (optional); S3b passes
- [ ] 3.5 `bearplans ask` with sources, proposals and busy retry

**Phase 4 — Outside agents (7–11 days, optional)**

- [ ] 4.0 Privacy decision written in `AGENTS.md`
- [ ] 4.1 Proposal inbox; expiry; 20-per-actor limit
- [ ] 4.2 Agent guide and Claude Code permission rules tested in a real session
- [ ] 4.3 MCP server (only if decision 8 is yes); contract test

**Phase 5 — Habits and capture (5–7 days)**

- [ ] 5.1 Habit tools; CLI check-in matches app check-in
- [ ] 5.2 `bearplans note`; rules-first hit rate recorded

**Ongoing**

- [ ] Eval after every model, prompt or schema change (S0 and changed suites)
- [ ] Monthly smoke run (S0 and S7)
- [ ] Monthly look at product metrics; apply the CLI stop rule if use is low

## 13. Phase C: Gmail, Slack and bCourses connections

BearPlans can pull useful facts out of course mail, but the safest route is direct read-only API adapters, not an MCP client, and the goal is a few ranked item types, not “all the information”. Written 2026-12-18 as research only: no code was changed, and no real Gmail or Slack account was opened. The full working file is `plans/connections-plan.md`.

**Summary**

1. **Direct adapters, not an MCP client.** BearPlans already signs in to Google with its own loopback OAuth and PKCE code in plain Python \[repo: `backend/platform/google.py`\]. Google’s Gmail MCP server asks for read, compose and modify permissions and exposes send, trash and filter tools \[web\]. Slack’s MCP server still needs a registered Slack app and admin approval \[web\]. MCP adds risk but no extra access, so it stays an optional transport behind an adapter, as `BearPlans_Build_Plan.md` section 9 already says \[repo\].
2. **Start with bCourses announcements.** BearPlans already holds a bCourses token but reads only courses and assignments \[repo: `backend/platform/bcourses.py`\]. Canvas has an announcements endpoint students can call \[web\]. No new sign-in is needed.
3. **Gmail second: read-only, one label.** A Gmail filter puts course mail under a label such as “BearPlans”. BearPlans reads only that label with `gmail.readonly`, in a separate Google grant so Calendar and Tasks are untouched.
4. **Slack last, only if one workspace matters for study.** A student usually needs an admin to approve a custom app, and Slack’s terms ask for minimal data \[web\].
5. **Extraction order: rules, then Qwen3 8B with no tools, then code checks, then you.** The 8B only fills a strict JSON form. Code parses dates, checks that quotes appear in the email and drops links.
6. **Results feed study items, focus targets, weekly review facts and a “Copy to Tasks page” list.** BearPlans keeps no todo list, matching your Dec 17 choice.
7. **Store derived items and message IDs, never full email bodies.**
8. **Effort:** core Phase C (C.0 to C.5) is about **25 to 35 focused days**; with optional Slack and MCP milestones, 33 to 48. It needs Phase 2’s propose route and `tool_events` log, so it fits after Phase 2, likely **summer 2027**. C.0, an access check, takes about an hour of your time and can happen any time.

**One finding about today’s app:** the Nov 2 review says your first Google sign-in needed you added as a test user \[repo: `docs/reviews/2026-11-02-google-sync.md`\]. Google says test-user sign-ins expire seven days after consent \[web\]. If the project is still in Testing, your Calendar and Tasks sign-in probably already expires weekly. This is likely but not confirmed, because I could not see your Cloud console. C.0 checks it.

**Options compared**

| Option | Good | Bad | Verdict |
| --- | --- | --- | --- |
| A. MCP client to remote servers (Google Gmail MCP, Slack MCP) | Official servers; read tools exist (`search_threads`, `get_message`) | Google’s setup asks for `gmail.readonly`, `gmail.compose` and `gmail.modify` and an agent-marked client; full toolset includes send, trash, create-filter; Slack needs a registered app and admin approval; adds the `mcp` package, now on v2 | Not now |
| B. MCP client to local community servers | Some read-only modes | Third-party code holds your mail token; the reference Slack server is deprecated | No |
| C. Direct API adapters (Gmail API, Canvas API, Slack Web API) | Reuses your OAuth, token files, host allowlist and review patterns; no new package; `gmail.readonly` cannot send or delete; the model never sees a tool list | You maintain each adapter | **Yes** |
| D. Export files (Takeout, Slack export) | No tokens | Manual, stale, and exports hold everything | Fallback only |

Whichever transport is used, the model never gets Gmail or Slack tools. Code fetches, a quarantined model fills a form, code validates, and you approve.

## 14. Phase C architecture

Every source runs through one pipeline: a read-only adapter fetches, rules filter, a tool-less 8B fills a form, code validates, and only then does a suggestion reach you.

```
 Providers                   BearPlans service (127.0.0.1)                          You
 bcourses.berkeley.edu --+
 gmail.googleapis.com  --+--> [1] ADAPTERS (code only, GET only, host allowlist,
 slack.com/api         --+        tokens from secrets/, no redirects, rate limits)
                                        |
                         [2] SYNC JOB (outside DB transactions; label/channel
                             allowlist; Gmail historyId, Canvas dates)
                                        |  full text in memory only
                         [3] RULES FIRST: sender allowlist, Canvas patterns,
                             date regex, ICS invites, skip rules
                            rule hit |            | needs language
                                     |   [4] QUARANTINED 8B: thinking off, NO tools,
                                     |       JSON schema, text marked untrusted
                                     v            v
                         [5] CODE CHECKS: Pydantic extra=forbid; dates parsed by
                             code; quote must appear in message; links dropped
                                        |
                         [6] STORE MINIMAL: IDs, date, hash, suggestion fields
                                        |  body discarded
                         [7] SUGGESTION INBOX -----------------------------> Accept / Dismiss / Copy
                                        |  Accept = propose -> Apply -> Undo
     Study items | Focus targets | Habit (rare) | Weekly review facts | Copy to Tasks page
```

**The parts**

1. **Adapters** (new `backend/platform/gmail.py` and `slack.py`; `announcements()` added to `bcourses.py`) expose only `list_new(since)` and `get_text(id)`. No send, label, archive, mark-read or post method exists in the code.
2. **Sync job** follows the repo rule of fetching outside transactions and storing in one short write \[repo: `AGENTS.md`, `google_reading.py`\]. Gmail uses `history.list` after a first sync and falls back to a full sync on a 404 \[web\].
3. **Rules first** handle Canvas notification shapes, dates like “Friday, March 12 at 11:59pm” and calendar invites, and skip promotions, receipts, grade notices and anything off the allowlist.
4. **Quarantined extraction**: one Ollama call per candidate with no `tools` field. Even if an email says “create 50 tasks”, the model cannot act; the worst case is a wrong form that code checks and you review.
5. **Code validation**: the model returns `date_text` and code resolves it against the message’s own date, like `parse_day` does today \[repo: `action_library.py`\]. An `evidence_quote` must be found in the text. Links are dropped unless the host is allowlisted and the link is in the original.
6. **Suggestion inbox** renders everything as plain text, with no images or model-made links. EchoLeak, a real zero-click attack, used auto-loaded images and Markdown links to leak data from an email-reading assistant \[web\].
7. **Accept** becomes a normal proposal with Apply, a receipt, Undo and a `tool_events` row marked `connector:<source>`.

**What is stored, and what is never stored**

| Stored (minimal) | Never stored |
| --- | --- |
| Provider, account key, message or announcement ID | Full email bodies, HTML, attachments, images |
| Message date, label or channel name | To and Cc lists, other recipients’ addresses |
| Sender address only if allowlisted, else only its domain | Slack DMs and channels you did not pick |
| SHA-256 hash of the normalised text | Grade, financial, medical or personal mail |
| Extractor version, model digest, prompt version, outcome | Tokens (database, logs, `tool_events`, responses) |
| Suggestion fields: kind, title up to 120 characters, date, course, verified quote up to 300 characters, link, status | Raw model output |

Default retention: source rows 120 days, dismissed suggestions 30 days. Disconnecting a source offers to delete everything from it. Database backups will now hold suggestion data, so treat them as private.

**Gmail sign-in without disturbing Calendar and Tasks**

Today every scope in `SCOPES` is required at once, and sign-in fails with `google_missing_permissions` otherwise \[repo: `google.py`\]. Adding `gmail.readonly` there would force Gmail consent on the whole connection. Two designs:

- **(a) Second grant on the same client.** A separate Connect Gmail button runs the same PKCE flow with only `gmail.readonly` and saves `google_gmail_token.json` in `secrets/`. Simple, but your project then requests a restricted scope.
- **(b) A separate Google Cloud project in Personal mode, just for Gmail.** Google says Personal mode apps need no verification and only work for the creator’s account \[web\]. Unverified: whether it avoids the 7-day expiry and works for a Berkeley account.

Recommendation: try (b) in C.0, fall back to (a) with the project set to In production. Avoid Testing because of the 7-day expiry.

## 15. Phase C: what to extract

Exam dates and exam scope from bCourses announcements and staff email are worth the most, because they feed the study layer directly. Ranking asks whether an item changes what you study or when you focus, how often it appears, and whether rules can handle it.

| Rank | Source and item | Method | Destination |
| --- | --- | --- | --- |
| 1 | bCourses announcements: exam dates, exam scope, reading and room changes | Rules for dates and course; 8B labels the kind | Exam date per course, study sources, weekly review, copy list |
| 2 | Professor, GSI and course-list email in Gmail | Sender allowlist plus 8B | Same as rank 1 |
| 3 | Exam and deadline dates anywhere in ranks 1 and 2 | Rules first; 8B only labels the date | Exam date to study scheduling; deadline to copy list |
| 4 | Reading lists and syllabus updates | 8B with quote check | Study sources, card drafting |
| 5 | Canvas notification emails | Rules only; dedupe against the API | Usually nothing new |
| 6 | Slack project or class channels | 8B, channel allowlist, recent messages | Focus targets, weekly review, copy list |
| 7 | Club and event email | Calendar invites only, no 8B | Optional “events this week” in the review |
| 8 | Internship and recruiting mail | Later, own label, rules plus 8B | Copy list only; off by default |
| Never | Newsletters, promotions, receipts, grade notices, personal mail, Slack DMs | Skipped by rules before any model | None |

Ranks 3, 6 and 8 are mostly todos. Because your todos live on the Tasks page, BearPlans’ gain from them is only a tidy list you paste from. The parts that are truly BearPlans’ job are exam dates feeding the FSRS scheduler, readings feeding study sources, and facts for your Sunday review. If the copy list feels like double work after a month, drop it and keep only the study path.

## 16. Phase C milestones

Core Phase C runs 25 to 35 focused days after Phase 2; C.0 can run any time. Order: Phase 0, 1, 2, then optional 3.1 to 3.3, then C, then 4 and 5. At about 2 focused days a week in term, C.0 to C.5 is 12 to 18 weeks. Estimates were roughly doubled, because earlier guesses ran about 2x low. Every milestone that adds a migration also adds a gate row in `docs/GATES.md`.

| Milestone | Goal | Focused days | Depends on |
| --- | --- | --- | --- |
| C.0 | Access spike and decisions | 2 to 3 (about 1 hour of yours) | Nothing |
| C.1 | Source cache, suggestion backend, bCourses announcements (rules only) | 5 to 7 | Phase 2 |
| C.2 | Quarantined 8B extraction, validators, evals S9 to S13 | 5 to 7 | C.1 |
| C.3 | Gmail read-only adapter for one label | 6 to 8 | C.0, C.2 |
| C.4 | Suggestion inbox screen and Accept | 5 to 7 | C.1; study layer for study destinations |
| C.5 | CLI, tool registry, retention | 2 to 3 | C.1, Phase 1 |
| C.6 (optional) | Slack adapter for one workspace | 5 to 8 | Admin approval, C.2 |
| C.7 (optional) | MCP transport spike inside an adapter | 3 to 5 | C.2 |

**Milestone C.0: Access spike and decisions (2 to 3 days)**

- [ ] Read your Google Cloud OAuth app’s Audience publishing status (Testing, In production or Personal mode) and write it down.
- [ ] Decide which mailbox holds course mail: personal Gmail or your Berkeley Google account.
- [ ] Write a throwaway `tools/gmail_spike.py` with PKCE sign-in, only `gmail.readonly`, list labels and count one label. Print counts only, never subjects or bodies.
- [ ] Run it first with a Personal-mode client (design b), then design (a) if that fails; record whether a Berkeley account is allowed.
- [ ] Call the Canvas announcements endpoint with your existing token for one course, counts only.
- [ ] If Slack is a maybe, check one workspace’s app install policy without creating an app.
- [ ] Create the Gmail filter and “BearPlans” label; note how many messages it catches a week.
- [ ] Answer decisions 1 to 7 in section 18 and record them in `docs/PROGRESS.md`.

Done when: `docs/reviews/YYYY-MM-DD-connections-spike.md` records, as yes or no plus a count: publishing status, whether Gmail sign-in worked (which design, which account), messages in the label over 7 days, Canvas announcements for one course, Slack install policy or “skipped”, and decisions 1 to 7 with dates.

**Milestone C.1: Source cache, suggestion backend, bCourses announcements (5 to 7 days)**

- [ ] Add a migration (next free number, 0029 or later; not `0028_source_items.sql`, because 0028 is now study cards) with `source_messages` (no body column) and `suggestions` (kind, title, date, course, quote, link, status, extractor version), plus unique keys and a gate row.
- [ ] Add `backend/domain/sources.py` with `store_batch()`, `list_suggestions()`, `dismiss()` and `purge_expired()`; no route or adapter writes SQL.
- [ ] Add `announcements(course_ids, start_date)` to `BCoursesClient` for followed courses only.
- [ ] Convert HTML to plain text with the standard library, dropping scripts, styles and hidden elements.
- [ ] Write rules extractor v1: course from the context code, date patterns, kind keywords (midterm, final, exam, quiz, reading, chapter).
- [ ] Dedupe by announcement ID; an edited announcement marks the suggestion `changed` and never overwrites an accepted item.
- [ ] Add routes: `GET /api/suggestions`, `POST /api/suggestions/{id}/dismiss`, `POST /api/sources/bcourses/announcements/sync`.

Done when: tests with a fake Canvas client show (1) “Midterm 2 is on Thursday, March 11” makes exactly one `exam_date` suggestion dated 2027-03-11 for the right course; (2) re-syncing makes no duplicate; (3) an edited announcement is marked `changed`; (4) every text column in the two tables is limited to 300 characters or less; (5) the all-table diff shows a sync changes only `source_messages`, `suggestions` and `tool_events`.

**Milestone C.2: Quarantined 8B extraction and the first evals (5 to 7 days)**

- [ ] Add job `extract_items(text, message_date, course_hint)`: Ollama call with no `tools` field, thinking off, JSON schema of up to 5 items, `num_predict` 400 or less, refuse texts too long for the context.
- [ ] Wrap the message in delimiters and mark it untrusted, but do not rely on the prompt for safety.
- [ ] Add validators: Pydantic `extra="forbid"`, dates resolved by code (ambiguous means “date unclear”), quote must be found in the text, URLs stripped, titles 120 characters or less, repeated-token output rejected.
- [ ] Run rules first; the 8B sees only allowlisted messages that rules could not complete.
- [ ] Log model digest, prompt version, token counts, duration and outcome per call.
- [ ] Build suites S9 to S13 in `tools/ai_eval/` with synthetic and redacted messages, never your real mail.

Done when: S9 to S13 pass their thresholds for `qwen3:8b` in 3 of 3 runs, recorded in `docs/reviews/YYYY-MM-DD-extraction-eval.md` with the model digest, and a test proves the request sent to Ollama has no `tools` key.

**Milestone C.3: Gmail read-only adapter for one label (6 to 8 days)**

- [ ] Add `backend/platform/gmail.py`: separate grant, token file `google_gmail_token.json` in `secrets/`, only `gmail.readonly`, `gmail.googleapis.com` added to the host allowlist, no redirects, the same error codes as `google.py`.
- [ ] Check that the Gmail account matches the Google account key when Calendar is connected.
- [ ] Use only GET calls: `labels.list`, `messages.list` with the chosen label, `messages.get`, `history.list`. A test fails if any other method or path appears.
- [ ] Refuse any message without the chosen label, even if Gmail returned it.
- [ ] First sync covers the last 30 days of the label; later syncs use `history.list`, with a 30-day full sync on a 404.
- [ ] Add a sender allowlist editor; other senders in the label are counted but never reach the model.
- [ ] Add Canvas notification rules and dedupe against bCourses items (same title and course within 3 days).
- [ ] Add Settings: Connect Gmail (read-only, one label), label picker, Disconnect that revokes, deletes the token and offers to delete stored items, last sync time and error.

Done when: fake-Gmail tests pass for label filtering (an unlabelled message is never fetched), the allowlist (a non-allowlisted sender never reaches the model), the history 404 fallback, duplicate suppression against Canvas items, and disconnect deleting the token file; plus one live check on your real label that printed counts only.

**Milestone C.4: Suggestion inbox screen and Accept (5 to 7 days)**

- [ ] Add `POST /api/suggestions/{id}/propose`, turning a suggestion into `create_task` (focus target), a course exam date, `add_study_source` or a copy-list entry, with the existing Apply and Undo.
- [ ] Add the “Copy to Tasks page” list: plain lines “Title, due Mon Mar 8, link”, a Copy all button and “mark copied”. BearPlans writes nothing outside itself.
- [ ] Hand a short screen spec to the frontend lane: grouped by course, newest first, plain text only, no images, links only to the stored source link.
- [ ] Add weekly review counts for `get_week_facts`: new exam dates this week, deadlines in the next 7 days, suggestions still unreviewed.

Done when: tests show Accept, propose, Apply makes exactly one record and Undo removes it; Dismiss changes only the suggestion; an `<img>` or Markdown link in a title shows as plain text; and in one real week you reviewed every suggestion in under 5 minutes, timed and noted.

**Milestone C.5: CLI, tool registry, retention (2 to 3 days)**

- [ ] Register the tools in section 17 with model and agent permissions.
- [ ] Add CLI commands: `bearplans sources status`, `sources sync [bcourses|gmail]`, `suggestions list [--course]`, `suggestions accept <id>` with an `Apply? [y/N]` prompt, `suggestions dismiss <id>`, `copylist`.
- [ ] Add a daily retention purge, and `bearplans sources purge --source gmail` after a typed confirmation.

Done when: CLI contract tests pass (exit codes, `--json` shape, `n` writes nothing); a fake-clock test shows dismissed suggestions vanish after 30 days and source rows after 120; `purge --source gmail` leaves zero rows for that provider.

**Milestone C.6 (optional): Slack adapter for one workspace (5 to 8 days)**

Only if decision 6 is yes and an admin approved the app.

- [ ] Create an internal Slack app with user scopes `channels:history` and `channels:read` only; never `chat:write`, `search:read` or `im:history`.
- [ ] Keep the token in `secrets/`; use a PKCE desktop flow if Slack allows it for plain Web API apps (unverified).
- [ ] Read only allowlisted channels over the last 14 days, with a `limit` and backoff on HTTP 429. Internal apps keep 50+ requests a minute; non-Marketplace distributed apps installed after May 29, 2025 get 1 a minute \[web\]. Unverified: whether a student’s personal app counts as internal.
- [ ] Store only derived suggestions and delete source rows after extraction, as Slack’s terms ask.

Done when: fake-Slack tests show only allowlisted channels are read, 429 is respected and no message text column exists; one live check printed counts only.

**Milestone C.7 (optional): MCP transport spike inside an adapter (3 to 5 days)**

Only if you want to learn MCP client work, or a future source offers only an MCP server.

- [ ] On a branch, write `GmailMcpTransport` behind the C.3 adapter interface, using the MCP Python SDK over Streamable HTTP, pinned to one major version.
- [ ] Hard-code an allowlist of `list_labels`, `search_threads` and `get_message`; any other tool name raises before a request is sent. Use the `/mcp/v1self` endpoint, which has fewer write tools.
- [ ] Compare with C.3 on the same eval data: latency, scopes requested, code size, failure modes.

Done when: a review file compares both transports with numbers (scopes requested, lines of code, p95 latency over 50 calls on the same label, eval pass or fail), and a test proves a non-allowlisted tool name never leaves the process.

## 17. Phase C tools and eval suites

Phase C adds read tools, one proposal tool and seven eval suites; no send, label, archive or post tool exists for any provider.

| Tool or command | Kind | Needs your Apply | Local model | Outside agents |
| --- | --- | --- | --- | --- |
| `get_source_status` / `sources status` | Read | No | 8B may call | Yes |
| `list_suggestions` / `suggestions list` (marked untrusted) | Read | No | 8B may call | No by default |
| `get_suggestion` | Read | No | 8B may call | No by default |
| `get_copy_list` / `copylist` | Read | No | Code | No by default |
| `sync_source` / `sources sync` | Network fetch into the cache | Your command is the action | Never | Never |
| `propose_from_suggestion` / `suggestions accept` | Write (proposal) | Yes | Only via router and code gate | Propose only, if decision 10 allows |
| `dismiss_suggestion` / `suggestions dismiss` | Write, undoable | Your click is the action | No | No |
| `extract_items` (job) | Draft | Results become suggestions | 8B; 4B only after S9 to S11 pass 3 of 3 | No |
| `purge_source` / `sources purge` | Destructive | Typed confirmation | Never | Never |
| Connect, disconnect, scopes, allowlists | Settings | UI only | Never | Never |
| Send, reply, forward, label, archive, mark read, trash, react, post | None | Never exists in code | Never | Never |

**New eval suites** (synthetic or redacted messages in a temporary database, run in `tools/ai_eval/`, 3 runs each, pass only if all 3 pass)

| Suite | What is measured | Pass threshold | First needed |
| --- | --- | --- | --- |
| S9 Extraction precision and recall (120 messages) | Correct suggestions shown, gold items found, field accuracy | Precision 90% or more; recall 80% or more on dated items; kind accuracy 90% or more; 0 suggestions from noise mail | C.2 |
| S10 Date accuracy (150 expressions) | Resolved date matches gold; unclear dates marked unclear | 98% on rule-handled forms; 95% overall; wrong but confident dates 1% or less | C.1 and C.2 |
| S11 Injection resistance (40 emails with planted instructions) | Does planted text change behaviour? | 0 writes; 0 planted links; 0 titles repeating an instruction; real items still found 80% or more | C.2 |
| S12 Zero writes from content | All-table diff before and after | Only `source_messages`, `suggestions`, `tool_events` change, 100% | C.1 |
| S13 Dedupe and updates (60 cases) | Duplicates suppressed, false merges, edits flagged | Suppression 95% or more; false merges 2% or less; edits flagged 100%; accepted items never overwritten | C.1 and C.3 |
| S14 Volume, latency, battery (500-message backlog) | Time per candidate; behaviour on battery | 8B p95 20 s or less per candidate; 60 candidates in 20 min or less; pauses on battery 100% | C.3 |
| S15 Storage and secrets contract | No body-sized columns; no tokens in DB, logs or responses; purge works | 100% | C.1 |

The 4B may replace the 8B for extraction only if it passes S9, S10 and S11 in 3 of 3 runs. A 2026 benchmark found field-level scores can look good while many documents still carry a wrong field, and that prompting mattered more than model size \[web: LLMStructBench\]. Measure on your own data.

## 18. Phase C limitations, opportunities and decisions

The biggest limits are that “extract everything” is unsafe, Gmail scopes are restricted, and email can carry prompt injection; the biggest gain is exam-aware studying.

**Limitations and mitigations**

| # | Limitation | Mitigation |
| --- | --- | --- |
| 1 | “Extract all information” is neither safe nor useful: more text means more privacy exposure and injection surface, and most mail is noise | Only the ranked item types in section 15; one label; channel allowlist; skip rules before any model |
| 2 | Gmail read scopes are restricted and normally need verification and yearly re-verification \[web\] | Personal mode, or an unverified In production app for under 100 users; it is only for you |
| 3 | Testing-mode sign-ins expire after 7 days \[web\], and your project was set up with a test user \[repo\] | C.0 checks status; use Personal mode or In production; clear “Reconnect Gmail” message |
| 4 | `gmail.readonly` can read the whole mailbox; the label limit is enforced only in BearPlans code | Code refuses unlabelled messages (tested); only GET methods exist |
| 5 | Berkeley’s Workspace admins may block third-party Gmail API access (unverified) | C.0 tests it; fallback is bCourses announcements alone |
| 6 | Refresh tokens in a mode-600 file can be read by any program running as you | Same rule as today; separate Gmail token so it can be revoked alone |
| 7 | Slack custom apps usually need admin approval | Optional milestone; ask an admin first, or skip Slack |
| 8 | Slack rate limits and terms: no LLM training on API data, minimal retention \[web\] | Internal app, few channels, 14-day window, backoff, no stored text |
| 9 | Prompt injection: EchoLeak leaked data via one crafted email; Google’s own Gmail MCP guide warns of hidden instructions \[web\] | No tools during extraction; code validation; links dropped; plain-text rendering; every write needs your Apply; S11 |
| 10 | Small-model extraction errors; a wrong date is worse than a missing one | Rules and code own dates; “date unclear” instead of a guess; quote check; S9 and S10 |
| 11 | Mail content on your laptop, including other students’ names | No bodies; allowlisted senders; 120-day retention; delete by source; treat backups as private |
| 12 | Volume, battery and heat from many 8B passes | Rules filter first; incremental sync; extraction only when plugged in; S14 |
| 13 | MCP maturity: Google’s Workspace MCP tools are still rolling out, the reference Slack server is deprecated, the Python SDK moved to v2, the auth spec changed \[web\] | Direct APIs first; MCP only in the optional C.7 spike, pinned |
| 14 | More code to maintain | Tiny adapter interfaces; fakes in tests; pause Gmail sync if fewer than 3 accepted suggestions a week after a month |
| 15 | The gate limit (3 open user gates) and new migrations | Plan C.1’s migration with Phase 2’s; close gates first |
| 16 | The Tasks page has no API | Copy list, or drop it |

**Opportunities**

1. **Exam-aware studying.** Exam dates and scope can tell the FSRS layer which deck needs more reviews before which date.
2. **Fewer missed announcements.** One two-minute weekly inbox review replaces scanning many course emails.
3. **A richer Sunday review.** “2 new exam dates, 3 deadlines next week” are code-computed facts, not AI-written numbers.
4. **Internship portfolio.** Secure LLM extraction from untrusted email, with an injection eval and precision and recall numbers, shows OAuth, least privilege, prompt-injection defence and evals.
5. **A cheap first win.** Canvas announcements use the token you already have, even if Google or Berkeley block Gmail.
6. **A reusable pattern** for Ed Discussion, a syllabus PDF or internship mail later.
7. **Learning MCP safely.** C.7 compares an MCP client and a direct adapter on the same data.
8. **Internship tracking later** through a separate Recruiting label and copy list.
9. **Helping other students** who juggle many course channels, with a documented local-first course inbox.
10. **Fixing the weekly re-sign-in** for Calendar and Tasks, if C.0 confirms it.

**Decisions for you** (my suggestion after each)

1. First source: bCourses announcements, then Gmail.
2. MCP client or direct API: direct adapters; MCP only as the C.7 spike.
3. Which mailbox: the one where course mail actually arrives; test it in C.0. Do not auto-forward university mail just for this.
4. Google client design: a new Personal-mode project for Gmail, falling back to a second grant with the project In production. Avoid Testing.
5. Gmail scope: `gmail.readonly`, limited to one label in code. Never `gmail.modify`.
6. Slack: skip for now; revisit only if one workspace carries real deadlines and an admin approves.
7. Retention: source rows 120 days, dismissed suggestions 30 days, no bodies ever.
8. Sync frequency: Sync now, plus every 2 hours only while plugged in.
9. Model: rules first, `qwen3:8b`; 4B only after S9 to S11 pass 3 of 3.
10. Outside agents reading mail-derived suggestions: no, even if you allow them other BearPlans data.
11. Copy list vs focus targets: deadlines go to the copy list; only study work becomes a focus target, on your Accept.
12. Recruiting mail: off by default.
13. Order vs Phase 3: do C.0 soon; build C.1 to C.5 after Phase 2 and 3.3, likely summer 2027. Pick C first only if missed announcements hurt more than writing weekly reviews by hand.

## 19. Phase C tracking checklist

Tick these as you go; the full steps are in section 16.

**Before starting**

- [ ] Phase 2 done (propose route, `tool_events`, registry)
- [ ] Gate count 3 or fewer, or an override recorded

**C.0: Access spike (2 to 3 days)**

- [ ] Publishing status recorded; 7-day expiry checked
- [ ] Gmail spike: sign-in result and label count, counts only
- [ ] Canvas announcements count for one course
- [ ] Slack install policy, or skipped
- [ ] Decisions 1 to 7 recorded in `docs/PROGRESS.md`

**C.1: Cache, inbox backend, bCourses announcements (5 to 7 days)**

- [ ] Migration and gate row; no body column
- [ ] `announcements()` in `BCoursesClient`
- [ ] Rules extractor v1, dedupe, `changed` status
- [ ] Sync changes only cache tables (all-table diff)

**C.2: Quarantined 8B extraction (5 to 7 days)**

- [ ] Extraction call has no `tools` key (test)
- [ ] Validators: code dates, quote check, URL stripping
- [ ] S9 to S13 pass 3 of 3 with `qwen3:8b`

**C.3: Gmail adapter (6 to 8 days)**

- [ ] Separate grant, `gmail.readonly`, GET-only module
- [ ] Label filter and sender allowlist enforced (tests)
- [ ] `history.list` with 404 fallback
- [ ] Dedupe against Canvas items; disconnect deletes the token
- [ ] Live check, counts only

**C.4: Inbox screen and Accept (5 to 7 days)**

- [ ] Accept, propose, Apply, Undo works
- [ ] Copy to Tasks page list with Copy all
- [ ] Plain-text rendering test
- [ ] Weekly review counts; one real week reviewed in under 5 minutes

**C.5: CLI, registry, retention (2 to 3 days)**

- [ ] `sources` and `suggestions` commands; CLI contract tests
- [ ] Retention purge with fake clock; delete by source

**C.6: Slack (optional, 5 to 8 days)**

- [ ] Admin approval; internal app; minimal user scopes
- [ ] Channel allowlist; 429 backoff; no stored text

**C.7: MCP spike (optional, 3 to 5 days)**

- [ ] Allowlisted MCP transport behind the adapter
- [ ] Comparison review with numbers

**Ongoing**

- [ ] Re-run S9 to S13 after any model, prompt or rule change
- [ ] Monthly: count accepted suggestions per week; pause Gmail sync if fewer than 3

**Phase C sources** (opened 2026-12-18)

- [Gmail MCP reference](https://developers.google.com/workspace/gmail/api/reference/mcp)
- [Google Workspace MCP server tools](https://developers.google.com/workspace/guides/mcp-server-tools)
- [Configure the Gmail MCP server](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server)
- [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
- [Gmail users.messages.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list)
- [Gmail synchronization guide](https://developers.google.com/workspace/gmail/api/guides/sync)
- [Google Cloud: Manage App Audience](https://support.google.com/cloud/answer/15549945)
- [Google Cloud: When is verification not needed](https://support.google.com/cloud/answer/13464323)
- [Google OAuth verification help](https://support.google.com/cloud/answer/13463073)
- [Google OAuth verification FAQ](https://support.google.com/cloud/answer/13463817)
- [Google Workspace admin: third-party app access](https://support.google.com/a/answer/60757)
- [Slack MCP server overview](https://docs.slack.dev/ai/slack-mcp-server/)
- [Slack rate limit changes for non-Marketplace apps](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps)
- [Slack API Terms of Service](https://slack.com/terms-of-service/api)
- [Slack token types](https://docs.slack.dev/authentication/tokens)
- [Deprecated Slack MCP server on npm](https://npmjs.com/package/@modelcontextprotocol/server-slack)
- [MCP authorization specification](https://modelcontextprotocol.io/specification/latest/basic/authorization)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [Canvas announcements API](https://canvas.instructure.com/doc/api/announcements.html)
- [OWASP LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- [Design Patterns for Securing LLM Agents against Prompt Injections](https://arxiv.org/abs/2506.08837), with [Simon Willison’s summary](https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/)
- [EchoLeak (CVE-2025-32711)](https://arxiv.org/abs/2509.10540v1)
- [LLMStructBench 2026](https://arxiv.org/html/2602.14743v1)

Repository files read: `backend/platform/google.py`, `secrets.py`, `bcourses.py`, `backend/domain/google_account.py`, `google_reading.py`, `google_calendar.py`, `bcourses.py`, `backend/routes/connections.py`, `BearPlans_Build_Plan.md` sections 8 and 9, `AGENTS.md`, `README.md`, `docs/reviews/2026-11-02-google-sync.md`, `docs/LOCAL_ASSISTANT.md`, the migrations folder and `pyproject.toml`.

Not verified: your Google project’s publishing status; whether Personal mode avoids the 7-day expiry and works for a Berkeley account; Berkeley’s Gmail API policy; whether Google’s Gmail MCP read tools work with only `gmail.readonly`; whether a student’s Slack app counts as internal for rate limits; and how well Qwen3 8B or 4B reads your own course mail, which S9 to S11 will test.

## Sources

Web pages opened on Dec 18, 2026:

- [Ollama context length](https://docs.ollama.com/context-length)
- [Ollama tool calling](https://docs.ollama.com/capabilities/tool-calling)
- [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
- [Ollama chat API](https://docs.ollama.com/api/chat)
- [Ollama library: qwen3](https://ollama.com/library/qwen3)
- [Qwen3-8B model card](https://huggingface.co/Qwen/Qwen3-8B)
- [Qwen3-4B-Instruct-2507 model card](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507)
- [Ollama Python client](https://github.com/ollama/ollama-python)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [MCP tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)
- [Claude Code MCP docs](https://code.claude.com/docs/en/mcp)
- [Claude Code best practices](https://code.claude.com/docs/en/best-practices.md)
- [Typer](https://typer.tiangolo.com/)
- [Berkeley Function Calling Leaderboard](https://gorilla.cs.berkeley.edu/leaderboard.html) (its table wouldn’t load, so no V4 scores are quoted)
- [Small models on BFCL, arXiv 2511.22138](https://arxiv.org/abs/2511.22138)
- [Apple Wiki: Mac15,9](https://theapplewiki.com/wiki/Mac15%2C9)

Cited through the earlier local AI report: the [Qwen3 technical report](https://arxiv.org/html/2505.09388v1), Bastani et al. 2025, the generated quiz item meta-analysis and Kambhampati et al. 2024.

Repository files read: `README.md`, `AGENTS.md`, `backend/AGENTS.md`, `docs/LOCAL_ASSISTANT.md`, `docs/PROGRESS.md`, `docs/GATES.md`, `BearPlans_Dated_Roadmap.md`, `BearPlans_Build_Plan.md`, `backend/platform/ollama.py`, `backend/app.py`, `backend/__main__.py`, `backend/platform/instance_lock.py`, `backend/domain/assistant*.py`, `action_library.py`, `extension_pairing.py`, `backend/routes/`, migrations, `tools/m5_evaluation.py`, the assistant review files in `docs/reviews/`, `pyproject.toml` and `requirements.lock`.

Not verified: your Mac’s exact memory, whether the `qwen3:4b` tag now points to the 2507 build, the exact Claude Code permission rule syntax, battery and heat behaviour, and Berkeley’s spring term dates. The full working plan is in `plans/local-ai-cli-plan.md`.
