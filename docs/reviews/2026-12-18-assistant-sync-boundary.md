# Assistant chat / sync boundary repair

## Scope and acceptance contract

**Review candidate only; not a new Assistant integration or release.** Baseline:
`65171f77d558ef9e0cf58f9efa948ae5180315c3`, tree
`4d03f582994f92d4f1bf47e996b9c9194c946460`, on
`review/dec18-atelier-rewards`. The remote was checked before editing; `main`
remained `7298f8e4658c5ad7f783d4ec17a4b3ac334be345`.

The requested goal is stronger connections between the Assistant and the rest
of BearPlans. This slice repairs an existing isolation defect in that connection:
asking a question or preparing a proposal must not itself request Google sync.
It does not claim that the Assistant can now read every app feature.

Acceptance scenario: with a fake local model and a ready fake Google account,
ask about saved work, clarify a proposed date, or prepare a task change. All
persisted tables must remain identical, the response must keep the existing
source/proposal contract, and no sync nudge or provider construction occurs.
Explicit Apply/Undo and ordinary explicit task saves must retain their existing
sync nudges, durable replay and conflict checks.

Affected production code: only the request middleware in `backend/app.py`.
No route, request/response schema, migration, model prompt, model selection,
read-tool permission, scheduler policy, or saved-data format changes. No new
Assistant capabilities, external connections, account activation, installation,
or main-branch merge is included.

## Current internal connections, verified in source

- `backend/domain/assistant.py` classifies requests with a router that has no
  record tools, then chooses a direct answer or a bounded read specialist.
- `backend/domain/assistant_tools.py` exposes six read tools: day/week plans,
  literal task search, task listing, one exact task, and saved-time summary.
  Exact project names/IDs scope task lookups; duplicate names retain stable IDs.
- Time summaries use saved active time and the latest 31 dated totals, flagging
  truncation. They are not a full historical or live-focus data feed.
- `backend/domain/action_library.py` and `assistant_actions.py` prepare bounded
  task/planning/timer/carryover changes, revalidate before Apply, and retain the
  established replay/Undo rules. Read tools do not mutate.
- Study cards, a general project summary, source-document retrieval and a broad
  cross-system memory graph are not in that six-tool reader. This repair does
  not add them. A separate explicit contract, permission/evidence boundaries
  and scoped implementation would be needed before claiming such integration.
- `backend/platform/ollama.py` is the production local-model boundary. Only
  fake providers were used here; no real model quality or Mac-native Assistant
  evidence was obtained.

