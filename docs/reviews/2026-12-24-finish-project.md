# Finish a project (December 24, 2026)

State: **built and installed December 24, not committed on `main`**. This file is the contract, the ledger and the check results.

## What the user asked for

"Add a feature to finish a project and move on to creating another project. We should have an
option to mark the whole project, this should mark the project as done and place it in the
history page. And update the chat, and other page too to make sure the features are dynamically updated."

User decisions, December 24:

- Finishing a project with open tasks **marks them all done**, after a confirmation that says how many are open.
  Reopening the project unticks exactly the tasks that finishing ticked.
- Projects › Done is **renamed History**. It lists finished projects first, each with Reopen, then completed tasks
  of projects that are still open.

Proposed defaults (not yet confirmed by the user):

- The default project cannot be finished, because tasks without a project, and Google Calendar events, are saved there. Another open
  project can take over with **Change default** (user request, Dec 24); then the former default can be finished.
- A finished project takes no new or reopened tasks until it is reopened. The message says so.
- An unreviewed countdown on one of its tasks blocks finishing. Nothing is changed.
- In chat, a finished project can be undone while nothing in it has changed. Reopening from chat has no Undo.

Gate count before starting: 2 user-owned (G-21, G-22), under the limit of 3.

## Acceptance scenario

"Essay" has 5 tasks, 2 done; one of the 3 open ones has a running countdown. Finish project shows "3 tasks are still
open". Confirming saves everything in one step: the 3 tasks are complete, the countdown is saved as finished early,
the project leaves Projects › Active and every project picker, and it appears first in History with "5 of 5 done".
The user is offered a new project. Reopen brings it back with the same 3 tasks open and the first 2 still done.
Failure case: a task added in another window after the confirmation opened refuses the finish and changes nothing.

## Contract

`Project` gains `completed_at: datetime | null`. `GET /api/projects` still returns every project, finished included.

| Route | Body | Response |
| --- | --- | --- |
| `GET /api/projects/{id}/finish-preview` | | `{project, open_tasks: [{id, title, parent_title}], countdown: {task_id, task_title} \| null, completed, total, preview_token}` |
| `POST /api/projects/{id}/finish` | `{preview_token}` | `{project, completed_tasks}` (how many it ticked) |
| `POST /api/projects/{id}/reopen` | `{}` or none | `{project, reopened_tasks}` |

- Only leaf tasks are counted, listed and ticked; a parent follows its subtasks.
- `countdown` is the unfinished countdown on one of the project's leaf tasks, which finishing stops and saves. Undo and
  Reopen do not restart it.
- `preview_token` covers the project revision, the ID and revision of every open leaf and that countdown's session ID. A mismatch is **409**
  `project_conflict` and changes nothing.
- Finishing a finished project, or reopening an open one, returns the current project with 0 and changes nothing.
- **422** `invalid_input` for an unknown project, the default project, and for a new or reopened task in a finished project.
- An unreviewed countdown returns the existing 409 timer conflict.

Migration 0036: `projects.completed_at`, the table that records which tasks a finish ticked, and the three new
kinds in `assistant_actions` (`create_project`, `finish_project`, `reopen_project`).

### Chat proposals

| Kind | `arguments` | `expected` | `preview` | Undo |
| --- | --- | --- | --- | --- |
| `create_project` | `{name}` | none | none | Yes, while the project is empty and unchanged |
| `finish_project` | `{project_id}` | `projects: {id: revision}`, `preview_token` | `{items: [{id, title, parent_title}], countdown, completed, total}` | Yes, while the project is unchanged; same effect as Reopen |
| `reopen_project` | `{project_id}` | `projects: {id: revision}` | none | No (`undoable: false`); finish it again instead |

