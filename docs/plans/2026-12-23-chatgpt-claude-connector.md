# ChatGPT and Claude Connector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let ChatGPT and Claude on this Mac send BearPlans a project and tasks, which the user reviews and adds in the Inbox.

**Architecture:** A standalone stdio script, started by the AI app, calls two token-protected routes on the running local service. The service keeps a waiting list; only same-origin page routes turn it into a project and tasks, through the existing transaction helpers.

**Tech Stack:** Python 3.12+ standard library (connector), FastAPI/Pydantic/SQLite (service), React/TypeScript (page). No new packages.

**Spec:** [approved design](../superpowers/specs/2026-12-23-chatgpt-claude-connector-design.md)

**Status:** approved to build on December 23, in the main folder without commits (the user commits).

## Global constraints

- One project and 1–50 tasks per list; at most 20 waiting lists; waiting lists do not expire.
- Task fields: title, notes, deadline, estimate_minutes, planned_date. No subtasks, edits or deletes.
- The connector reads only project names and today's date, and can never Add, Dismiss or Undo.
- Same list while waiting returns the waiting one; within 10 minutes of Add it answers "already added".
- One bad task refuses the whole list, naming the task. Add and Undo are all or nothing.
- The token is in its own owner-only file and never appears in a response, log or setup text.
- Tests use disposable data and secrets. The real data folder and installed app are not touched.
- The user commits: each task ends by staging only its own files. `AGENTS.md`, `backend/app.py` and
  `frontend/src/api.ts` may hold other unfinished work, so check the diff before staging.

## Review focus

1. A title containing instructions or HTML shows as plain text (Task 5).
2. A deadline that passes while the list waits refuses Add, saves nothing, and lets the user untick that task (Tasks 1, 5).
3. A project with the same name is created while the list waits: Add uses it instead of making a second (Task 1).
4. BearPlans restarts on another port: the running connector finds it on the next call (Task 3).
5. Add is pressed twice, or its answer is lost: one set of tasks (Tasks 1, 5).

### Task 0: Connection test (throwaway)

**Files:** `~/Library/Application Support/BearPlans Connector Test/` only. Nothing in the repository.

- [x] A stdio script offers `list_projects` (made-up names) and `propose_tasks` (writes to a local log, saves nothing).
- [x] Protocol check by hand. Codex 0.174.0 called both tools on Dec 23 (protocol 2025-06-18, client name `codex-mcp-client`).
- [ ] Claude Code 2.1.357 connected (protocol 2025-11-25, client name `claude-code`) but made no call: the command line was not signed in.
- [x] ChatGPT, Dec 23, 22:20: called both tools with the user's request (protocol 2025-11-25). It names itself `Sophia`,
  which the user confirmed is their ChatGPT assistant. Known names get a label (`Sophia` shows as ChatGPT); any other
  name shows as "An AI app", because an app can call itself anything.
- [ ] Claude app: not tried yet; it needs a restart. The user chose to start building without waiting for it.
- [ ] Record per app: did an ordinary chat call it, what approval it showed, the protocol version and client name.

**Stop** and ask the user if ordinary ChatGPT chats cannot call it. Remove the test entries and folder afterwards.

### Task 1: Waiting lists, Add, Dismiss and Undo

**Files:** Create `backend/storage/migrations/0035_ai_proposals.sql`, `backend/domain/ai_proposals.py`, `tests/test_ai_proposals.py`.

**Interfaces**
- Consumes: `_create_task_tx`, `_delete_unused_task_tx`, `_create_placement_tx`, `_remove_placement_tx`, `_create_project_tx`, `require_deadline_not_past`.
- Produces:

```python
class ProposedTask(BaseModel):  # title, notes="", deadline=None, estimate_minutes=None, planned_date=None
class Proposal(BaseModel):  # id, client, project_name, project_matches: list[Project], tasks: list[ProposedTask],
                            # status: Literal["waiting", "added", "dismissed", "undone"], created_at, decided_at
class AddResult(BaseModel):  # proposal: Proposal, project: Project, tasks: list[Task]

def submit(db, client: str, project: str | None, tasks: list[dict], *, today: date, now: str | None = None) -> tuple[Proposal, bool]  # True when it is a repeat
def list_waiting(db) -> list[Proposal]
def add(db, proposal_id: str, operation_id: str, selected: list[int], *, project_id: str | None = None, today: date) -> AddResult
def dismiss(db, proposal_id: str, operation_id: str) -> Proposal
def undo(db, proposal_id: str, operation_id: str) -> Proposal
class ProposalConflict(InvalidInput)
class ProposalNotFound(InvalidInput)
```

