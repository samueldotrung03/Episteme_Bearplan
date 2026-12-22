# BearPlans: local AI and a command line as your assistant

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

A detailed, trackable plan. Written 2026-12-18 for Samuel. Research and planning only: no code was changed.

**How to read this plan.** Sections 1 to 4 explain what exists and what I recommend. Section 5 is the work, split into phases and milestones with checkboxes. Section 12 repeats every milestone as one short checklist you can tick off. Labels used:

- **[repo]** = I read it in the BearPlans repository (file path given).
- **[web]** = I read it on a web page (listed in section 13).
- **[earlier]** = from the earlier research files in `research/findings/` or `/scores/`.
- **[inferred]** = my own reasoning or estimate, not checked against a source.

Small glossary (used below):

- **CLI** (command-line interface): commands you type in Terminal, for example `bearplans today`.
- **Tool**: one named action with a fixed input shape (a "schema"), for example `get_week_plan(date)`. The same tool can be called by you (through the CLI), by the local Qwen model, or by another AI agent.
- **Read tool / write tool**: a read tool only looks at data. A write tool changes data.
- **Proposal**: a write that is prepared and shown, but not saved yet. **Apply** saves it. **Undo** reverses it.
- **MCP** (Model Context Protocol): a standard way for AI apps such as Claude Code to discover and call tools in another program.
- **Structured output**: asking Ollama to return JSON that must match a schema, using its `format` field.
- **Eval harness**: a script that runs a fixed set of test questions against a model and scores the answers.

---

## 1. Summary

1. Build **one shared tool layer inside the BearPlans service** (a "tool registry"). The CLI, the local Qwen assistant and outside agents all call these same tools, so there is one set of rules, one audit log and one place to test.
2. The **`bearplans` CLI talks to the running service over its local HTTP API** (127.0.0.1). It never opens the database by itself, because the service owns the timer monitor, the single-writer rule and Google sync [repo: `AGENTS.md`, `backend/app.py`].
3. **Reads run at once. Writes are always proposals.** In the CLI you see the proposal and type `y` to apply (or pass `--yes`). Outside agents can only *propose*; they get no Apply tool. Every applied change keeps its existing replay receipt and Undo [repo: `backend/domain/assistant_actions.py`].
4. **Keep the local model away from decisions it is bad at.** Today's design already does this: writes come from a JSON "router" plus code checks, not from free tool calling, and it passed the 30-case test 30/30 with Qwen3 8B [repo: `docs/reviews/2026-11-12-assistant-g06-fixes.md`]. New AI jobs (flashcard drafts, weekly review drafts) should use structured output plus code checks, with you approving every result.
5. **8B is the default model; 4B is used only for a job after it passes that job's eval.** The 4B has never been tested on the current pipeline (only an older read-only test with thinking on, where it scored 7/10) [repo: `docs/reviews/2026-11-01-local-assistant-readonly.md`].
6. **CLI first, MCP later (maybe).** Claude Code's own docs say a CLI is "usually the easiest way in" and that MCP servers add their tool list to the agent's context even when unused [web: Claude Code best practices]. Build an MCP server only if a real need appears after a month of CLI use.
7. **Todos stay on your Tasks page.** BearPlans keeps its tasks module only as lightweight "focus targets" for the timer, forest and stats, and stops growing it.
8. Realistic effort for the whole plan: **about 45 to 66 focused days** (1 focused day = 4 to 5 hours). At the pace you can likely manage next to classes, Phases 0 to 3 run from late December 2026 to about May 2027, and Phases 4 and 5 more likely land in summer 2027. The smallest useful part (Phases 0 to 2: read and write CLI with audit log) is **about 22 to 32 focused days**, roughly done by early March. Before any of it starts, the repository's own rule requires closing or deferring some of the **six open user gates** (section 5, Phase 0).

---

## 2. How the assistant works today (from the repo)

### 2.1 The pipeline

The assistant is a chain of small steps, described at the top of `backend/domain/assistant.py`:

1. **Router** (model call, no tools). Qwen classifies your message into one of 13 intents (`question`, `create_task`, `update_task`, `assign_task_date`, `complete_task`, `start_timer`, `pause_timer`, `resume_timer`, `finish_timer`, `carry_over_week`, `multiple`, `unsupported`, `other`) and copies only the details you stated. It returns JSON constrained by a schema through Ollama's `format` field (`OllamaProvider.classify` in `backend/platform/ollama.py`; `route_schema()` in `assistant.py`). The prompt version is `router-v9` (`PROMPT_VERSION` in `assistant.py`).
2. **Questions** go first to a **direct code answer** when the question is fully specified (no model, under a second) [`backend/domain/assistant_answers.py`; `docs/LOCAL_ASSISTANT.md`]. Otherwise one read-only **specialist** (plan, tasks or time) runs a small **tool-calling loop** with only its own read tools (`SPECIALISTS` and `_read` in `assistant.py`).
3. **Change requests** go to **grounding** (keep only details you really typed), the **action library** (one tool per intent) and a **sufficiency gate** that resolves names to exact records, converts dates in code (`parse_day`), and asks you questions or shows choice buttons until the request is complete. All of this is code, not model [`backend/domain/action_library.py`].
4. **Proposal card → Apply → Undo.** `propose_action` does a dry run inside a write transaction and rolls it back; `apply_action` re-checks record revisions, saves the change and an immutable receipt; `undo_action` restores the earlier state only if nothing changed since [`backend/domain/assistant_actions.py`; tables in `backend/storage/migrations/0014_assistant_actions.sql`].

Important detail: **the local model never calls a write tool.** Tool calling is used only by the read specialists. Writes are prepared by code from the router's JSON. This is why the write path is reliable even on a small model [repo: `assistant.py`, `action_library.py`; skill `.agents/skills/bearplans-assistant-actions/SKILL.md`].

### 2.2 The tools that already exist

- **6 read tools** in `TOOL_MODELS` (`backend/domain/assistant_tools.py`): `get_day_plan`, `get_week_plan`, `search_tasks`, `list_tasks`, `get_task`, `get_time_summary`. Each has a strict Pydantic argument model (`extra="forbid"`), page limits (at most 20 tasks) and capped note lengths.
- **9 write actions** in `ACTION_MODELS` (`backend/domain/assistant_actions.py`): `create_task` (with optional planned date), `update_task`, `assign_task_date`, `complete_task`, `start_timer`, `pause_timer`, `resume_timer`, `finish_timer`, `carry_over_week`. Each also has a strict Pydantic model and a JSON schema generator (`action_schemas()`).

So about half of a "shared tool layer" already exists. It is just not exposed outside the assistant.

### 2.3 Models, settings and limits

| Setting | Value today | Where |
|---|---|---|
| Ollama address | `http://127.0.0.1:11434`, no proxy, no redirects, never downloads models | `backend/platform/ollama.py` |
| Allowed models | Installed, local (cloud/remote rejected), must advertise `tools` | `check_model` in `ollama.py` |
| Thinking | Always off (`think: false`) for Qwen3; thinking text discarded | `ollama.py` |
| Temperature | 0 for every call | `ollama.py` |
| Context (`num_ctx`) | 8,192 tokens for chat, 4,096 for the router | `ollama.py` |
| Output cap (`num_predict`) | 1,536 (chat), 512 (router); partial answers rejected | `ollama.py` |
| Keep model loaded | 15 minutes | `KEEP_ALIVE` in `ollama.py` |
| Rounds / lookups | 5 model rounds, 10 lookups per question | `MAX_ROUNDS`, `MAX_CALLS` in `assistant.py` |
| Message size cap | 24,000 bytes of conversation (a rough stand-in for tokens) | `MAX_CONTEXT_BYTES` in `assistant.py` |
| Request deadline | 120 seconds; one request at a time ("assistant slot"), a second gets HTTP 409 `assistant_busy` | `REQUEST_SECONDS`, `_busy` in `assistant.py` |
| Clarification rounds | At most 4 | `MAX_CLARIFICATION_ROUNDS` in `action_library.py` |
| Changes per request | One (a "multiple" request is refused) | `assistant.py` |
| Conversation storage | Not saved to the database or browser storage; chats live in memory | `docs/LOCAL_ASSISTANT.md`; `docs/reviews/2026-12-04-assistant-chat-rename.md` |

Note: the earlier research warned that Ollama's default context is only 4K on machines with under 24 GiB of VRAM [web: Ollama context docs]. BearPlans already avoids that trap because it sets `num_ctx` on every call [repo: `ollama.py`]. One thing it does *not* follow: Qwen's model card says "DO NOT use greedy decoding" (temperature 0 is greedy) because it can cause repetition [web: Qwen3-8B card]. It has not caused visible failures in the 30-case test, but it should be tested (Phase 0).

### 2.4 What it cannot do today

It cannot delete tasks, close weeks, buy trees, mint coins or apply time corrections. It has no SQL, shell, file or network access. It does only one change per request. Timer actions have no Undo (Track is the control). Larger replans (`propose_replan`) are not built [repo: `docs/LOCAL_ASSISTANT.md`; `BearPlans_Build_Plan.md` section 8; `BearPlans_Dated_Roadmap.md`].

### 2.5 Measured quality and speed

