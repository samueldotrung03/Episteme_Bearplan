# Assistant G-06 regression verification — December 18, 2026

## Scope and baseline

- Baseline: `c966eb6` (`origin/design-rules`), the newer active branch above
  main `7298f8e`. Isolated branch: `refine/astra-g06-verification`.
- This is bounded verification of existing G-06 behavior, not a new feature,
  local-model installation, MCP expansion, or acceptance of a user-owned gate.
- No production source, prompt, schema, defaults, saved personal data, credentials,
  shared progress record, or gate register changed. No commit or push made.

## User-visible acceptance scenario

Two projects, School and Research, each contain a task called Review Notes.
A request to plan Review Notes on November 20, 2099 must ask which task, not
silently choose one. Choosing Research must produce a proposal identifying that
project, exact task and day; no mutation occurs before Apply. Apply creates
exactly one placement, including after a lost response and service recreation.
Undo removes that placement, leaves both tasks intact, and also replays safely.
If the chosen task changes before Apply, the request fails with 409 and writes
nothing. The only affected records on a successful path are the new placement
and durable action receipts; test databases and secrets paths are disposable.

## Evidence

Added `tests/test_assistant_g06_journey.py` with two parameterized HTTP journeys:

1. Ambiguous title -> explicit selection -> exact proposal -> Apply -> recreated
   application -> durable replay -> Undo -> Undo replay. Checks all-table
   snapshots before Apply and around replay, plus original task rows afterward.
2. The same ambiguity/proposal flow, then an intervening task edit -> stale Apply
   returns HTTP 409 with no mutation and no placement.

These exercise the real FastAPI routing, grounding, action library, sufficiency
checks and SQLite persistence, using a deterministic fake router. A recreated
FastAPI application is not a process crash/restart or a Mac Electron launch.

Command (Linux cloud, Python 3.12.16, isolated venv installed from repository lock):

```sh
.venv/bin/python -m pytest -q \
  tests/test_assistant_g06_journey.py tests/test_assistant_actions.py \
  tests/test_assistant.py tests/test_assistant_answers.py \
  tests/test_assistant_carryover.py tests/test_deadline_not_past.py
```

Result: **114 passed in 14.25 seconds**. No test failures or skips in this run.
`git diff --check` passed. The coordinator's combined integration verification
must include the new test before merge; this lane did not run the full frontend,
Python/browser and extension `tools/check.py` sequence.

## Existing local-AI boundaries verified by source and passing fixture tests

- Ollama transport is pinned to `http://127.0.0.1:11434`, disables environment
  proxies and redirects, bounds responses, and never downloads models.
- Each model request checks installed model membership, rejects remote/cloud
  configurations, and requires tool capability. Explicit clarification choices
  and Apply/Undo do not need a new model inference.
- The router classifies without tools; grounded code resolves exact records;
  specialists hold only read tools; changes remain proposals until Apply.
- Direct answers still require the initial router/model, despite not requiring
  a second specialist inference. They are not an offline fallback when Ollama
  is unavailable.
- A new Qwen variant is not automatically accepted as a safe daily-write model
  merely because it runs. The build/review plans require the 30-case live-model
  evaluation and target-Mac responsiveness evidence when model/prompt/tools change.

## Still unverified

G-06 remains open for the user's real interface walkthrough. No local model was
available in this cloud environment; no live Ollama requests or model download
were attempted. This test does not prove live classification, the 30-case model
gate, Mac performance under inference, Electron/macOS hardware readiness, or any
real-account provider connection. MCP and the proposed neuron-style map remain
separate scope; no new integration was introduced here.

Suggested commit, if authorized after integration checks:
`test: cover G-06 duplicate-title apply and undo HTTP journey`

Pathspec: `tests/test_assistant_g06_journey.py`
`docs/reviews/2026-12-18-assistant-g06-regression.md`