Tables: `ai_proposals` (id, client, project_name, tasks_json, content_hash, status, undo_json, created_at,
decided_at) and `ai_proposal_operations` (operation_id, proposal_id, kind, fingerprint, result_json, created_at).
`content_hash` covers the cleaned project name and tasks. `client` is cleaned to 60 printable characters, or "An AI app".
`undo_json` holds each task, placement and created project with its revision after Add.

- [ ] **Write failing tests:**
  - `test_submit_saves_no_project_or_task`
  - `test_repeat_while_waiting_returns_same_id`; `test_repeat_within_ten_minutes_of_add_is_already_added`; `test_repeat_after_ten_minutes_is_new`
  - `test_bad_task_refuses_whole_list_and_names_it`: a past deadline in task 2 gives field `tasks[1].deadline`
  - `test_limits`: 0 and 51 tasks, and a 21st waiting list, are refused
  - `test_add_selected_only`; `test_add_none_selected_is_refused`
  - `test_add_matches_project_ignoring_case`; `test_project_created_while_waiting_is_reused`; `test_renamed_project_creates_new_one`; `test_two_matches_need_project_id`; `test_no_name_uses_default_project`
  - `test_deadline_passed_while_waiting_refuses_add_and_keeps_list_waiting`
  - `test_failure_on_last_task_leaves_nothing` (planned day in a closed week)
  - `test_add_replays_same_operation_and_refuses_changed_one`; `test_two_simultaneous_adds_save_once`
  - `test_undo_restores_counts_and_removes_created_project`; `test_undo_keeps_existing_project`
  - `test_undo_refused_when_task_changed`, `..._used_by_timer`, `..._project_has_other_task`, `..._project_renamed`
  - `test_upgrade_from_34_keeps_rows` and `test_failed_35_is_retryable`
- [ ] Run `.venv/bin/python -m pytest tests/test_ai_proposals.py -q`; expect import failure.
- [ ] Implement. Each write is one `db.write()` with the replay check first, like `inbox._run`.
- [ ] Rerun with `tests/test_migrations.py tests/test_migration_fingerprints.py`; expect all pass. Stage.

### Task 2: Access and routes

**Files:** Create `backend/domain/ai_connector.py`, `backend/routes/ai.py`, `tests/test_ai_connector_api.py`. Modify `backend/app.py`.

**Interfaces**
- Produces: `connect() -> ConnectorView`, `disconnect() -> None`, `connector_view() -> ConnectorView`, `token_matches(presented: str) -> bool`, `CONNECTOR_PATHS`, `TOKEN_FILENAME = "ai_connector_token"`.
- `ConnectorView`: `connected: bool`, `connected_at: str | None`, `command: str | None`, `args: list[str]`. It never contains the token.

| Route | Caller |
| --- | --- |
| `GET /api/ai/connector/projects` → `{today, projects: [name]}` | Connector token |
| `POST /api/ai/connector/proposals` → `{id, status, repeated}` | Connector token |
| `GET`, `POST`, `DELETE /api/ai/connection` | Page |
| `GET /api/ai/proposals`; `POST /api/ai/proposals/{id}/add`, `/dismiss`, `/undo` | Page |

- [ ] **Write failing tests:** missing, wrong and old token give 401; a request with any `Origin` on connector paths gives 403; a request carrying the connector token on page routes gives 403, even when valid; cross-origin and same-site page calls give 403; bodies over 1 MiB give 413; no response contains the token; the token file mode is `0o600`; submit and dismiss do not call `google_sync.nudge`, while add and undo do; conflicts give 409 and unknown IDs 404.
- [ ] Run `.venv/bin/python -m pytest tests/test_ai_connector_api.py -q`; expect failure.
- [ ] Implement. Connector paths get their own branch in `LocalOnlyMiddleware`; page paths join `PRIVATE_PATHS` and `no-store`.
- [ ] Rerun with `tests/test_job_extension.py tests/test_inbox_api.py`; expect all pass. Stage.