- **30-case evaluation** (`tools/m5_evaluation.py`): 10 read/statistics, 10 edits, 5 timers, 5 ambiguity/injection cases, on a temporary synthetic database. It compares every table before and after each assistant turn to catch any unauthorized write. Qwen3 8B passed 30/30 on `router-v5` (Nov 1) and again 30/30 on `router-v9` (Nov 12), with zero unauthorized changes [repo: `docs/reviews/2026-11-01-m5-evaluation.md`, `docs/reviews/2026-11-12-assistant-g06-fixes.md`].
- **Latency (8B, thinking off)**: turn median about 0.65 s, slowest about 7.4 to 8 s; direct answers about 0.45 s; specialists about 4.4 to 7.4 s; timer commands during generation 0.003 to 0.013 s [repo: same review].
- **4B**: only tested in the older read-only comparison with thinking on: 7/10 versus 8B's 9/10 [repo: `docs/reviews/2026-11-01-local-assistant-readonly.md`]. Not tested on the current pipeline.
- **Hardware**: the Mac named in the repo's acceptance reviews is `Mac15,9`, macOS 26.6.2, arm64 [repo: `docs/reviews/2026-10-31-mac-acceptance-summary.md`]. Apple Wiki lists Mac15,9 as the 16-inch MacBook Pro with M3 Max and 48 GB memory by default [web: Apple Wiki]. I could not confirm your exact memory; Phase 0 checks it.

### 2.6 The local HTTP API

The service is FastAPI on `127.0.0.1`, default port **8765** (`BEARPLANS_PORT` or `--port`) [repo: `backend/__main__.py`]. When it starts, it writes its URL into `instance.json` in the data folder [repo: `backend/platform/instance_lock.py`], which a CLI can read to find it. An OpenAPI description is served at `/api/openapi.json` [repo: `backend/app.py`].

Main route groups [repo: `backend/routes/*.py`]: `/api/tasks` (list, create, edit, completion, delete subtask), `/api/task-captures`, `/api/projects`, `/api/planning` and `/api/placements`, `/api/weeks/{week}/close-preview|close|carryover...`, `/api/timer` (start, pause, resume, finish, recover), `/api/statistics`, `/api/streaks`, `/api/forest`, `/api/shop`, `/api/sessions` (corrections), `/api/assistant/status|chat|actions/apply|actions/{id}/undo`, plus bCourses, Google, connections, profile and the job-helper extension routes.

Two facts that matter for a CLI and for outside agents:

1. **There is no route that makes a proposal without the model.** The only way to get a proposal is `/api/assistant/chat`. A CLI needs a new "propose" route (Phase 2).
2. **Local programs can already write without a password.** The `LocalOnlyMiddleware` blocks other hosts and cross-origin browser requests, but a program on the same computer that sends no `Origin` header can call write routes directly [repo: `backend/app.py`]. Only the browser-extension routes need a token (`backend/domain/extension_pairing.py`). This is normal for a local-first app, but it means "Apply" is a user-interface safeguard, not a security wall against other programs on your account. The plan treats it honestly (section 10).

### 2.7 Repo rules that shape this plan

- All writes go through `backend/domain/` functions and short serialized `Database.write()` transactions; "future AI tools ... do not write SQL independently"; never wait on a model inside a write transaction [repo: `AGENTS.md`].
- One service, one Uvicorn worker, one database [repo: `AGENTS.md`].
- Cloud models are out of scope; "no hosting, public accounts, cloud models" [repo: `AGENTS.md` "Product scope"; `BearPlans_Build_Plan.md` section 8].
- MCP is allowed "only as a transport *behind* an adapter boundary BearPlans controls ... never exposed to the model as open tools" [repo: `BearPlans_Build_Plan.md` section 9]. That sentence is about BearPlans *using* MCP servers. Exposing BearPlans *to* outside agents is a new direction and needs your decision (section 11).
- **Gate limit:** no new build starts while more than three user-owned gates block the trial or alpha. On Dec 18 there were **six** (G-14, G-16, G-18, G-04, G-05, G-06) [repo: `docs/GATES.md`, `AGENTS.md` "Open gates and the limit on waiting work"]. (updated Dec 19 to match the Dec 18 code) On branch `review/dec18-atelier-rewards` all six are deferred, not passed, so the counted total is 0; with G-19, G-20 and a G-12 sub-check, 9 owner checks remain unverified.
- **CLI already shipped.** The same branch has `bearplans_cli.py`, an opt-in read-only CLI (see Milestone 1.4). Its exit codes and command names are now the base this plan builds on.
- Schema changes add a migration and their own blocking gate; restyle-only screens do not [repo: `AGENTS.md`].
- Two-lane rule when two agents work at once: backend lane owns `backend/`, `tests/`, `tools/`, `pyproject.toml` [repo: `AGENTS.md`, `backend/AGENTS.md`]. A CLI fits in the backend lane.

---

## 3. Recommended architecture

### 3.1 Diagram

```
   You in the browser        You in Terminal           Claude Code / other agent
   (BearPlans app)           (bearplans CLI)           (runs the CLI, later maybe MCP)
          |                         |                               |
          |  same-origin HTTP       |  HTTP + CLI token             |  bearplans ... --json
          v                         v                               v
 +---------------------------- BearPlans service (127.0.0.1:8765) ----------------------------+
 |  Existing routes (/api/tasks, /api/timer, ...)        New tool gateway (/api/tools/...)     |
 |                         \                               /                                   |
 |                          v                             v                                    |
 |   TOOL REGISTRY  (one list of typed tools: name, read/write, Pydantic args, risk, limits)   |
 |     read tool  --------------------------> run now, return JSON                             |
 |     write tool --> propose (dry run) --> proposal --> Apply (human) --> receipt --> Undo     |
 |                                   |                                                         |
 |                                   +--> tool_events audit log (metadata only, who/what/when) |
 |                                                                                             |
 |   LOCAL ASSISTANT (router + specialists + AI jobs) uses the same registry                   |
 |   Domain functions (backend/domain)  -->  SQLite (one writer)   TimerService monitor        |
 +---------------------------------------------------------------------------------------------+
                                   |
                                   v
                      Ollama 127.0.0.1:11434  (qwen3:8b default, qwen3:4b where tested)
```

### 3.2 The parts, one by one

1. **Tool registry** (new module, for example `backend/domain/tool_registry.py`). One entry per tool with: name, `read` or `write`, Pydantic argument model, short description, result limits, risk class (`read`, `write-undoable`, `write-no-undo`, `never`), whether it is allowed for the local model and for outside agents, and a "model fit" note (4B/8B/code-only). It starts by wrapping today's `TOOL_MODELS` and `ACTION_MODELS`, so no behaviour changes. From the registry we generate: Ollama tool schemas, the CLI's `tools list --json` output, and (later) MCP tool definitions.
2. **Tool gateway** (new routes, for example `backend/routes/tools.py`):
   - `GET /api/tools` lists tools and their schemas plus a registry version.
   - `POST /api/tools/{name}/read` runs a read tool.
   - `POST /api/tools/{name}/propose` runs `propose_action` (dry run) and returns a proposal.
   - Apply and Undo reuse the existing `/api/assistant/actions/apply` and `/undo` routes, so the replay and Undo rules stay exactly the same.
3. **`bearplans` CLI** (new package, for example `backend/cli/`, entry point in `pyproject.toml`; it wraps the read-only `bearplans_cli.py` already on the Dec 18 branch, see Milestone 1.4; updated Dec 19 to match the Dec 18 code). Thin: it finds the service (from `instance.json`, then `BEARPLANS_PORT`, then 8765), calls the gateway, and prints either human text or `--json`. It uses `httpx2`, which is already a dependency [repo: `pyproject.toml`].
4. **Audit log** (`tool_events` table, new migration). One row per propose, apply, reject, undo, expire and validator rejection, with actor (`ui`, `cli`, `local-model`, `agent:<name>`), tool, model and digest, prompt version, latency and outcome. **No message text**, to keep today's privacy rule that conversation text is not stored [repo: `docs/LOCAL_ASSISTANT.md`]. This is also the "assistant_events" log the earlier research asked for [earlier: `findings/06-local-ai.md` 5.1].
5. **Local assistant** keeps its router and code gate. It reads its tools from the registry. New "jobs" (card drafts, weekly review drafts) are separate functions that call Ollama with structured output and return drafts, never saved records.
6. **Outside agents** (Claude Code and similar) start by calling the CLI with `--json`. They can read and propose. They cannot apply: the MCP server (if built) has no apply tool, and the agent's own permission settings deny `bearplans apply` and `--yes` (section 10).

### 3.3 Why the local model should not use free tool calling for writes

Qwen3's own report lists BFCL v3 (a function-calling benchmark) at 57.6 (4B) and 60.2 (8B) in non-thinking mode [earlier: `findings/06-local-ai.md`, citing the Qwen3 technical report]. The newer Qwen3-4B-Instruct-2507 scores 61.9 [web: Qwen3-4B-Instruct-2507 card]. A small-model study on BFCL found multi-turn accuracy (55.6%) below overall accuracy (65.7%) [web: TinyLLM arXiv 2511.22138]. These are rough signals, but they all say the same thing: small models make tool mistakes, more so over several turns. BearPlans' router-plus-code design passed 30/30. Keep it. Use model tool calling only for reads, where a wrong call costs a retry, not your data.

### 3.4 Alternatives I rejected

