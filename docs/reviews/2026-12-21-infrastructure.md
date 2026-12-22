# Executive assistant backend contract · December 21, 2026

Base d0255f5. Local same-origin endpoints only. This is the frontend integration contract for the proposed review build. No accounts, data migrations on personal records, commits, merges or UI changes authorized here.

## Inbox and opportunities

All POSTs require a fresh canonical UUID operation_id, reused unchanged after a lost response. They return the original saved receipt on identical retry. GETs read current state. JSON, 200 on success. A stale revision, changed evidence, duplicate source or mismatched retry returns 409 week_conflict with a field and message. Bad fields and unavailable actions return structured 422 invalid_input. Preserve user input and refresh before another attempt. Same-site foreign reads and cross-origin writes return 403. Never embed credentials in references.

- GET /api/inbox/items returns items including archived decisions, source status, linked task ID and next action. Deferred items resurface on their chosen date. POST /api/inbox/items takes text, optional evidence_id and evidence_revision, and returns the item. Review evidence first. One record per source identity.
- POST /api/inbox/items/{id}/decide takes expected_revision and action. Actions are edit, split, park, dismiss, defer, reopen, create, link, refresh and save. Supply text for edit, parts for split, until for defer, evidence_revision for refreshed evidence, title and optional deadline, estimate_minutes, project_id, planned_date for create, or task_id and task_revision for link. Save requires an opportunity profile. Returns the resulting item and created parts or task/placement when applicable. Only explicit create writes a task. No automatic external actions. Reopen park, defer and dismiss. Split and creation are final decisions. Existing task editing and placement removal remain available.
- POST /api/inbox/items/{id}/opportunity takes expected_revision and a complete replacement profile. Fields are kind (internship, research or other), name, stage, organization, reference, contact, notes, next_step, deadline, interview_at, requirements, papers, skills and questions. Saves begin at saved. Apply stage changes manually. Reopen a declined lead by saving again. Null deadline means unresolved. Explicit prep links use action link or create. Profiles never submit or contact anyone.
- GET /api/inbox/resume/{task_id} returns the current revision, next_step and materials. POST to the same URL takes task_revision, expected_revision (0 initially), next_step and materials. Saving replaces the context. Clearing both removes content. Starting a timer is separate.

Inputs are strict and bounded. Server OpenAPI specifies limits. Preserve existing task IDs, deadlines and completion. Unknown source text is untrusted and never executes. Keep references as plain text. An expired evidence pointer does not erase a user-confirmed record.

### Response shapes and settled details (Claude, attempt 3)

- **Items.** GET returns `{"items": [...]}`, newest first. Fields: id, parent_id, original, text, status, until, task_id, evidence_id, evidence_revision, source_status (current, changed, stale, unavailable or null), source_revision, opportunity, next_action, revision, created_at, updated_at.
- **Decide** returns `{item, parts, task, placement}`. For link, `task` is null and the ID is `item.task_id`. Fields that do not belong to the action return 422. An unknown item returns 422 on `item_id`.
- **Opportunity.** requirements, papers, skills and questions are lists of strings, up to 30 of 300 characters. kind, name and stage are required. `interview_at` needs a whole-minute UTC offset. An opportunity keeps its status after a prep task is created or linked.
- **Resume** returns `{task_id, revision, next_step, materials}`. Parent tasks return 422.
- **Changed source.** create, link and split return 409 on `evidence_revision` until refresh. An unavailable source does not block them.
- **Removed task.** If a linked subtask is removed, its item stays `linked` with a null `task_id` until reopened. An opportunity can create or link again directly. Assistant Undo refuses while the task has a linked Inbox item or a non-empty resume note.
- Any successful decide, like other task saves, may bring forward an already enabled Google sync. Intake requests never do.

## Sources (`/api/intake`)

Selected or synthetic pages only. No live provider connection exists. Reads and writes have the same origin rules as the Inbox. Conflicts return 409 `intake_conflict` with field and message.

- GET and POST `/accounts`; POST `/accounts/{id}/pages` (16 MiB limit, 100 items) and `/accounts/{id}/status`; GET `/evidence`, `/evidence/{id}/interpretation`, `/duplicates` and `/busy?day=`; POST `/evidence/{id}/triage`.
- Evidence returns `revision` (source content) and `triage_revision` (content or triage). Send `revision` as the Inbox `evidence_revision`, and `triage_revision` as `expected_revision` when triaging. Triage never marks an Inbox item changed.

- **Busy time.** `/busy` and day plans hold time for intake events that are not cancelled or dismissed and are within the account's current scopes, and for timed events of followed Google calendars from the local cache. All-day Google events hold no time, because the cache does not record free or busy. All-day intake events hold the whole day. A timed Google event marked free or declined still holds time. Dates outside the supported range return 422.
- **Reconnect.** POST `/accounts` for a revoked provider and account_key reconnects it: same id, next revision, no cursor, new scopes and term. Retrying a request made before the revocation returns 409. An account that is not revoked also returns 409.
- **Interpretation** returns every date from the first dated "due" or "deadline" on a line. More than one distinct date appears in `conflicting_dates`.

## Checks and review (December 21)

State: review candidate on `codex/assistant-infrastructure`, uncommitted. Schema 28 to 32. Backend only; no screen uses the new routes yet.

- **Independent review, three rounds.** Round 1 (Inbox): three defects. Round 2 (all modules): nine defects, mostly in day planning. The recheck rejected `dayplan.py`, because a repair hid unfinished work. Round 3 accepted it after separate accounting checks on 220 random plans. All modules are accepted.
- **Non-browser backend suite, final code:** 1,586 passed, 1 Windows-only skip, 50 subtests passed.
- **Browser suite,** three parallel groups: 107 passed, 1 failed. `test_weekly_assignment_movement_completion_and_recovery` read the server right after the checkbox looked ticked, then passed three of three reruns. Probably a timing gap in the existing test; not confirmed. The Forest test ran as the repaired copy from main. After this run only two day-plan messages and their test changed.
- **Frontend and extension:** typecheck, 479 unit tests, build, 17 extension unit tests and 9 extension browser tests passed.
- `python3 tools/check.py` was not run as one command. Its steps ran separately, as listed here. Run it on the branch before merging, and again on main after.

Known limits:

- A day plan does not warn when its calendar information is stale. `/api/intake/busy` returns each account's status.
- Assistant Undo of a created and planned task still succeeds after the user locks a block on it, and removes that block.
- In the repeated hour when clocks go back, Apply can return 422 for an earlier preview. A new preview works.
- The interface must show `not_fitting` or `unallocated_minutes`, not only `shortfall_minutes`, and must leave out the cut-off fields when previewing again.
- The request size cap checks Content-Length only, as it did before.
- No live provider, real account, personal data or physical Mac sleep was tested.

Proposed gate, without ID: User, before merge. Review the contracts and the Google busy-time rule above (about 15 minutes).