An applied result carries `project` (the contract's Project) and, where it applies, `completed_tasks` or `reopened_tasks`.
Undo of these kinds also returns `project`, or `null` once a created project is removed. The result's `focus`
(`{area: "projects", ids: [id]}`) is what "it" means in the next message. A reply with a project card returns `draft`
as `{kind, name}` or `{kind, project_id}`; the page sends it back while the card is open, so a correction can replace it.
Names and IDs in it are looked up again, never trusted.

## Work ledger

| ID | Task | Owner | Needs | State | Evidence |
| --- | --- | --- | --- | --- | --- |
| P1 | Backend: migration, rules, routes, sync and import guards, tests | worker 1 (Opus 5.6) | contract | integrated | 31 new tests pass; diff reviewed by the lead |
| P2 | Chat: finish, reopen and create a project; finished projects in answers; tests | worker 2 (Opus 5.6) | P1 verified | integrated | `tests/test_assistant_projects.py` |
| P3 | Interface: finish dialog, next step, History, live refresh, tests | worker 3 (Opus 5.6), worktree `finish-project-ui` | P1 verified | integrated | `tests/test_finish_project_browser.py`, Vitest |
| P4 | Run in the app, check agents, repairs, edge cases | lead | P2, P3 | done | Below |

## Edge cases with a permanent test

- **Finish:** no tasks, everything already done, one task, 300 tasks, subtasks, planned and overdue tasks, a closed week
  (its numbers and Stats "missed" stay as closed), a countdown that is running, paused or unreviewed.
- **Something changed meanwhile:** a task added, renamed or completed in another window, a countdown started after the
  card was shown, two windows finishing at once, a double press, Escape while saving, a finish that is interrupted
  half way (nothing is saved).
- **Reopen and Undo:** exactly the ticked tasks come back; Undo twice, Undo after an edit, after Reopen and in an odd
  order; finishing again; renaming while finished; removing a created project only while it is empty.
- **Names:** two projects with the same name (one finished), quotes, emoji, "Project" as a name, names holding "and" or "for".
- **Chat:** typing mistakes; several projects at once; two requests in one message; "today", "tomorrow" and "by Friday";
  "isn't done"; "undo finishing"; corrections, "never mind" and "it"; ordinary tasks that only sound like a
  project change ("Add projects section to portfolio").

## Check results

Checks, final code: backend without browser tests 3,901 passed, 1 skipped; frontend 689 passed, 1 skipped; typecheck and build passed; the 7 browser files for projects and the Assistant 30 passed. All 138 browser tests passed just before the last wording and spacing corrections. The chat was also tried in the running app with qwen3:8b on throwaway data. The extension browser tests passed too (9). `tools/check.py` was not run as one command.

Check agents, two rounds each. Interface: 7 of 8 first findings confirmed fixed, one partly; that one and five small new
ones were corrected afterwards. Coding rules and code review: all first findings confirmed fixed; the chat problems found in the second round
(corrections, "it", "reopen X and …", ordinary tasks read as projects) were fixed with permanent tests. Security: no
vulnerability; a very long message took 1.6 s and now takes at most 0.17 s. The agents did not check the last corrections again.

Not checked: motion by eye, 200% text, Reduce Motion, other months in History on screen, live Google sync, finishing a real project in the installed app.

## Change default (added after the first install, installed December 24)

`POST /api/projects/{id}/make-default` moves the one default mark in a single transaction and returns every project. A finished or
unknown project is refused (422); choosing the current default changes nothing. Existing tasks stay. No migration.

- An Assistant card for a new task now carries the project it names, and a ChatGPT or Claude list sends the project its card
  shows. Before this, changing the default in between would have saved them elsewhere.
- The Assistant explains which project is the default and where to change it. It does not change it.
- Undoing the creation of a project that has become the default is refused.
- Edge cases: two changes at once, finishing and becoming the default at once, a restart, a project finished in another window,
  only one project, a rename being typed, a project named "Default", typing mistakes, two requests in one message.

## Known limits

- A project can't be planned to finish on a later day. The Assistant says so.
- Reopening from the Assistant has no Undo; finish it again instead.
- Undo and Reopen do not restart a countdown that finishing stopped.
- "Finish the bio project" does not guess "Biology lab"; it offers the open projects as buttons.
