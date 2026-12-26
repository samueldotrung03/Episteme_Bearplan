# BearPlans — shared agent guidance

Applies throughout this repository to Codex, Claude and other contributors.
Keep shared rules here; retain Claude's entrypoint in [CLAUDE.md](CLAUDE.md).
Use [docs/PROGRESS.md](docs/PROGRESS.md) as the single shared record of current
work and handoff (active work, next steps, open gates and decisions) and
[docs/COMPLETED.md](docs/COMPLETED.md) as the append-only log of finished work,
newest first. Detailed review records remain evidence, not parallel task trackers.

## Read before working

1. Read this file, any applicable nested `AGENTS.md`, and the shared progress record.
   Claude should also read `CLAUDE.md` for its resumption/handoff workflow.
2. Inspect Git status, recent commits, the complete working diff and relevant
   untracked files. Understand unfinished work before changing it; never assume
   another agent's completion report proves the current tree passes.
3. Read the relevant planning documents and current reviews linked from progress:
   [build plan](BearPlans_Build_Plan.md),
   [review plan](BearPlans_Build_Review_Plan.md),
   [daily roadmap](BearPlans_Dated_Roadmap.md), and [README](README.md).
   The [documentation map](docs/README.md) says which document answers which question.

Explicit user instructions and the latest explicit product decisions take priority
over stale summaries. The roadmap supersedes timing only, not safety, persistence,
recovery or acceptance requirements. Keep proposed defaults distinct from confirmed
requirements. Record discrepancies in progress instead of silently weakening a
gate or rewriting historical evidence. Review filenames may use future target
dates; use their contents and commit history to determine which evidence is current.

## Parallel work: two agents, two folders

User request, November 14, 2026. Two agents may work at the same time only when
each has its own Git worktree (a second folder checked out from this repository
on its own branch) and its own lane. This whole repository, including this file,
is present in every worktree; guidance files are not moved or copied by hand.

| Lane | Agent | Folder and branch | May edit |
| --- | --- | --- | --- |
| Frontend | Claude | Main folder, `main` | `frontend/`, `tests/test_*_browser.py`, the shared records below |
| Backend | Codex | `../Episteme_Bearplan-backend`, one branch per slice | `backend/`, the rest of `tests/`, `tools/`, `pyproject.toml` and the Python locks |

Lane guides: [frontend/AGENTS.md](frontend/AGENTS.md), [backend/AGENTS.md](backend/AGENTS.md)
and [tests/AGENTS.md](tests/AGENTS.md).

- **Stay in the lane.** Do not edit the other lane's files, even for a small fix.
  Write what is needed in the handoff and let the owning agent make the change.
  `frontend/src/api.ts` and the browser tests belong to the frontend lane;
  migrations belong to the backend lane.
- **API changes are agreed in writing first.** The backend lane records the route,
  request, response and error codes in its review file; the frontend lane then
  updates `api.ts` and the interface against that record.
- **One writer for the shared records.** `docs/PROGRESS.md`, `docs/COMPLETED.md`,
  `docs/GATES.md`, this file and the roadmap/plan files are edited only in the
  main folder on `main`. On a lane branch, put the handoff (state, checks run,
  open checks, next step, proposed gate rows without IDs) in that slice's
  `docs/reviews/YYYY-MM-DD-<feature>.md`; the shared records and `G-NN` IDs are
  written when the branch is merged.
- **Merge one branch at a time.** Run the full `python3 tools/check.py` on the
  branch, merge into `main`, run it again on `main`, then bring `main` into the
  other worktree before it continues. The user writes the commits and merges
  unless they say otherwise.
- **Each worktree has its own `.venv`, `frontend/node_modules` and `frontend/dist`.**
  Never point one worktree at another's. Checks and disposable instances already
  use temporary data folders and free ports, so both lanes may run them at once.
- The gate limit below applies to each lane: a second lane is not a way around it.
  "One active slice" means one per lane. Figma still has one writer in total.
- Without a second worktree, the single-agent rules apply unchanged and one agent
  may work across the whole repository.

To create the backend worktree, from the main folder:

```sh
git worktree add ../Episteme_Bearplan-backend -b <branch-name>
cd ../Episteme_Bearplan-backend
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.lock
npm --prefix frontend ci
python3 tools/check.py --fast
```