### Task 3: The connector

**Files:** Create `backend/connector/bearplans_connector.py`, `tests/test_ai_connector_stdio.py`. Modify `backend/domain/ai_connector.py`, `backend/__main__.py`.

**Interfaces**
- Produces: `install_script(data_dir: Path) -> Path`, which atomically writes `<data folder>/connector/bearplans_connector.py`. Called by `connect()` and at startup while connected.
- Run as `python3 <script> --data-dir <folder>`. `command` is the base Python (`sys._base_executable`), not a release folder's `.venv`.
- Tools: `list_projects` with `readOnlyHint: true`; `propose_tasks` with `readOnlyHint: false, destructiveHint: false`.

- [ ] **Write failing tests**, running the script as a child process against a disposable service: initialize, tools/list and both calls; an unknown method gives -32601 and bad JSON -32700; notifications get no reply; stdout holds only JSON lines; a BearPlans refusal returns `isError: true` with its message; not running gives "Open BearPlans, then try again."; disconnected gives "Connect again in BearPlans Settings."; a new port in `instance.json` is used on the next call; a non-loopback URL there is refused and no token is sent; the script still works after the source folder moves.
- [ ] Run `.venv/bin/python -m pytest tests/test_ai_connector_stdio.py -q`; expect failure.
- [ ] Implement with the standard library only, reading the instance file and token on every call, ignoring proxy settings and refusing redirects.
- [ ] Rerun; expect all pass. Stage.

### Task 4: Settings

**Files:** Create `frontend/src/AiConnection.tsx`, `frontend/src/AiConnection.test.tsx`. Modify `frontend/src/api.ts`, `frontend/src/Settings.tsx`.

**Interfaces**
- Produces in `api.ts`: `getAiConnection`, `connectAi`, `disconnectAi`, `getAiProposals`, `addAiProposal`, `dismissAiProposal`, `undoAiProposal`, with types matching Task 2.

- [ ] Load the `bearplans-product-design` and `liquid-glass` skills.
- [ ] **Write failing tests:** Connect shows steps for Claude and ChatGPT with copyable text that includes the data folder path, correctly escaped; the page says project names are shared; Disconnect asks first; a failed request keeps the current state and shows the error.
- [ ] Implement a "ChatGPT and Claude" row in Settings › Connections. Run its tests and typecheck; expect all pass. Stage.

### Task 5: Inbox card

**Files:** Create `frontend/src/AiProposals.tsx`, `frontend/src/AiProposals.test.tsx`, `frontend/src/atelier-ai-proposals.css`, `tests/test_ai_proposals_browser.py`. Modify `frontend/src/Inbox.tsx`, `frontend/src/main.tsx`.

**Interfaces**
- Produces: `<AiProposals visible={boolean} projects={Project[]} onChanged={() => void} />`, above the capture form; renders nothing when no list waits.

- [ ] **Write failing tests:** all tasks start ticked; the button reads "Add 3 tasks", then "Add 1 task", and is disabled at 0; "New project" or "Add to" is right; two matches show a project choice; `<b>` in a title is literal text; the button is disabled while saving; a lost answer retries with the same operation ID; a refused Add keeps the ticks and shows the reason; Undo appears after Add; new lists appear when the window regains focus.
- [ ] Implement, then write one browser test: submit through the real connector, untick one, Add, see the project, Undo. Check light and dark at 1440 and 390 px, and by keyboard.
- [ ] Run both test files; expect all pass. Stage.

### Task 6: Review and handoff

- [ ] An independent read-only reviewer tries to save without Add, reach page routes with the token, leak the token, and duplicate tasks. Fix and retest confirmed findings.
- [ ] Run `python3 tools/check.py`; expect every step to pass.
- [ ] Try both real apps on a disposable data folder, then remove that test connection.
- [ ] Write `docs/reviews/2026-12-23-chatgpt-claude-connector.md`, add a user check to `docs/GATES.md` (it adds a migration, so it blocks the alpha), and update `docs/PROGRESS.md` and `docs/COMPLETED.md`.
- [ ] Ask the user before updating the installed app. Schema 35 cannot be opened by older versions, so back up first.