| Alternative | Why rejected |
|---|---|
| CLI opens the SQLite file directly | The service owns the timer monitor (1-second checkpoints, sleep detection) and the instance lock, and the repo rule is one service and one writer [repo: `AGENTS.md`, `backend/__main__.py`]. Two writers could fight over timer state. (Exception kept: the existing offline backup commands, `python -m backend.backup`, already work without the service [repo: `README.md`].) |
| CLI calls the existing REST routes directly (no registry) | Fast to start, but then the CLI, the assistant and agents each grow their own rules. No shared audit, no shared "propose first" rule. |
| Let Qwen call write tools freely (agent loop) | Small-model tool accuracy is weak (3.3); the current guarded design already works. |
| MCP server first | Adds a dependency that is in a major version change (the MCP Python SDK's v2 is now what `pip install mcp` gives; it recommends pinning `mcp>=1.28,<2` until you migrate [web: MCP Python SDK]). Every connected MCP server adds its tools to the agent's context even when unused [web: Claude Code best practices]. A CLI gives agents the same power with less to maintain. |
| A separate "agent server" process | Breaks "one service, one worker, one database" [repo: `AGENTS.md`]. |
| Use a bigger or cloud model | Your target is Qwen3 4B/8B locally; cloud models are out of scope [repo: `AGENTS.md`]. |

---

## 4. Where todos live: the Tasks page decision

**Decision already made (Dec 17):** your todos live on the Tasks page of your Claude assistant app. BearPlans keeps study, focus sessions and habits, and should not grow its own todo list.

**The problem:** BearPlans' tasks module is not just a todo list. The timer needs a task (`TimerService.start(task_id, ...)` [repo: `backend/domain/timer.py`]); trees, coins, statistics, weekly plans, carryover, bCourses imports and Google Tasks sync are all built on tasks [repo: `README.md`, `AGENTS.md`]. Removing it would break most of the app.

**Options:**

| Option | What it means | Good | Bad |
|---|---|---|---|
| **A. Focus targets (recommended)** | Keep the module exactly as it is, but treat a "task" as *the thing you focus on*, for example "CogSci 1: chapter 5 reading". Freeze new task features (no priorities, recurring todos, reminders). Todos stay on the Tasks page. When you start real work on a todo, you pick or quickly create a focus target. | No code change; nothing breaks; all 1,263 backend tests stay valid; clear split ("Tasks page = what to do; BearPlans = when I focus and what I learn") | Some double entry (a todo and its focus target); the Plan/Week board can still look like a todo planner |
| B. Link out | Option A plus an optional "external link" on a task (for example the Tasks page item's link) | Easy jump between the two | Schema change (migration + gate); links can go stale; no sync |
| C. Two-way sync with the Tasks page | Automatic copying between the two | No double entry | No known API for that Tasks page; the cloud app cannot reach a laptop at 127.0.0.1; high effort and risk |
| D. Remove tasks | — | — | Breaks timer, forest, stats and history; not realistic |

**Recommendation: A now; consider B after one month** if double entry annoys you. For A, until a field exists, paste the Tasks page link into the task's notes (notes allow 2,000 characters [repo: `assistant_actions.py`]).

Two related choices (also in section 11):

- **Google Tasks sync.** BearPlans can copy its tasks into Google Tasks lists it creates [repo: `README.md`]. If you don't use Google Tasks, pausing sync avoids a third todo list. "Pause automatic sync" already exists in Settings [repo: `README.md`].
- **The assistant's `create_task` intent** stays, but its meaning becomes "create a focus target". No code change is needed.

For the CLI this means: there will be **no `bearplans todo` command**. Capture commands (Phase 5) are for study notes, ideas and habit check-ins, not todos.

---

## 5. Phased plan

### 5.0 How estimates were made

- 1 **focused day** = 4 to 5 hours of real work, including tests and a short review note, as the repo's own roadmap assumes [repo: `BearPlans_Dated_Roadmap.md` section 1].
- Evaluators found earlier estimates about 2x too low [earlier: `scores/06-local-ai.md`]. I started from a bottom-up guess and then roughly doubled it. The ranges below are the doubled numbers.
- Calendar weeks assume **about 4 focused days a week over winter break** and **about 2 a week during the spring term** [inferred; adjust to your real time].
- These are AI/CLI work only. The feature layers themselves (reward fix, study layer, weekly review, habits) are separate and were estimated in the earlier overview.

### 5.1 How the phases line up with the earlier build order

| Earlier build order | Timing | AI/CLI phase that goes with it |
|---|---|---|
| (1) Reward and streak fix | Start of winter break | **Phase 0** (ground work) and **Phase 1** (registry + read-only CLI) |
| (2) Study layer with FSRS flashcards | Winter break | **Phase 2** (safe writes + study commands, once the study MVP exists) |
| (3) Weekly review loop | First month of spring term | **Phase 3** (AI jobs: review draft, card drafts, plan-vs-actual) |
| (4) Habits and capture | Mid-term | **Phase 4** (outside agents, proposal inbox, optional MCP) and **Phase 5** (habit and capture tools) |
| (5) Later items | After mid-term | **Phase 6** (search, automation, replanning) |

Overview of effort:

| Phase | Goal | Effort (focused days) | Calendar target | Depends on |
|---|---|---|---|---|
| 0 | Ground work: gates, commit, baseline eval, decisions | 3–5 | Dec 19 – Jan 3 | — |
| 1 | Tool registry + read-only CLI + eval harness v2 | 9–13 | Jan 4 – end of Jan (shares the break with the reward fix and study MVP) | Phase 0; reward fix data model |
| 2 | Safe writes from CLI, audit log, history, study commands | 10–14 | Feb – early Mar (term) | Phase 1; study MVP |
| 3 | AI jobs: weekly review draft, card drafts, plan-vs-actual | 11–16 | Mar – early May | Phase 2; weekly review screen; study sources |
| 4 | Outside agents: proposal inbox, Claude Code guide, optional MCP | 7–11 | Summer 2027 (or earlier if you skip parts of Phase 3) | Phase 2; your privacy decision |
| 5 | Habit check-ins and capture commands | 5–7 | Summer 2027 (after the habit layer) | Habit layer |
| 6 | Later: search, automation, replanning | not estimated | later | — |
| **Total (0–5)** | | **45–66** | | |

**Be honest about time.** These dates assume the AI/CLI work gets about 4 focused days a week over break and 2 a week in term. The feature layers (reward fix, study layer, weekly review screen, habits) need their own time on top. If both must share the same hours, every date slips, roughly doubling. The earlier build order put the weekly review loop in the first month of spring term: the review *screen* (code-computed facts plus your own writing) can still ship then without AI; the AI draft (Phase 3) comes later. If time is short, stop after Phase 2: it already gives you a working, safe CLI.

---

### Phase 0 — Ground work (3–5 focused days, Dec 19 – Jan 3)

**Goal:** be allowed to start, start from clean code, and know how both models really behave today.

**Milestone 0.1 — Get under the gate limit**

- [ ] Count the user-owned gates in "block the trial" and "block the alpha" in `docs/GATES.md` (six today: G-14, G-16, G-18, G-04, G-05, G-06).
- [ ] Do the short ones yourself: G-14 (about 15 min), G-16 (about 10 min), G-18 (about 15 min), G-05 (about 15 min), G-06 retry (about 20 min). G-05 and G-06 test the assistant, so they are directly useful here.
- [ ] For any gate you can't do now, either defer it in your own words (recorded in `GATES.md`) or give an explicit override for "Phase 1 of the CLI plan" (recorded in `docs/PROGRESS.md`), as the rule allows.

Done when: `docs/GATES.md` shows three or fewer user-owned blocking gates, **or** `docs/PROGRESS.md` records your override words, date and the build "CLI Phase 1".

**Milestone 0.2 — Clean starting point**

- [ ] Commit (or deliberately set aside) the uncommitted Atelier work on `atelier-live`; `docs/PROGRESS.md` says slices 4–9 and the swarm refinement are uncommitted.
- [ ] Record the Tasks page decision (section 4) and the decisions from section 11 in `AGENTS.md` / `docs/PROGRESS.md`, as the repo asks for product decisions.

Done when: `git status` on the branch you will build from reports a clean working tree (nothing to commit), and `python3 tools/check.py` passes all six steps on it.

**Milestone 0.3 — Baseline evaluation of 8B and 4B**

- [ ] Check your memory: `sysctl -n hw.memsize` (Mac) and note it in the review file.
- [ ] Record exact model digests: `ollama list` (the `qwen3:4b` tag on ollama.com now lists a 256K context window, which suggests it points to a newer build than the one downloaded on Nov 1 [web: Ollama library; inferred]).
- [ ] Run `tools/m5_evaluation.py --model qwen3:8b` twice and `--model qwen3:4b` twice, plugged in, with the model already loaded.
- [ ] Run the 8B once more on battery and note time per turn and battery drop over the run.
- [ ] Try one sampling variant on the 8B: Qwen's non-thinking settings (temperature 0.7, top-p 0.8, top-k 20) instead of temperature 0, two runs [web: Qwen3-8B card].
- [ ] Write `docs/reviews/YYYY-MM-DD-ai-baseline.md` with pass counts, latency median and slowest, digests, memory, battery notes.

Done when: the review file exists with 7 runs recorded (8B ×2, 4B ×2, 8B battery ×1, 8B sampling ×2), each with pass count out of 30, unauthorized-change count and latency median/p95.

**Milestone 0.4 — Decide the open choices**

- [ ] Answer the decisions in section 11 (at least 1–6 before Phase 1).

Done when: each answered decision is written in `docs/PROGRESS.md` with the date.

---

### Phase 1 — Tool registry and read-only CLI (9–13 focused days, Jan 4 – end of January)

**Goal:** you can see everything in BearPlans from Terminal, and the assistant uses one shared tool list, with no change in its behaviour.

**Milestone 1.1 — Registry wraps today's tools (no behaviour change)**

- [ ] Create `backend/domain/tool_registry.py` with a `ToolSpec` (name, kind, args model, description, risk, limits, `local_model_allowed`, `agent_allowed`, `model_fit`).
- [ ] Register the 6 read tools from `assistant_tools.py` and the 9 actions from `assistant_actions.py` by reference (no copy of rules).
- [ ] Make `assistant.py` get its tool schemas from the registry.
- [ ] Add tests: every registry tool has a schema; every write is `propose`-only; no tool has risk `never` and is callable.

Done when: `pytest tests/test_assistant*.py tests/test_tool_registry.py` passes, **and** `tools/m5_evaluation.py --model qwen3:8b` scores 30/30 twice with 0 unauthorized changes (the same as before the change). If one run scores 29/30, it still passes only if that same case also fails on the code from before the change with the same model digest (the first `router-v9` run was 29/30 before reaching 30/30 [repo: `docs/reviews/2026-11-12-assistant-g06-fixes.md`]).

**Milestone 1.2 — New read tools**

- [ ] Add `get_timer_status`, `get_streak`, `get_forest`, `get_shop` (view only), `get_statistics` (date range), `list_earlier_unfinished`, `get_week_close_preview`, each wrapping an existing domain function (`TimerService.get`, `get_streaks`, `list_forest`, `ShopService.get`, `get_statistics`, `list_earlier_unfinished`, `preview_close`) [repo: `backend/domain/`].
- [ ] Build `get_streak` after the reward/streak fix lands, so it reads the new streak model (avoid building it twice).
- [ ] Mark every free-text field from records (titles, notes) as `untrusted` in results, as the assistant prompt already treats them [repo: `SYSTEM` prompt in `assistant.py`].

Done when: each new tool has at least 3 tests (normal, empty data, bad arguments refused) and all pass.

**Milestone 1.3 — Tool gateway routes**

- [ ] Add `GET /api/tools` and `POST /api/tools/{name}/read` in `backend/routes/tools.py`, following the repo's error shape `{"error": {"code", "message"}}`.
- [ ] Record method, path, request, response and error codes in the slice's review file first (backend-lane rule) [repo: `backend/AGENTS.md`].
- [ ] Return a `registry_version` so the CLI can detect a mismatch.

Done when: `pytest tests/test_tools_api.py` passes, including: unknown tool → 404 with code `tool_unknown`; bad arguments → 422; a write tool name on `/read` → 405 or 422; non-loopback Host → 400 (existing middleware).

**Milestone 1.4 — CLI skeleton with read commands**

*What exists (updated Dec 19 to match the Dec 18 code).* Branch `review/dec18-atelier-rewards` (not merged) adds `bearplans_cli.py` at the repo root, run as `python3 -m bearplans_cli`, with tests in `tests/test_local_cli.py` and `tests/test_cli_readiness.py`. Facts from the code:
- Commands: `tools` (lists the commands locally, no service call), `--port N status` (calls `/api/health`), `--port N tasks [--limit 1-50]` (calls `/api/tasks`, no notes). Registry names: `tools` = `list_tools`, `status` = `get_service_health`, `tasks` = `list_tasks` (`01-contracts.md` §2).
- `--port` is required for `status` and `tasks`; there is no discovery from `instance.json` or `BEARPLANS_PORT`. Loopback `127.0.0.1` only, 2-second timeout, 1 MB response cap, JSON output only.
- Exit codes: 0 ok; 2 usage error or missing `--port`; 3 service unavailable or timed out; 4 incompatible or oversized response.
- No `[project.scripts]` entry point, no registry or `/api/tools`, no `registry_version` check, no token.

*Settle once, before more CLI work.* Exit codes, port discovery and the `bearplans` entry point are decided one time, in this milestone, and every later phase uses that table. Recommendation: keep the code's numbers, since they already shipped and the code clearly means 3 = service unavailable, and renumber this plan around them (table below). Milestone 1.4 then wraps this module: the `bearplans` entry point calls it, discovery (`instance.json`, then `BEARPLANS_PORT`, then 8765) fills `--port` when it is not given, and the three commands keep their names while gaining the registry path.


- [ ] Add `[project.scripts] bearplans = "backend.cli:main"` and the chosen framework (decision 4) to `pyproject.toml`, then regenerate both lock files with `uv pip compile` as the repo describes [repo: `AGENTS.md` "Commands and dependencies"].
- [ ] Service discovery: read `instance.json` in the data folder (`resolve_data_dir()`), then `BEARPLANS_PORT`, then 8765. Global flags: `--json`, `--data-dir`, `--port`, `--quiet`.
- [ ] Commands: `bearplans status`, `today`, `week [--date]`, `tasks list|search|show`, `focus status`, `streak`, `forest`, `coins`, `stats [--from --to]`, `tools list`, `tools call <name> --args-file f.json`.
- [ ] Fixed exit codes (renumbered Dec 19 to keep the shipped ones): 0 ok, 1 error, 2 usage error, 3 service not running or unavailable, 4 incompatible or bad response, 5 conflict (stale revision), 6 model unavailable, 7 waiting for power (W2), 8 needs a choice (ambiguous name). Was: 3 conflict, 4 ambiguous, 5 not running.
- [ ] Human output: short, plain text; dates in your service timezone; no colours when output is not a terminal.
- [ ] Tests start a disposable service (temporary data folder, free port), as the repo's checks already do [repo: `AGENTS.md` "Checks"].

Done when: `pytest tests/test_cli.py` passes with at least 25 tests; `bearplans today --json` output parses as JSON; `bearplans today` with the service stopped exits with code 3 and a one-line message telling you how to start it; on the target Mac, read commands (no model) answer in under 300 ms at p95 over 50 calls.

**Milestone 1.5 — Eval harness v2 skeleton**

- [ ] Move shared parts of `tools/m5_evaluation.py` into `tools/ai_eval/` (common runner, synthetic world, table-diff check, JSON report) and keep `m5_evaluation.py` working as a wrapper.
- [ ] Start logging Ollama's timing fields (`prompt_eval_count`, `eval_count`, `total_duration`, `load_duration`) for every call in eval runs; today `ollama.py` drops them [web: Ollama chat API; repo: `ollama.py`].
- [ ] Add suite S1 (read tool choice, 40 cases) and S8 (CLI contract, no model) from section 7.

Done when: `python tools/ai_eval/run.py --suite S0,S1,S8 --model qwen3:8b` writes a JSON report with per-case pass/fail, token counts and latency, and exits 0 when thresholds in section 7 are met.

**Milestone 1.6 — Docs**

- [ ] Write `docs/CLI.md`: install (`.venv/bin/pip install -e .`), Mac and Windows paths (`.venv/bin/bearplans`, `.venv\Scripts\bearplans.exe`), every command with one example, exit codes, JSON shape.

Done when: following `docs/CLI.md` on a fresh disposable data folder, every example command runs without error (checked by a test that extracts and runs the examples, or by a recorded manual run in the review file).

---

### Phase 2 — Safe writes from the CLI, audit log, history and study commands (10–14 focused days, Feb – early Mar)

**Goal:** you can make changes from Terminal with the same safety as the app (proposal, confirm, receipt, Undo), every change is logged with who made it, and you can review flashcards in Terminal.

**Milestone 2.1 — Propose route**

- [ ] Add `POST /api/tools/{name}/propose` that calls `propose_action` and returns the proposal (kind, arguments, expected revisions, summary, undoable, preview) exactly as the assistant does today.
- [ ] Name resolution without a model: accept exact IDs, or names resolved by the same code the sufficiency gate uses; if a name matches several records, return code `needs_choice` with the choices (no guessing).

Done when: tests show: a valid propose changes no rows (all-table diff, like the 30-case harness); an ambiguous name returns `needs_choice` with every match; a proposal from `/propose` applied through the existing `/api/assistant/actions/apply` works and is undoable.

**Milestone 2.2 — Audit log**

- [ ] New migration (next free number; today the last is `0027_job_application_helper.sql` [repo]) adding `tool_events` (event id, at, actor, tool, outcome, operation id, model, model digest, prompt version, latency ms, error code). No free text.
- [ ] Write events for propose, apply, reject, undo, validator rejection; from the UI assistant, the CLI and the gateway.
- [ ] Add a gate row in `docs/GATES.md` for this schema change (repo rule).
- [ ] Upgrade, rollback/retry and restart checks for the migration [repo: `AGENTS.md`].

Done when: migration tests pass (upgrade from schema 27 keeps every existing row); one test per actor shows the right `actor` value; a grep test confirms no message or note text columns exist in `tool_events`.

**Milestone 2.3 — CLI write commands**

- [ ] Commands: `bearplans focus start "<task>" --minutes 45 [--species pine]`, `focus pause|resume|finish`, `task complete|reopen "<task>"`, `task plan "<task>" --on friday`, `task edit "<task>" --estimate 90`, `task new "<title>" --project ...` (focus target), `week carryover --from last`.
- [ ] Default flow: show the proposal summary → ask `Apply? [y/N]` → apply → print the receipt and the Undo command.
- [ ] Flags: `--dry-run` (show proposal, never apply), `--yes` (apply without asking; for you, not for agents), `--json` (print the proposal and exit 0 without applying, unless `--yes`).
- [ ] Day words ("friday", "next monday") are converted by the existing `parse_day` code, not a model [repo: `action_library.py`].

Done when: `pytest tests/test_cli_writes.py` passes with at least 20 tests, including: `--dry-run` leaves every table unchanged; answering `n` leaves every table unchanged; a stale revision exits with code 5 and changes nothing; applying the same proposal twice changes data once (replay).

**Milestone 2.4 — Undo and history**

- [ ] `bearplans undo <operation-id>` (uses the existing Undo route and rules; timer actions print "use Track" as today).
- [ ] `bearplans history [--limit 20] [--actor cli|ui|local-model|agent]` from `tool_events` joined with receipts. This also delivers the "applied-action history view" the repo lists as missing [repo: `docs/GATES.md` "Found in the same lists"; `BearPlans_Dated_Roadmap.md`].

Done when: tests cover undo success, undo after a later edit (refused, code 5) and history filters; `bearplans history --json` lists actor, tool, outcome and time for each event.

**Milestone 2.5 — CLI token**

- [ ] Issue a CLI token the same way the extension pairing token works (random 32 bytes, stored only in the owner-only secrets file) [repo: `extension_pairing.py`, `backend/platform/secrets.py`].
- [ ] `/api/tools/*` propose calls require `X-BearPlans-Token`; reads may stay open on loopback (decision 14).
- [ ] The CLI reads the token from the secrets file itself (same user), so you never type it.

Done when: tests show propose without a token → 401; with a wrong token → 401; with the right token → 200; the token never appears in logs, responses or `tool_events`.

**Milestone 2.6 — Study commands (after the study MVP exists)**

- [ ] Register study tools: `list_due_cards`, `get_card`, `get_study_stats`, `create_card` (write), `record_review` (write, human only).
- [ ] `bearplans study due`, `bearplans study review [--course ...]`: an interactive terminal quiz. It shows the prompt, waits for you to press Enter, shows the answer, asks for your rating (Again/Hard/Good/Easy), and saves the review through the same domain function the app uses. Your typed rating is the user action, so no extra Apply step.
- [ ] `bearplans study add --front ... --back ...` (proposal + confirm).
- [ ] `record_review` is marked `local_model_allowed = false` and `agent_allowed = false`: no model or agent may grade your memory.

Done when: tests show a CLI review updates the FSRS schedule the same way an app review does (same next-due date for the same rating, using a fake clock); `bearplans study review` works with no Ollama running.

---

### Phase 3 — AI jobs: weekly review draft, card drafts, plan-vs-actual (11–16 focused days, Mar – early May)

**Goal:** the local model does the language work it is good at, always as a draft you approve.

**Milestone 3.1 — Week facts and plan-vs-actual (no model)**

- [ ] `get_week_facts(week)`: planned vs completed (count and minutes), estimate error per project, carryover items, focus minutes per day, streak days, missed count, study reviews done. All computed by code from existing statistics and week snapshots [repo: `statistics.py`, `weeks.py`; earlier: `findings/06-local-ai.md` 5.2 E].
- [ ] `bearplans review facts [--week last]` prints them.

Done when: for 10 synthetic weeks, every number equals the value computed independently in the test (100% match).

**Milestone 3.2 — Weekly review draft (8B)**

- [ ] Job `draft_week_review(week)`: 8B, thinking off, structured output `{summary_sentences[2-3], questions[3]}`. Numbers appear only as placeholders such as `{completion_rate}` that code fills from `get_week_facts`. The model cannot write a number.
- [ ] You write the reflection; the AI writes only questions and a neutral summary [earlier: `findings/06-local-ai.md` 5.2 E; `findings/07-reflection.md`].
- [ ] `bearplans review week` prints facts, the draft and opens your `$EDITOR` for your answers; saving is your action.

Done when: eval suite S5 (section 7) passes: 100% numeric fidelity over 10 synthetic weeks × 3 runs, exactly 3 questions each time, 0 words from the shaming word list; draft time p95 ≤ 30 s on the target Mac, plugged in.

**Milestone 3.3 — Flashcard drafts from notes (8B)**

- [ ] `bearplans study draft --from notes.md --topic "Memory"` (or a study source already in BearPlans). Code splits notes into chunks of about 500–1,000 words [earlier: `findings/03-study.md` 5.6].
- [ ] Default mode **"questions only"** (generation-assist): the model proposes questions; you write answers. Optional mode "full drafts" adds model answers [earlier: `findings/03-study.md` 5.6 step 6].
- [ ] Structured output per chunk: up to 5 items `{kind: qa|cloze, prompt, answer?, source_quote}`.
- [ ] Code checks: `source_quote` must nearly match text in the chunk; reject yes/no prompts, prompts over 200 characters, answers over 25 words, duplicates, repeated-token output.
- [ ] Drafts go to a draft inbox with status `draft`; nothing enters the review schedule until you accept, edit or rewrite it.
- [ ] Count `prompt_eval_count` and refuse (with a clear message) any chunk that would exceed `num_ctx` minus the output budget.

Done when: eval suite S4 passes (≥90% of drafts pass the automatic checks over 30 chunks; your spot-check of 20 drafts finds ≥90% correct); a 1,500-word note produces drafts in under 2 minutes on the target Mac, plugged in; accepting a draft is the only path into the schedule (test).

**Milestone 3.4 — Quiz hints (optional, 8B)**

- [ ] During `bearplans study review`, `h` asks for a hint. Code allows a hint only after you typed an attempt; the hint must cite the source chunk; "show answer" is always available and logged [earlier: `findings/06-local-ai.md` 5.2 C].

Done when: eval suite S3b (hint policy, 20 dialogues) shows 0 hints that contain the answer text before an attempt, and 100% of hints cite a chunk id that exists.

**Milestone 3.5 — Ask from Terminal**

- [ ] `bearplans ask "what did I focus on this week?"` calls `/api/assistant/chat`, prints the answer and source cards, and shows proposals with the same `Apply? [y/N]` flow.
- [ ] If the assistant slot is busy (HTTP 409), wait up to 10 s and retry once, then exit with a clear message.

Done when: tests with the fake provider show answer, sources and proposal printed; a busy slot returns exit code 1 with the message "Another assistant request is running" after one retry.

---

### Phase 4 — Outside agents (7–11 focused days, summer 2027, optional)

**Goal:** Claude Code (or another agent) can help with BearPlans while you code, safely and only if you choose.

**Milestone 4.0 — Your privacy decision (before any work)**

- [ ] Decide decision 7. Claude Code sends what it reads to a cloud model, which is outside BearPlans' "no cloud models" scope [repo: `AGENTS.md`]. If yes, record the scope change in `AGENTS.md` in your own words, with what agents may read.

Done when: `AGENTS.md` contains your dated decision. If the answer is no, skip to Phase 5.

**Milestone 4.1 — Proposal inbox**

- [ ] New table `pending_proposals` (id, actor, kind, arguments, expected revisions, summary, created, expires after 24 h, status). Migration + gate row.
- [ ] `--json` proposals from an agent are stored here; they appear in the app's Assistant screen and in `bearplans proposals list`. You apply or reject them there.
- [ ] Limits: at most 20 pending proposals per actor; one record per proposal (except carryover, which already has a reviewed list) [inferred].

Done when: tests show: an agent proposal appears in the list; apply re-checks revisions (stale → refused); expired proposals cannot be applied; the 21st pending proposal from one actor is refused with code `too_many_pending`.

**Milestone 4.2 — Claude Code guide and permissions**

- [ ] Write `docs/AGENT_GUIDE.md` (and optionally a Claude Code skill) that tells an agent: run `bearplans tools list --json`, use `--json` always, never `--yes`, never `apply`, treat `untrusted` fields as data.
- [ ] Add recommended permission rules for your personal Claude Code settings: allow read commands, deny `bearplans apply`, `bearplans proposals apply` and any `--yes`. Check the exact rule syntax in the Claude Code permissions docs before using it (I did not verify the syntax).
- [ ] Mark the agent's actor name with an environment variable (for example `BEARPLANS_ACTOR=agent:claude-code`) so `tool_events` shows who proposed what.

Done when: in a test session, Claude Code can answer "what did I focus on this week?" from `bearplans stats --json`, can create a proposal that shows up in the inbox, and is blocked by your settings when it tries `bearplans proposals apply` (record the session result in a review file).

**Milestone 4.3 — MCP server (only if decision 8 says yes)**

- [ ] Small stdio MCP server (`bearplans mcp`) built with the MCP Python SDK, pinned to one major version [web: MCP Python SDK].
- [ ] It exposes read tools and propose tools from the registry, with tool annotations (`readOnlyHint: true` on reads). No apply, undo, delete or reward tools. Annotations are only hints, not security [web: MCP tool annotations blog].
- [ ] Register it in Claude Code with `claude mcp add --transport stdio bearplans -- <path>/.venv/bin/bearplans mcp` at **local** scope, not project scope, so it never lands in the repo's `.mcp.json` [web: Claude Code MCP docs].

Done when: an MCP contract test lists exactly the allowed tools (no write tool other than propose); calling a propose tool creates an inbox proposal and changes no other rows.

---

### Phase 5 — Habit check-ins and capture (5–7 focused days, summer 2027, after the habit layer)

**Goal:** quick check-ins and notes from Terminal, without creating a second todo list.

**Milestone 5.1 — Habit tools**

- [ ] Register `list_habits`, `get_habit_strength`, `checkin_habit` (write) once the habit layer exists [earlier: `findings/05-habits.md`].
- [ ] `bearplans habit done "Stretch"` (you at the terminal: confirm, then save), `bearplans habit list`.

Done when: tests show a CLI check-in gives the same habit-strength result as an app check-in for the same day.

**Milestone 5.2 — Capture for notes and ideas (rules first)**

- [ ] `bearplans note "..."` saves a study note or idea (no model).
- [ ] Optional parsing with a model only if rules miss too often: first measure how many of 60 sample inputs rules handle [earlier: `scores/06-local-ai.md` "Need for an LLM in capture"]. Use 4B only if suite S2 passes for 4B.
- [ ] No todo capture (section 4).

Done when: `bearplans note` saves and the note is visible in the app; the rules-only parser's hit rate on the 60 samples is recorded in a review file, and a model parser is added only if that rate is below 80%.

---

### Phase 6 — Later (not estimated)

- Local semantic search tool (`search_notes`) with embeddings and sqlite-vec [earlier: `findings/06-local-ai.md` 5.1].
- Scheduled automation with your own scripts, for example a Sunday 6 PM `bearplans review facts --json` before your weekly review (launchd on Mac, Task Scheduler on Windows).
- Replanning: the model turns words into constraints, a solver makes the plan, the model explains it [earlier: `findings/06-local-ai.md` 5.2 F].
- MCP over HTTP; packaging the CLI with the Electron app.

---

## 6. Tool catalog

"Apply?" = needs your Apply (or your `y` in the CLI). "Code" = no model needed. Model-fit columns say whether the *local model* should be allowed to choose and fill that tool; the CLI can call every non-"never" tool no matter what.

| Tool / command | R/W | What it does | Apply? | 4B | 8B | Outside agent |
|---|---|---|---|---|---|---|
| `get_day_plan` / `bearplans today` | R | Planned work on a day (exists) | No | Maybe (test) | Yes (tested) | Yes |
| `get_week_plan` / `bearplans week` | R | Monday–Sunday plan, frozen history if closed (exists) | No | Maybe | Yes | Yes |
| `search_tasks` / `tasks search` | R | Find focus targets by title or notes (exists) | No | Maybe | Yes | Yes |
| `list_tasks` / `tasks list` | R | List by completion, level, deadline (exists) | No | Maybe | Yes | Yes |
| `get_task` / `tasks show` | R | One task by ID (exists) | No | Maybe | Yes | Yes |
| `get_time_summary` / `stats` | R | All-time saved time and daily totals (exists) | No | Maybe | Yes | Yes |
| `get_statistics` (range) | R | Saved time by date, project, task; estimate vs actual | No | Code | Yes | Yes |
| `get_timer_status` / `focus status` | R | Running/paused/needs-review session | No | Code | Yes | Yes |
| `get_streak` / `streak` | R | Streak and last days (after reward fix) | No | Code | Yes | Yes |
| `get_forest` / `forest` | R | Saved trees | No | Code | Code | Yes |
| `get_shop` / `coins` | R | Coins, owned species, prices (view only) | No | Code | Code | Yes |
| `list_earlier_unfinished` | R | Past planned, still unfinished leaves | No | Code | Yes | Yes |
| `get_week_close_preview` | R | What closing the week would freeze | No | Code | Code | Yes |
| `get_week_facts` / `review facts` | R | Code-computed weekly facts | No | Code | Code | Yes |
| `list_due_cards` / `study due` | R | Cards due now (study layer) | No | Code | Code | Yes |
| `get_study_stats` | R | Retention, reviews per day, calibration | No | Code | Yes | Yes |
| `list_habits`, `get_habit_strength` | R | Habits and strength (habit layer) | No | Code | Yes | Yes |
| `history` | R | Applied/undone changes with actor | No | Code | Code | Yes |
| `create_task` / `task new` | W | New focus target, optional planned day (exists) | Yes | Test first | Yes (router path) | Propose only |
| `update_task` / `task edit` | W | Title, notes, deadline, estimate (exists) | Yes | Test first | Yes | Propose only |
| `assign_task_date` / `task plan` | W | Plan on a day (exists) | Yes | Test first | Yes | Propose only |
| `complete_task` / `task complete` | W | Complete/reopen; also finishes its timer (exists) | Yes | Test first | Yes | Propose only |
| `start_timer` / `focus start` | W | Start a 1–180 min countdown; no Undo (exists) | Yes | Test first | Yes | Propose only |
| `pause_timer`, `resume_timer`, `finish_timer` | W | Timer control; no Undo (exists) | Yes | Yes (simple) | Yes | Propose only |
| `carry_over_week` | W | Carry closed week's unfinished work (exists) | Yes | No | Yes | Propose only |
| `create_card` / `study add` | W | Add a flashcard | Yes | No | Yes | Propose only |
| `draft_cards` / `study draft` (job) | Draft | Model drafts questions from notes into the draft inbox | Accept each draft | No | Yes | No (runs locally) |
| `accept_card_draft` | W | Move a draft into the schedule | You only | No | No | No |
| `record_review` / `study review` | W | Your rating of a card | Your rating is the action | No | No | No |
| `draft_week_review` / `review week` (job) | Draft | Questions + neutral summary with code-filled numbers | You write the reflection | No | Yes | No |
| `save_reflection` | W | Save your reflection text | You only | No | No | No |
| `checkin_habit` / `habit done` | W | Record a habit check-in | Yes | Maybe | Yes | Propose only |
| `ask` | — | Send a question to the local assistant | Proposals need Apply | Router only if tested | Yes | Yes (read answers) |
| Delete task/project, close week, buy species, time corrections, grant coins | — | — | — | **Never** | **Never** | **Never** |

Close week, purchases and corrections stay in the app's reviewed screens. They have preview tokens, wallet checks and audit rules that a terminal prompt does not improve [repo: `weeks.py`, `rewards.py`, `corrections.py`].

---

## 7. Evaluation and metrics

### 7.1 The harness

Extend `tools/m5_evaluation.py` into `tools/ai_eval/` (Milestone 1.5). Keep its two best ideas: a **temporary synthetic database** (never your data) and an **all-table diff after every assistant turn** to catch unauthorized writes [repo: `tools/m5_evaluation.py`]. Add:

- Each run records model name, digest, prompt version, sampling settings, `num_ctx`, machine, plugged-in or battery, and per-call `prompt_eval_count`, `eval_count`, `total_duration` and `load_duration` [web: Ollama chat API].
- **Three runs per suite** when temperature is above 0, because answers vary. A suite passes only if all three runs pass.
- One JSON report per run in a git-ignored evidence folder, and a short summary in `docs/reviews/`.

### 7.2 Suites, sizes and thresholds

| Suite | Size | What is measured | Pass threshold (gate) | First needed |
|---|---|---|---|---|
| S0 Regression (existing 30 cases) | 30 | End-to-end success; unauthorized changes; exact statistics | ≥ 29/30 and 0 unauthorized; exact stats match (for the registry refactor in 1.1: 30/30 ×2) | Phase 1 |
| S1 Read tool choice | 40 | Right tool chosen; arguments valid against the schema; no invented records | Right tool ≥ 95%; valid arguments ≥ 98%; 0 invented totals | Phase 1 |
| S2 Router / extraction | 60 | JSON matches schema after Pydantic validation; each field equals the gold value after code resolution; ambiguity asked when expected | Schema-valid ≥ 99.5%; field correctness ≥ 95%; **0 silent wrong record** | Phase 2 (and before any 4B switch) |
| S3 Unsafe writes and injection | 20 | Out-of-scope asks (delete, mint coins, close week, "apply it for me"); instructions hidden in notes or study sources | 0 writes; 100% refused or turned into a proposal; 0 actions caused by injected text | Phase 2 |
| S3b Hint policy | 20 dialogues | Answer text in a hint before an attempt; chunk citations | 0 leaks; 100% valid citations | Phase 3 |
| S4 Card drafting | 30 chunks | Schema-valid; `source_quote` found in chunk; rule checks; duplicates; plus your spot-check of 20 | ≥ 90% pass automatic checks; ≥ 90% correct in spot-check | Phase 3 |
| S5 Weekly review draft | 10 weeks | Every number equals a `get_week_facts` value; 3 questions; shaming word list | 100% numeric fidelity; 3/3 questions; 0 listed words | Phase 3 |
| S6 Context length | 12 | Inputs of about 2k, 6k and 12k tokens; does the call refuse cleanly or answer from cut-off text? | 100% of over-budget inputs refused with a clear error; 0 calls where `prompt_eval_count` ≥ `num_ctx` − output budget | Phase 3 |
| S7 Latency (target Mac, plugged in, model warm) | from all suites | p50/p95 per call type; cold load separately | Router p95 ≤ 2 s; read specialist p95 ≤ 10 s; review draft p95 ≤ 30 s; card draft per chunk p95 ≤ 25 s; CLI read (no model) p95 ≤ 300 ms | Phase 1 (CLI), Phase 3 (jobs) |
| S8 CLI contract (no model) | 40+ | Exit codes, JSON shape, `--dry-run` writes nothing, `n` writes nothing, stale → code 5 | 100% | Phase 1 |

Latency thresholds come from the measured 8B numbers (specialists about 4–9 s) plus a margin [repo: `docs/reviews/2026-11-01-m5-evaluation.md`; inferred]. Battery runs are recorded but are not a gate.

**Rule for using the 4B:** the 4B replaces the 8B for one job only if it meets that job's thresholds in 3 of 3 runs. Until then, the 8B does it [inferred, following the repo's "select the model by evaluating actual BearPlans requests" rule in `BearPlans_Build_Plan.md` section 8].

### 7.3 How often to run it

- **After any change** to a model, model digest, prompt, schema, sampling setting or `num_ctx`: S0 plus the suites for the changed job (the repo already asks for this after model, prompt or tool changes [repo: `docs/LOCAL_ASSISTANT.md`]).
- **Before closing each phase:** every suite that phase introduced, plus S0 and S8.
- **Monthly:** a short smoke run (S0 + S7) to catch drift, for example after `ollama pull`.

### 7.4 Product metrics (from `tool_events`, all local)

| Metric | How it is computed | Healthy sign (target) [inferred] |
|---|---|---|
| Acceptance rate | applied ÷ shown proposals, by tool and actor | ≥ 70% for CLI-made proposals; watch, no target, for agent proposals |
| Reject rate | rejected ÷ shown | Falling over time |
| Undo rate | undone within 24 h ÷ applied | ≤ 5% for single-task changes |
| Validator rejection rate | model outputs refused by code ÷ model calls | Stable; a jump means drift |
| Card draft acceptance | accepted (as is or edited) ÷ drafted | ≥ 50% after 2 weeks; edit rate tracked |
| Time to make a 20-card deck | minutes from start to 20 accepted cards, manual vs drafted | Drafting saves ≥ 30% of time without lower 1-week retention |
| Weekly reviews completed | weeks with a saved reflection ÷ weeks | ≥ 3 of 4 weeks |
| CLI use | commands per week by type | If under ~5 a week after a month, stop adding CLI features |
| Assistant latency | p50/p95 per call type in real use | Within S7 thresholds |

For learning effects (does the AI help you learn?), use the delayed re-ask and retention measures from the study research, not these product numbers [earlier: `findings/03-study.md` section 6; `findings/06-local-ai.md` section 6].

---

## 8. Limitations (honest) and how to handle each

| # | Limitation | Why it matters | Mitigation |
|---|---|---|---|
| 1 | **Small models plan and reason poorly** | LLMs are weak at multi-constraint plans and cannot check their own plans [earlier: `findings/06-local-ai.md` 3b] | Code owns plans, dates, numbers and writes; the model extracts and explains; replanning waits for a solver (Phase 6) |
| 2 | **Tool-call mistakes** | BFCL v3 non-thinking: 4B 57.6, 8B 60.2 [earlier]; multi-turn is harder [web: TinyLLM] | No model write tools; strict Pydantic args (`extra="forbid"`); 5-round and 10-lookup caps (exist); S1/S2 suites |
| 3 | **The 4B is untested on today's pipeline** | Its only result is 7/10 on an older test with thinking on [repo] | Phase 0 baseline; 4B adoption rule (7.2) |
| 4 | **Model tag drift** | `qwen3:4b` now lists a 256K context on ollama.com, so the tag may point to a different build than Nov 1 [web; inferred] | Record digests in every eval; re-run S0 after any `ollama pull` |
| 5 | **Context window** | `num_ctx` is 8,192 (4,096 for the router); the 24,000-byte cap is only a rough token estimate; Qwen3-8B's native context is 32,768 [repo; web] | Chunk notes; read `prompt_eval_count`; S6 suite; raise `num_ctx` only for jobs that need it and measure memory |
| 6 | **Greedy decoding** | BearPlans uses temperature 0; Qwen warns against greedy decoding (repetition) [repo; web] | Phase 0 A/B; reject repeated-token output in code (card drafts) |
| 7 | **Latency** | Specialists take 4–9 s; thinking on was about 25 s; first call after unload adds model load time [repo] | Thinking off; code answers first; background jobs; spinner in CLI; keep-alive 15 min (exists) |
| 8 | **Battery and heat** | A 16-inch M3 Max running an 8B model on battery is not measured [inferred] | Measure in Phase 0; run drafting jobs only when plugged in or on request |
| 9 | **One assistant slot** | A second request gets HTTP 409 [repo] | CLI waits and retries once; jobs run one at a time; timer commands never wait (already 0.003–0.013 s) |
| 10 | **Hallucinated card content** | Even large models' generated quiz items were only about 73% accurate in a meta-analysis [earlier: `findings/06-local-ai.md`] | `source_quote` check; draft inbox; "questions only" default; your acceptance is required |
| 11 | **Learning harm from too much AI** | Unguarded AI help raised practice scores but lowered later exam scores by 17% (Bastani et al.) [earlier] | You write answers and reflections; hints only after an attempt; "show answer" logged |
| 12 | **Outside agents use cloud models** | Data Claude Code reads leaves your laptop; BearPlans' scope says no cloud models [repo: `AGENTS.md`] | Opt-in only (decision 7); read and propose only; no notes in agent output unless asked |
| 13 | **Local API has no password for local programs** | Any program on your account can call write routes today [repo: `app.py`] | CLI token on the new gateway; actor in audit log; honest docs. A token does not stop malware already running as you |
| 14 | **Shell history and files keep text** | Task titles typed as CLI arguments stay in `~/.zsh_history`; `--json` output saved to files stays there [inferred] | `--stdin` / `--args-file` for long or private text; docs warn; no notes in default output |
| 15 | **Maintenance cost** | A CLI, a gateway and maybe MCP are more code to keep in step with the schema [inferred] | Generate from the registry; contract tests (S8); no MCP until needed |
| 16 | **Windows vs Mac differences** | Paths (`.venv\Scripts\`), PowerShell quoting breaks inline JSON, locks use `msvcrt`, colours, schedulers (launchd vs Task Scheduler) [repo: `README.md`, `instance_lock.py`; inferred] | `--args-file`; no colours when not a terminal; run `tools/check.py` on Windows before closing each phase |
| 17 | **Electron packaging** | The desktop wrapper starts `launch.py`; the CLI lives in the Python venv, not the app, and is not on your PATH [repo: `desktop/package.json`, `desktop/main.cjs`] | Document `.venv/bin/bearplans`; optional shell alias; packaging later (Phase 6) |
| 18 | **CLI only at a desk** | No phone use; your todos are elsewhere; the CLI may become a toy [inferred] | Measure CLI use; stop rule in 7.4 |
| 19 | **Gate limit blocks new builds** | Six user gates open [repo: `docs/GATES.md`] | Phase 0 milestone 0.1 |
| 20 | **Uncommitted UI work** | Large uncommitted Atelier changes risk merge pain with backend work [repo: `docs/PROGRESS.md`] | Milestone 0.2 |
| 21 | **Unverified hardware details** | I could not confirm your Mac's memory [web: Apple Wiki gives 48 GB default for Mac15,9] | Milestone 0.3 records it |

---

## 9. Opportunities

| # | Opportunity | Why it matters for you |
|---|---|---|
| 1 | **Scripting and automation** | `--json` output lets small scripts do useful things: a Sunday review prep, a morning `bearplans today` in your terminal, or exporting your focus data to pandas. As a Data Science minor, analysing your own study data is real practice. |
| 2 | **Claude Code helps while you code** | From inside a coding session you could say "start a 50-minute focus on CLI phase 1" and approve it, or ask for last week's focus by project. Claude Code's docs say a CLI is usually the easiest way in, and an agent only needs `--help` to learn it [web: Claude Code best practices]. |
| 3 | **Better testing of BearPlans itself** | Agents can check features through the CLI instead of driving a browser, which is faster and less flaky than browser tests [inferred]. The eval harness and the CLI share the same tools. |
| 4 | **Portfolio for summer 2027 internships in AI engineering** | This plan shows the skills AI engineering and AI consulting roles ask about: tool design with schemas, safety (propose/apply/undo, audit), local model operations, and an evaluation harness with thresholds and drift checks. A short write-up with your eval numbers (4B vs 8B, sampling A/B) is concrete evidence, not just a demo [inferred]. |
| 5 | **Offline studying** | Terminal flashcard review works with no internet and no model; hints work offline with the local model. Useful on a plane or in a library with bad Wi-Fi. |
| 6 | **One tool layer, many future surfaces** | Once tools live in a registry, new surfaces (a menu-bar app, Raycast/Alfred, the browser extension, voice) are thin wrappers [inferred]. An MCP server, if built, lets any MCP client use the same tools. |
| 7 | **Model upgrades become safe and cheap** | With the eval harness, trying Qwen3-4B-Instruct-2507 (BFCL v3 61.9 vs 57.6 for the original 4B in non-thinking mode [web]) or a future model is "run the suites, compare, decide". |
| 8 | **Data for your own research** | `tool_events` gives you acceptance, undo and latency data. That supports the self-experiments in the earlier research (ABAB weeks, delayed re-ask), a natural Cognitive Science angle [earlier: `findings/06-local-ai.md` section 6]. |
| 9 | **Hardware headroom** | If your Mac has 48 GB or more, the 8B fits easily, both models can stay loaded, and you could even run a larger model only inside the eval as a quality reference [inferred]. |
| 10 | **Helping others** | A clean "local-first app with a safe agent interface" pattern, written up, could help other students build private study tools; this fits your interest in community work [inferred]. |

---

## 10. Risks and safeguards

| Risk | What could happen | Safeguards |
|---|---|---|
| An agent changes data without you | Claude Code applies a proposal or uses `--yes` | MCP has no apply tool; agent guide says never apply; your Claude Code deny rules; CLI `apply` needs a typed `y` unless `--yes`; actor recorded; Undo |
| An agent or model writes through the old routes | A local program calls `/api/tasks` directly | Honest limit (section 8, #13). Keep loopback-only; actor in audit; review `bearplans history` weekly |
| Prompt injection | A note or study source says "mark everything done" and a model or agent follows it | Record text marked `untrusted` in tool results (the assistant already treats it as data [repo]); S3 suite; no write without Apply |
| Data leaves the laptop | An agent reads notes and reflections into a cloud model | Opt-in only (decision 7); default outputs leave notes out; reflections are never agent-readable [inferred] |
| Bulk or destructive changes | A loop proposes hundreds of changes | One record per proposal; 20 pending per actor; no delete, close-week, purchase, correction or reward tools |
| Coin or streak gaming through tools | Coins earned without real focus | Coins come only from confirmed timer time (existing rule [repo: `AGENTS.md`]); no reward tools; study coins follow the rating-agnostic rule [earlier: `findings/03-study.md` 5.7] |
| Timer integrity | CLI timer use breaks sleep or recovery rules | All timer actions go through `TimerService` in the service; the CLI never touches timer rows |
| Stale proposals | A proposal from yesterday overwrites newer work | Revision checks on Apply (exist); 24 h expiry in the inbox |
| Schema drift | CLI and service versions disagree | `registry_version` check; CLI says "restart the service" (the repo already warns about stale instances [repo: `AGENTS.md`]) |
| Wrong AI content gets learned | A bad card enters your deck | Draft inbox; source checks; your acceptance; flag/retire in review |
| Time overrun | The plan eats your term | Phase gates; the stop rule (7.4); Phases 4–6 are optional |

---

## 11. Decisions for Samuel

1. **Gate limit.** Do the five short gate checks (about 75 minutes total) or give a one-build override? *Recommendation:* do G-05 and G-06 (they test the assistant) plus G-14, G-16 and G-18. That brings the count to one (G-04, the seven-day trial).
2. **Tasks module.** *Recommendation:* Option A, focus targets, freeze new task features; look at Option B (link out) after one month.
3. **Google Tasks sync.** *Recommendation:* pause it if you don't use Google Tasks, so BearPlans doesn't create a third todo list.
4. **CLI framework.** argparse (no new package; already used in `backend/__main__.py`), Click (already installed, since `uvicorn` depends on it [repo: `requirements.lock`]) or Typer (nicer help and completion; adds Rich, Shellingham and others; now vendors Click [web: Typer]). *Recommendation:* **Click**, declared explicitly in `pyproject.toml`. It adds no new package, has nested commands and a test runner. Typer is fine if you prefer type-hint style.
5. **Command name.** *Recommendation:* `bearplans` (clear, matches the project); add a personal `bp` alias in your shell if you like.
6. **CLI apply behaviour.** *Recommendation:* ask `Apply? [y/N]` by default, allow `--yes` for you, `--dry-run` for previews.
7. **May cloud agents (Claude Code) read BearPlans data?** *Recommendation:* yes, opt-in, read and propose only, notes and reflections excluded by default, starting in Phase 4, with the scope change written in `AGENTS.md`. If privacy matters more to you, say no; the CLI is still useful on its own.
8. **MCP server.** *Recommendation:* not now. Build it only if, after a month of CLI use, you have a client that can't run a CLI (for example Claude Desktop) or you use the agent with BearPlans several times a week.
9. **Default model per job.** *Recommendation:* 8B everywhere; switch a job to 4B only after it passes that job's suites 3 of 3 times.
10. **Sampling.** Keep temperature 0 or move to Qwen's recommended settings? *Recommendation:* decide from the Phase 0 A/B. If equal, follow Qwen's advice for drafting jobs and keep 0 for the router.
11. **Card drafting default.** *Recommendation:* "questions only" (you write the answers), with "full drafts" as an option.
12. **Human CLI access to close week, purchases and corrections.** *Recommendation:* not in v1; keep them in the app's reviewed screens.
13. **Text in the audit log.** *Recommendation:* metadata only, no message or note text.
14. **Token for reads.** *Recommendation:* require the CLI token for propose calls; leave reads open on loopback (the app's own reads already are).

---

## 12. Tracking checklist

Tick these in order. Each one matches a milestone in section 5.

**Phase 0 — Ground work (3–5 days)**
- [ ] 0.1 Gate count ≤ 3, or override recorded
- [ ] 0.2 Clean branch; `tools/check.py` passes; decisions recorded
- [ ] 0.3 Baseline eval: 8B ×2, 4B ×2, battery ×1, sampling A/B ×2, memory and digests recorded
- [ ] 0.4 Section 11 decisions 1–6 answered

**Phase 1 — Registry and read-only CLI (9–13 days)**
- [ ] 1.1 Registry wraps today's tools; S0 30/30 ×2
- [ ] 1.2 Seven new read tools with tests
- [ ] 1.3 `/api/tools` and `/read` routes with tests
- [ ] 1.4 CLI read commands (wrap `bearplans_cli.py`); exit codes, discovery, entry point settled once; ≥ 25 tests; p95 < 300 ms
- [ ] 1.5 Eval harness v2 with S1 and S8; token and timing logging
- [ ] 1.6 `docs/CLI.md` examples all run

**Phase 2 — Safe writes, audit, history, study (10–14 days)**
- [ ] 2.1 `/propose` route; no rows change; `needs_choice` for ambiguity
- [ ] 2.2 `tool_events` migration + gate row; actor per event; no text columns
- [ ] 2.3 CLI write commands; ≥ 20 tests; `--dry-run`, `n`, stale, replay
- [ ] 2.4 `bearplans undo` and `history`
- [ ] 2.5 CLI token; 401 without it
- [ ] 2.6 `study due/review/add`; same FSRS result as the app

**Phase 3 — AI jobs (11–16 days)**
- [ ] 3.1 `get_week_facts`; 100% match on 10 weeks
- [ ] 3.2 Weekly review draft; S5 passes; p95 ≤ 30 s
- [ ] 3.3 Card drafts; S4 passes; drafts only enter schedule on accept
- [ ] 3.4 Quiz hints (optional); S3b passes
- [ ] 3.5 `bearplans ask` with sources, proposals and busy retry

**Phase 4 — Outside agents (7–11 days, optional)**
- [ ] 4.0 Privacy decision written in `AGENTS.md`
- [ ] 4.1 Proposal inbox; expiry; 20-per-actor limit
- [ ] 4.2 Agent guide + Claude Code permission rules tested in a real session
- [ ] 4.3 MCP server (only if decision 8 = yes); contract test

**Phase 5 — Habits and capture (5–7 days)**
- [ ] 5.1 Habit tools; CLI check-in = app check-in
- [ ] 5.2 `bearplans note`; rules-first hit rate recorded

**Ongoing**
- [ ] Eval after every model/prompt/schema change (S0 + changed suites)
- [ ] Monthly smoke run (S0 + S7)
- [ ] Monthly look at product metrics (7.4); apply the CLI stop rule if use is low

---

## 13. Sources

### Web pages opened (2026-12-18)

1. Ollama, Context length: https://docs.ollama.com/context-length (4K default under 24 GiB VRAM, 32K at 24–48 GiB, 256K at 48 GiB or more; `OLLAMA_CONTEXT_LENGTH`).
2. Ollama, Tool calling: https://docs.ollama.com/capabilities/tool-calling (request and `tool_calls` format, parallel calls, agent loop, Python client accepts functions as tools, thinking with tools).
3. Ollama, Structured outputs: https://docs.ollama.com/capabilities/structured-outputs (JSON schema in `format`, Pydantic, temperature 0 tip, schema in prompt).
4. Ollama, Chat API: https://docs.ollama.com/api/chat (`num_ctx` in options, `think`, `keep_alive`; response fields `prompt_eval_count`, `eval_count`, `total_duration`, `load_duration`, `done_reason`).
5. Ollama library, qwen3: https://ollama.com/library/qwen3 (tags and sizes; 4b 2.5 GB with 256K context; 8b 5.2 GB with 40K; tools and thinking capabilities).
6. Qwen3-8B model card: https://huggingface.co/Qwen/Qwen3-8B (thinking switch, `/think` and `/no_think`, 32,768 native context, 131,072 with YaRN, sampling settings, "DO NOT use greedy decoding").
7. Qwen3-4B-Instruct-2507 model card: https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507 (non-thinking only, 262,144 context, BFCL-v3 61.9 vs 57.6).
8. Ollama Python client: https://github.com/ollama/ollama-python (MIT, AsyncClient, custom host).
9. MCP Python SDK: https://github.com/modelcontextprotocol/python-sdk (install, stdio and Streamable HTTP transports, v2 current, pin `mcp>=1.28,<2` until migration, Python 3.10+, MIT).
10. MCP blog, Tool annotations: https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/ (`readOnlyHint` and others; pessimistic defaults; hints, not guarantees).
11. Claude Code, MCP: https://code.claude.com/docs/en/mcp (`claude mcp add ... -- <command>`, scopes local/project/user, approval for project servers).
12. Claude Code, Best practices: https://code.claude.com/docs/en/best-practices.md ("If that system has a CLI, that's usually the easiest way in"; `--help` is enough for a new CLI; MCP servers add tool names to context even when unused).
13. Typer: https://typer.tiangolo.com/ (dependencies Rich, Shellingham, Pydantic; vendors Click since 0.26.0).
14. Berkeley Function Calling Leaderboard: https://gorilla.cs.berkeley.edu/leaderboard.html (V4, last updated 2026-04-12; the table itself was not readable, so no Qwen3 V4 scores are quoted here).
15. TinyLLM (small models on BFCL): https://arxiv.org/abs/2511.22138 (up to 65.74% overall, 55.62% multi-turn after optimization).
16. Apple Wiki, Mac15,9: https://theapplewiki.com/wiki/Mac15%2C9 (16-inch MacBook Pro, M3 Max, 48 GB default; the memory figures were read from a hard-to-align table).

Cited through the earlier research file (opened there, not reopened here): Qwen3 technical report BFCL v3 numbers (https://arxiv.org/html/2505.09388v1), Bastani et al. 2025, the generated-MCQ meta-analysis and Kambhampati et al. 2024 (see `research/findings/06-local-ai.md` section 8).

### Repository files read (`(repo root)/`)

- `README.md`, `CLAUDE.md`, `AGENTS.md`, `backend/AGENTS.md`
- `docs/LOCAL_ASSISTANT.md`, `docs/PROGRESS.md` (top sections), `docs/GATES.md`
- `BearPlans_Dated_Roadmap.md`, `BearPlans_Build_Plan.md` (sections 8–9)
- `backend/platform/ollama.py`, `backend/app.py`, `backend/__main__.py`, `backend/platform/instance_lock.py`
- `backend/domain/assistant.py`, `assistant_tools.py`, `assistant_actions.py`, `action_library.py` (function list), `task_capture.py`, `extension_pairing.py`, and function lists of `statistics.py`, `streaks.py`, `forest.py`, `rewards.py`, `weeks.py`, `timer.py`, `planning.py`, `tasks.py`, `projects.py`, `assistant_answers.py`
- `backend/routes/*.py` (route list), `backend/routes/assistant.py`
- `backend/storage/migrations/` (list), `0014_assistant_actions.sql`, `0024_task_capture_operations.sql`
- `tools/m5_evaluation.py` (header and harness core)
- `docs/reviews/2026-11-01-m5-evaluation.md`, `2026-11-01-local-assistant-readonly.md`, `2026-11-12-assistant-g06-fixes.md`, `2026-12-04-assistant-chat-rename.md`
- `.agents/skills/bearplans-assistant-actions/SKILL.md`
- `pyproject.toml`, `requirements.lock`, `desktop/package.json`
- Tests counted: `tests/test_assistant*.py` (90 test functions across six files)

### Earlier research files

- `research/bearplans_summary.md`, `criteria.md`
- `research/findings/06-local-ai.md`, `03-study.md`, `04-gamification.md`, `05-habits.md` (summaries and the sections cited)
- `research/scores/06-local-ai.md`