## UX redesign and Figma handoff

- Read the [frontend UX plan](frontend/BEARPLANS_UX_PLAN.md) for design work and use
  the [BearPlans design skill](.agents/skills/bearplans-design/SKILL.md).
  The plan holds stable decisions/tickets; `docs/PROGRESS.md` remains the only
  mutable status and handoff record. Keep proposed defaults distinct from confirmed
  user choices; current status comes from progress, not an old plan snapshot.
- The UX roadmap covers Figma design, prototype review and implementation handoff.
  Saving the plan or creating these guides does not start Figma work or authorize
  application, API, schema, saved-data or desktop-wrapper changes. Keep later app
  implementation separately scoped; do not alter the preserved core-trial copy.
- Preserve the confirmed split-screen-first, Today-first, compact top navigation,
  project/task controls, planned-week Done, prominent streak and on-demand rewards
  direction. The accepted design includes Earlier unfinished and one Save for task
  details/planning. Document the needed domain/persistence work; do not present a
  prototype as evidence that these capabilities are implemented.
- Done uses planned weeks, preserving shared task identity and unique leaf totals;
  it is a live completion view, separate from immutable closed-week history.
  Parent completion, deadlines versus planned dates, confirmed time and recovery,
  corrections/replay and rewards retain the rules below.
- Accepted completed-current-task design: compact leaf rows to an enabled checked
  checkbox plus a readable gray, struck-through title. Hide per-row metadata and
  secondary actions; unchecking reopens the same task and restores normal eligible
  details/controls after a confirmed save. Preserve accessible context, focus,
  error recovery, shared completion, active timers and frozen read-only history.
  This is a specification until separately implemented, not a current UI claim.