These boundaries follow [Local Assistant](../LOCAL_ASSISTANT.md), the
[Assistant action contract](../../.agents/skills/bearplans-assistant-actions/SKILL.md),
and [build-plan AI evaluation](../../BearPlans_Build_Plan.md#8-ai-implementation-and-evaluation).

## Finding and repair

The existing middleware treated every successful non-GET API request outside
its exclusions as a saved change. `POST /api/assistant/chat` uses POST to carry
a prompt, not to save a task. Nevertheless it set `GoogleSyncService._wake`.
If Google were connected, that could initiate an otherwise unnecessary sync.
A trailing-slash redirect could nudge twice. This was reproduced with real HTTP
routing and the existing fake model, without connecting to Google.

The fix excludes only the normalized exact `/api/assistant/chat` path from the
nudge condition. It reuses the existing `_request_path` helper so trailing slash,
query and decoded URL forms cannot reopen this side effect. Other exclusions
and the existing Apply/Undo endpoints remain unchanged.

This is **not** a global ban on Google activity during a conversation. A
previously enabled periodic sync or a separate explicit sync continues under
its existing rules; the chat request simply does not cause an extra one.

## Evidence

Environment: isolated public-repository clone on Linux x86_64; Python 3.12.16,
Node 24.24.0. Dependencies installed into this checkout from the existing lock
files. All database records and model responses were synthetic. TestClient did
not start the separately scheduled poller; the nudge spy called the real nudge
and asserted its actual wake event. Both ready-Google client factories fail the
test if called. No live account, user data, model download or installation.

- New `tests/test_assistant_sync_boundary.py` on the unmodified baseline:
  **16 failed, 3 passed** (1.40 s). All 16 failures were unwanted chat nudges.
- Same tests with the source repair: **19 passed** (1.21 s).
  They cover direct task/plan/time answers, a task specialist with source IDs,
  clarification, proposal, unsupported/multiple requests, greeting, malformed
  prompt, missing model, cross-origin rejection, stale Apply, and six path forms.
  All 42 persisted tables are compared before/after read/proposal requests.
- Explicit Apply, replay, Undo, Undo replay, and ordinary task creation still
  nudge; stale Apply preserves state and does not nudge. Task/planning writes
  remain exclusively on the explicit mutation endpoints.
- Combined relevant regression command: **280 passed** (16.69 s):
  `tests/test_assistant.py`, `test_assistant_actions.py`,
  `test_assistant_answers.py`, `test_assistant_carryover.py`,
  `test_assistant_g06_journey.py`, `test_assistant_specialist_scope.py`,
  `test_assistant_sync_boundary.py`, `test_google_tasks.py`,
  `test_google_controls.py`, `test_google_account.py`,
  `test_google_calendar.py`, `test_google_create_guard.py`,
  `test_google_create_intents.py`, `test_google_reading.py`, `test_study.py`.
- Full `python3 tools/check.py`: **failed at browser availability**, not a full
  pass. Frontend typecheck passed (1.7 s); frontend tests **452 passed, 1 skipped**
  (47.4 s); frontend build passed (2.9 s). Backend: **1299 passed, 50 subtests
  passed, 107 skipped, 2 failed** (163.68 s). Both failures are
  `test_settings_at_actual_chrome_200_percent_zoom[light/dark]`, at
  `launch_persistent_context(channel="chrome")`: Chrome was not installed at
  the channel's expected location. The 107 skips include browser-unavailable
  tests and the existing Windows-only timer-clock test. No browser evidence is
  claimed. The full command stopped before the extension steps (217.0 s total).
- Separate `npm --prefix extension run test:unit`: typecheck and **17 tests
  passed** (1.19 s). Extension e2e was not run after the full-check stop.
- `git diff --check`: passed.

## Remaining checks and handoff

Existing deferred G-06 owner Apply/Undo verification, real local-model evaluation,
and other owner gates remain unverified; this fixture repair passes none of them.
No new owner-facing feature gate is proposed for this existing-contract defect.
No shared progress/gate file is edited from this lane. The integrator should
record the exact final review commit and independent replay before publication.
The source-only repair needs no data migration or data rollback; reverting the
patch restores the earlier (undesired) chat nudge behavior without converting data.


### Independent replay commands

On the exact candidate, with that checkout's own dependencies and built frontend:

```sh
BEARPLANS_DATA_DIR="$(mktemp -d)" .venv/bin/python -m pytest -q tests/test_assistant_sync_boundary.py
BEARPLANS_DATA_DIR="$(mktemp -d)" .venv/bin/python -m pytest -q \
  'tests/test_settings_browser.py::test_settings_at_actual_chrome_200_percent_zoom[light]' \
  'tests/test_settings_browser.py::test_settings_at_actual_chrome_200_percent_zoom[dark]'
```

`tests/conftest.py` forces a nonexistent secrets file for each test. The Settings
fixture creates its own SQLite database, service and free loopback port under
pytest's temporary directory, plus a fresh `chrome-profile`. The two browser
tests hardcode `channel="chrome"`; the usual `BEARPLANS_E2E_CHANNEL` override
cannot select their executable. An independently available supported browser
must be verified by the reviewer, without modifying tests to manufacture a pass
or touching a daily browser profile. These are existing UI checks, not new
Assistant or native-electron scenarios.