- User decisions (2026-11-11, accepting the recommendations in the
  [decision sheet](docs/plans/refinement/DECISIONS_FOR_USER.md)): active task rows
  have a 60 px minimum and may grow for long titles; the wide-layout width is set
  only after a browser layout test shows the room projects, seven columns, long
  titles and controls need (1280 px is not confirmed); a week spanning two months
  is filed under its Monday's month with the full range shown; Earlier unfinished
  shows current incomplete leaf work with a past saved planned date and no plan for
  today or later, once per task, including archived membership, never rescheduling;
  Inter is the Figma-only fallback and the app keeps the system font.
  Superseded 2026-11-14 for the Atelier redesign: the user chose "Switch to Geist";
  bundle Geist locally (no network font loading) when the Atelier slices are built.
  Superseded again 2026-12-11: after comparing the two design prototypes the user
  chose the atelier look ("I want the Atelier — the one that we have been working on
  since yesterday"): daylight canvas, lapis accent, sepia notes, a quiet sky scene
  and a warm-night dark look, Inter for the UI and IM Fell English italic for short
  notes, both bundled locally. Approved for the live app as restyle-only phases 1–5
  of `docs/plans/2026-12-11-atelier-live-app.md` ("Approve 1–5"); the prototype's
  new behaviours (live focus bar, read receipt, Assistant session actions) need
  their own approval.
- The accepted future drag design includes both within-day ordering and date
  moves. Current same-day drops remain no-ops until a separately scoped build
  implements persisted ordering. Cancellation/outside drops and unchanged-position
  drops remain no-ops; retain grip/date/keyboard alternatives and conflict handling.
- Keep one design ticket active and one Figma writer. Other agents may inspect or
  review that ticket independently; serialize Figma writes. Load the applicable
  installed creation, library/component, screen-generation and `figma-use` skills.
  Reuse editable components/tokens and exact returned IDs; inspect rendered output
  and reconcile the canvas before retrying uncertain writes.
- Distinguish documentation completion, Figma construction, prototype verification
  and user acceptance. A written screen specification does not complete a visual
  ticket. Keep secondary explanations on demand while actionable errors, recovery
  choices and reviewed consequences stay visible. Use the current read-only
  Assistant surface; persistent chat/actions are separate capabilities.
- Record checks, actual reviewed widths/themes, node/evidence links, limitations
  and the next concrete step in progress. Design evidence does not advance core,
  release, model or Mac hardware gates. Routine work within existing authorization
  does not require repeated permission for equivalent edits.

## Product scope and completion rules

- BearPlans is a personal, local laptop productivity app. The primary target is the
  user's MacBook; development may also happen on Windows. Normal core operation is
  offline after setup. No hosting, public accounts, cloud models, cross-device sync,
  mobile, payments, distraction blocking or animated character in the current scope.
  One exception (user decision, 2026-12-23, [design](docs/superpowers/specs/2026-12-23-chatgpt-claude-connector-design.md)):
  ChatGPT and Claude on this Mac may read project names and propose lists of tasks through
  the local connector. Only the user's Add saves them. BearPlans itself uses no cloud model.
- Work within the authorized build. Keep one small ticket active; put new ideas in
  a later list. A calendar date is a target, not proof of completion. Current status
  and the next eligible build belong in progress; do not start it merely on handoff.
- A subtask is a task row with `parent_id`, in the same project as its parent.
  Nesting stops at three levels: task, subtask, sub-subtask (user decision, December 25,
  2026; one level before). Reject nonexistent parents, cross-project relationships,
  self-parenting and deeper nesting; do not introduce cycles. `POST /api/tasks/{id}/move`
  changes a task's parent within its project under the same rules; past tracked time
  stays where it is.
- A project can hold loose ideas (`project_ideas`), which are not tasks. An idea becomes
  a task only when it has a level, a due date and a time estimate. While a project has
  ideas, its Tree and Planner views are locked and the project cannot be finished; open
  tasks do not block finishing.
- A task with no children has explicit completion control. A task with children
  derives completion entirely from them: it is complete exactly when all children
  are complete, with the completion instant of the last child completed.
- Reject direct completion or reopening of a parent container. Parent controls must
  never silently complete or reopen children. Show completed/total child progress.
  Completing the last child completes its parent; reopening a child or adding an
  unfinished child makes the parent incomplete. Repeated leaf completion/reopen
  requests preserve timestamps and revisions.
- Completion totals/statistics count leaf work items once, excluding containers.
  Additional parent work must be an explicit subtask. Removing the last child leaves
  an incomplete standalone task with explicit completion control, never a restored
  stale completion. M1 supports confirmed subtask removal; general task/project
  deletion remains deferred.
- New countdown sessions require an incomplete leaf task, scheduled or unscheduled.
  Local UI or Assistant completion of a task also finishes its matching running
  or paused countdown, saving confirmed time as Finish early (user decision,
  2026-11-11). A Needs review countdown must be reviewed in Track first. Task and
  timer finalization save atomically. Reopening or Undo reopens the task only;
  the finalized session and saved time remain. Other tasks' timers are unchanged. Starting or finishing a timer never changes task
  completion. Measured sleep pauses at the last trusted checkpoint; waking or
  maintenance activity never resumes automatically. Unknown gaps, running-service
  restarts and clock discontinuities require explicit review. Continuing preserves
  the same session and excludes the gap; finishing saves confirmed time only.
  Paused restarts stay paused. Persist interruption records and replay-safe decisions;
  never estimate missing work or silently award it. Trees and coins use confirmed
  session time only; AI and integrations remain later builds. M2 Mac hardware
  acceptance requires actual Mac evidence. The user authorized M3 development
  before that acceptance, with combined M2/M3 Mac verification required before
  release readiness; deferral does not certify either milestone.
- One tree is enrolled atomically with each new forest-aware countdown; Pine is
  free, and the chosen owned species is locked at start.
  Sessions already present at the schema-9 upgrade remain ineligible, including
  unfinished sessions; never backfill on reads, retries or old finalization.
  Seedling is below 50% confirmed progress, sapling is at least 50%; mature requires
  finalized completed status, the full planned integer active duration and no
  unresolved interruption. Early/interrupted finishes save an unfinished tree.
  Pause/review preserve confirmed growth; recovery continues the same tree. One
  persistent tree per session and its outcome share the session transaction.
  Forest lives within Track and uses historical session context; task edits,
  moves and completion do not alter it. Tree artwork never earns time or completes
  tasks. Birch, Oak and Cherry are cosmetic purchasable species. Coin eligibility
  starts only with new coins-aware countdowns after schema 10; all earlier sessions
  stay ineligible, including unfinished sessions with trees. Capture the configured
  earning rate at start; multiply it by whole confirmed active minutes from the
  entire saved session. Persist one award, including zero, atomically with its
  finalized session/tree. Paused, review and uncertain time never earns coins.
  Purchases atomically revalidate displayed price, balance and ownership, then
  persist debit, ownership and replay result. Reused keys replay the original
  normalized request or conflict on different work; never overspend or backfill
  awards. Negative balances prevent new purchases. Rate 1 and Birch/Oak/Cherry
  prices 30/60/120 are configurable proposed defaults. Read-only statistics report
  current leaf completion/estimates and all-time saved intervals, with historical
  time retained after task removal. Saved-session corrections require a reason
  and reviewed preview, then revalidate revision, wallet and affected date totals
  inside the write transaction. Correct only consistent, finalized sessions with
  resolved interruptions. Retain immutable original interval ceilings and allow
  reductions/restoration within them; never add unconfirmed time, move dates or
  fill gaps. Persist before/after audit and replay result atomically with interval,
  session, existing-tree and captured-rate coin adjustments. Preserve the initial
  award, eligibility cutovers, purchases, task completion and closed snapshots.
  Reverse via another reviewed correction; never delete audit or adjustment rows.
- Daily streaks derive from corrected confirmed closed intervals of finalized sessions,
  including early/interrupted finishes and legacy sessions without coin/tree
  eligibility. Unfinished sessions and unresolved interruptions do not count.
  A day qualifies at 3,600,000,000 integer microseconds. Divide saved credit across
  local dates using UTC interval overlaps, conserving credit when wall duration
  differs from monotonic duration; never include paused or uncertain gaps.
  The current service timezone applies to all dates; changing it reattributes
  historical progress without rewriting records. Today counts when qualified;
  otherwise yesterday's consecutive run remains while today is unfinished.
  Derive from saved records rather than persisting a separate streak counter.
- Deadlines are date-only `YYYY-MM-DD` and never shift with timezone. Store actual
  instants as UTC ISO-8601 with `Z`, at microsecond precision. Compare timestamps as
  instants, not raw strings with mixed precision.

## Weekly planning rules

- A placement references one existing leaf task on a date; never clone tasks or
  copy completion into placements. A leaf may have several active planned dates,
  with at most **one placement per task/date**. Completion is shared across its
  dates, and totals count each scheduled leaf once. Parents appear as context and
  complete only when all their children complete. Preserve existing multi-date
  records and schema-7 compatibility; the later interface simplification does not
  restore a one-active-date constraint or remove saved dates.
- Drag a placement's icon handle to Move it, preserving its identity and other
  placements. Option/Alt does not change this operation. Initial scheduling is
  available for unscheduled tasks; remove the Add-another-day interface and modifier
  Add behavior (latest user refinement, 2026-10-16). Keep keyboard Move/remove date
  controls. Show the icon to the left of the project/parent-task context line,
  above the leaf/subtask title, with an accessible name and no visible Drag text;
  omit the open-board dragging instructions. Current weekly cards show the due date, while
  their column identifies the planned day; omit redundant Planned-date metadata
  on open and historical cards. Keep planned dates in task planning, date controls,
  accessibility labels and saved records.
  In the current implementation, cancel, outside drops and same-day drops change
  nothing; the future ordering contract above is design-only until implemented.
  Reject an
  occupied task/date destination atomically, explain the conflict and preserve all
  existing placements. Different tasks may share a date. Removing a placement keeps
  its task. Scheduling preserves task identity, project, notes, deadline, completion,
  session history and closed snapshots. Never discard legacy plans during migration.
- Unscheduled tasks remain accessible. Display planned dates separately from
  deadlines. Monday–Sunday weeks use calendar dates, not elapsed-hour arithmetic.
  Today is determined by the service using `BEARPLANS_TIMEZONE` (an installed IANA
  timezone), or the operating system's local timezone by default. The browser's
  timezone does not independently determine Today. No timezone settings UI exists.
- A scheduled standalone task must be unscheduled before gaining children; a
  scheduled subtask must be unscheduled before deletion. Reject those changes with
  a useful message instead of silently removing placements or scheduling containers.
- End Week requires a preview. In one transaction, freeze the displayed task,
  parent/project details, original placements and completion, then archive those
  placements with their original IDs/fields. Closing never modifies task records.
  Stored snapshots and historical placements are immutable; later edits, completion
  or permitted subtask removal cannot change the closed view. Show historical
  completion separately from current status. Count unique scheduled leaves once,
  excluding parent containers; empty weeks show 0/0 and 0%, never an undefined value.
- Reject all scheduling into closed weeks, and any move/removal of archived IDs,
  in shared domain functions as well as the interface. Repeated closure returns
  the original snapshot. Reopening is deferred; closure may be past, current or
  future because no date restriction was requested.
- Carryover requires a closed source, explicit selection and preview of destination
  dates in the immediately following Monday–Sunday week. Closing a week opens the
  carryover choices next; every eligible task starts selected on the same weekday
  next week as its last planned day, and the user may uncheck or redate any before
  reviewing and applying (user decision, 2026-11-01). Deadlines never move. Include only work that
  was unfinished at closure and still exists as an incomplete leaf. Explain current
  completion, removed tasks, new containers, closed destinations and existing active
  placements. Preserve task identity/fields/history and the closed source; create
  new destination placements, never new tasks or changes to historical rows.
- Revalidate previews inside serialized write transactions. Stale review, conflicts
  or failed writes leave no partial closure/carryover. Persist carryover operation
  IDs and results atomically; retries of the same normalized source/selections
  return the original result, while key reuse with different work/dates conflicts.
  Recurring work, advanced reports and carryover without review remain deferred.
- Stats "Missed" (user wording, 2026-11-01) counts planned leaves still unfinished
  when their week closed, once per closed week, from the frozen snapshots only; a
  later carryover or completion never erases it. Open weeks are not counted.

## Architecture and data safety

- Extend the existing React/TypeScript/Vite interface, Python/FastAPI/Pydantic
  service, SQLite storage and shared Python domain functions. Keep one repository,
  one local service/Uvicorn worker and one database; reuse dependencies where practical.
  FastAPI serves the production interface from the same origin.
- Keep validation and business/completion rules in `backend/domain/`. All mutations
  use its application functions and short, serialized `Database.write()`
  transactions. Routes, future AI tools and connection adapters do not write SQL
  independently. Never wait on a model/provider inside a write transaction.
- Keep foreign keys enabled, WAL mode and versioned migrations. Add
  `backend/storage/migrations/NNNN_name.sql` for schema changes; never edit an applied
  migration and never put `BEGIN`/`COMMIT` in migration SQL. Preserve existing task
  IDs, timestamps, revisions and user fields through upgrades.
- User data lives outside source/build folders via `backend/platform/paths.py`.
  Never commit databases, tokens or personal content. Migration, corruption,
  interruption, restore and failure tests use disposable databases or safe copies,
  never the only saved user database. Use SQLite's backup API for a live WAL database;
  do not naively copy it. Failed updates must preserve recoverable data, never reset it.
- API tokens live only in `bearplans.secrets.env` in the owner-only `secrets/` folder
  inside the data folder (on a Mac, `~/Library/Application Support/BearPlans/secrets/`;
  user decisions 2026-11-01, instead of Keychain, and 2026-11-03, out of the code
  folder), read via `backend/platform/secrets.py`. Startup copies the old git-ignored
  `.secrets/` once and leaves it in place. Never print, log, return or commit them; tests set
  `BEARPLANS_SECRETS_FILE` to an empty path. The bCourses connection is read-only
  (GET to `https://bcourses.berkeley.edu` only); imports become tasks only on Add.
  Google sign-in files (`google_oauth_client.json`, `google_token.json`) live beside
  it and follow the same rules. Google writes are limited by user
  decision (2026-11-02): Google Tasks lists/tasks BearPlans created, and later only a
  calendar BearPlans created; the user's own calendars, lists and tasks are never changed.
- Preserve unrelated and uncommitted work. Do not discard, reset, overwrite or stash
  changes without understanding them and having authorization for that action.
- Bind to `127.0.0.1`; preserve loopback Host and same-origin mutation checks in
  `backend/app.py`. No CORS. Return structured `{"error": {"code", "message", ...}}`
  errors; failed saves must be actionable and keep the user's input available.
- Future AI/connections call the same application functions, stay outside write
  transactions while fetching/generating, and follow the build plan's bounded tools,
  revision/replay checks, preview/Undo and credential/privacy requirements.
  Assistant action rules confirmed by the user (2026-11-11, defaults 2–6 of the
  [actions review](docs/reviews/2026-11-01-assistant-actions.md#decisions)): Undo
  deletes an assistant-created task only while unused; Undo of a completion change
  restores the exact previous `completed_at`; timer actions have no Undo (Track is
  the control); at most 4 clarification rounds; one message may prepare up to five
  task and plan changes as one reviewed list, saved and undone all together (user
  decision, 2026-12-23, replacing one change per request); proposals
  are stateless and fully revalidated by the service on Apply.
  Exception for goal plans (user decision, 2026-12-25): "plan my week", "I missed
  days, fix my plan" and "break this project into tasks" return one plan card of up
  to 20 rows. The card is kept in server memory for 30 minutes, is rechecked against
  saved records on Apply, saves only day plans and new tasks, never deletes, and has
  one Undo. A week plan shares work between the days before each deadline. Model-made
  task titles are shown as Suggested, and a task with no estimate counts as 30 minutes.
  For assistant write actions use the
  [assistant actions skill](.agents/skills/bearplans-assistant-actions/SKILL.md).

## Commands and dependencies

Python 3.12+ and Node 24 LTS are the preferred setup; see README and
`frontend/package.json` for accepted Node versions.

```sh
python3 launch.py --no-browser
.venv/bin/python -m pip install -r requirements-dev.lock
.venv/bin/python -m pytest
npm --prefix frontend test
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

**Checks.** Before any handoff that changed code, run `python3 tools/check.py`
(Windows: `py tools\check.py`). It runs frontend typecheck, frontend tests, frontend
build and backend tests in that order, stops at the first failure, prints one line
per step and exits non-zero on failure. `--fast` skips the real-browser (`e2e`)
tests for quick iteration; the full run is required before a handoff. It uses a
disposable data folder and a non-existent secrets file, so it never touches real
data. Record its summary lines in the handoff.

On Windows use `py launch.py` and `.venv\Scripts\python.exe`. Launcher options:
`--no-browser`, `--port N` (or `BEARPLANS_PORT`). Set `BEARPLANS_DATA_DIR` to a
disposable directory outside the repository when testing startup/persistence.
For hot reload, use `npm run dev` in `frontend/`; Vite proxies `/api` to the service.
The launcher reuses an existing instance, so launching again may retain stale backend
code. If UI/API versions disagree, identify the instance/data folder, stop it
gracefully, restart deliberately and verify persisted records; do not kill blindly.

Python dependency changes start in `pyproject.toml`, then regenerate the locks:

```sh
uv pip compile pyproject.toml --universal --python-version 3.12 -o requirements.lock
uv pip compile pyproject.toml --extra dev --universal --python-version 3.12 -o requirements-dev.lock
```

Frontend dependencies use `package-lock.json` and `npm ci`; do not add a second
package manager or rebuild the project from scratch on resumption.

## Verification, reviews and handoff

- Before implementation, state the user-visible acceptance scenario, affected
  records, rule/default changes and recovery/Undo behavior where relevant. Give a
  brief progress update after inspection, then continue routine authorized work.
- Verify requirements, diff and behavior; reported test totals are historical
  claims until supported by evidence for the build being reviewed. Run appropriate
  backend tests, frontend tests/typecheck/build and affected foundation regressions.
  Run the full core suite at milestone/release boundaries. Documentation-only changes
  need content/link/diff checks rather than an unrelated application test rerun.
- Persistence/schema changes need upgrade compatibility, rollback/retry and restart
  checks. Cover invalid input/relationships, completion transitions, leaf denominators
  and useful save errors. Timer/reward/storage/AI changes need behavioral and retry
  tests. Use fake clocks for timing boundaries; inspect UI changes at wide/narrow
  widths, keyboard navigation, disabled/loading controls and failure recovery.
- Detect the actual OS and report it. Never claim Mac launch or sleep/wake evidence
  from Windows/Linux. Browser visibility is not sleep evidence; unknown timer gaps
  must not silently earn time. Read the M0 measured sleep decision before later
  timer work; it does not replace the M2 hardware/recovery acceptance tests.
- Record exact commands/results, failures/skips, environment, evidence and issues
  in `docs/reviews/YYYY-MM-DD-<feature>.md`. Separate implementation review from
  milestone/operator review. Use **Pass / Pass with follow-ups / Fail** honestly;
  missing required evidence cannot become a pass to keep the calendar. Complete
  independent work and explicitly identify any remaining manual gate.
- Before stopping or transferring agents, update `docs/PROGRESS.md` with current
  work, pending manual evidence, blockers and the next concrete step, and add each
  finished item to the top of `docs/COMPLETED.md` with relevant files/commits and
  checks actually run. Link detailed reviews rather than
  maintaining duplicate status in each agent's instructions. Mark planned work as
  not started until implementation actually begins.
- Commit only when explicitly asked/authorized; scope the commit to relevant changes.
  Do not push unless separately authorized. A documentation/handoff request alone
  does not request a commit or authorize the next application build.

### Open gates and the limit on waiting work

User-approved rule, November 11, 2026 (refinement ticket RF-02).
[`docs/GATES.md`](docs/GATES.md) is the single register of open gates. A **gate**
is a check that must pass, or that the user explicitly defers, before work counts
as done: a hands-on check, an operator or provider test, a trial, or a
known-risk acceptance.

- **The limit.** No new build starts while more than three user-owned gates sit
  in the "block the trial" and "block the alpha" tables of `docs/GATES.md`.
  Count every row whose owner is "User" in those two tables; rows owned by an
  agent, rows in "can wait" and items under "not gates" do not count.
- **What counts as a new build.** Starting any application slice, feature,
  milestone step or provider integration that is not already recorded as active
  work in `docs/PROGRESS.md`. The limit does not stop: finishing the active slice;
  fixing a defect found by a gate; work whose purpose is to let a gate pass;
  documentation, planning and the refinement plan's tooling.
- **Check before starting.** Before beginning a new build, count the rows and
  state the count to the user. If the count is above three, do not start. Tell
  the user which gates are waiting, what each needs from them and roughly how
  long, and ask them to close or explicitly defer one first. Example: on
  November 11 the count is four (G-03 to G-06), so no new build may start; the
  active task-entry slice may continue, and the user accepting the task-entry
  form (G-03) brings the count to three.
- **User override.** The user may tell an agent to start a build despite the
  limit. That must be the user's own words in the current chat, after being told
  the count; record the date, the words and the build in the handoff and in
  `docs/PROGRESS.md`. An override covers that one build, not later ones.
- **Adding gates.** Every delivery that leaves a check open adds a row to
  `docs/GATES.md` in the same change: next free `G-NN` ID, the check in plain
  words, owner, a concrete action a non-engineer can follow with a rough time,
  what it blocks, an evidence link and the date opened. Put it in the table
  matching what it blocks. Do not describe an open gate only in a review or in
  `docs/PROGRESS.md`.
- **Closing gates.** A gate passes only with evidence for the build in question:
  a review, a recorded command result or the user's own report. Remove the row and
  record the pass at the top of `docs/COMPLETED.md` with that evidence. Missing
  evidence keeps the gate open.
- **Restyle-only screens (user decision, November 15, 2026).** The user's words:
  "Restyle-only Atelier screens (no API, schema or saved-data change) no longer
  open their own blocking gate. Add each screen's acceptance check to G-12 in the
  "can wait" table, and I will review them together at the end. Work that changes
  saved data or adds a migration still gets its own blocking gate." So a
  restyle-only Atelier slice appends its acceptance check to G-12 instead of
  adding a row, and does not count against the limit. Any slice that changes the
  API, schema or saved data still adds its own row in the matching blocking table.
- **Deferring or moving gates.** Only the user defers a gate, accepts it as
  unverified or moves it between tables, in the current chat. Record the date and
  the user's words in the row. A proposed default or an agent's judgment is never
  a deferral.
