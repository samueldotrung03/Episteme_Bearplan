# Read-only CLI readiness: fixture-only groundwork

## Decision and status

**Pass for regression groundwork; production CLI Phase 1 has not started.**

The supplied *BearPlans local AI and CLI assistant plan* sections 2.7, 5.1 and
Phase 0 explicitly preserve the repository gate limit. This snapshot still has
six user-owned trial/alpha gates: G-14, G-16, G-18, G-04, G-05 and G-06. Root
`AGENTS.md` requires a named, informed user exception after being told the count,
or sufficient actual gate closure/deferral, before a new feature build. General
permission to keep working is not recorded here as that exception. No gate was
closed or deferred by this work.

This change adds tests only. It does not add a CLI, HTTP route, tool registry,
entry point, model call, migration, provider, account connection, or behavior
change. It does not expose a read tool directly to a command-line database handle.
The planned CLI must use the running service; the direct domain calls below are
unit tests in a synthetic disposable database, not a proposed CLI architecture.

## Baseline and scope

- Source baseline: `fb56537cedf75b34835dad356557360bac6346e7`, with the already
  reviewed desktop-profile patch retained unchanged in the isolated checkout.
- Backend lane; one new file `tests/test_cli_readiness.py` and this review.
- Existing production code and dependency locks are unchanged.
- Each test gets a temporary synthetic database and empty credential location.
- The new module fails on socket connection, provider request or subprocess launch.
- The combined test command ran under macOS `sandbox-exec` with all network denied.
- No installed app, live database, listening service or provider was contacted.

## Acceptance checks actually performed

The new 45-case regression matrix covers:

1. All six existing read schemas and nine action names are inventoried separately;
   schema descriptions/arguments come from the canonical definitions, with extra
   arguments forbidden.
2. Every read returns JSON-serializable data and changes no logical database
   contents (all schemas, rows and sequences are compared using SQLite dumps).
3. Empty states, bounded task/note output, pagination without duplicate records,
   and service-local day semantics are checked with a fixed UTC instant.
4. All nine write names and undocumented apply/undo/shell/SQL names fail before
   any database access. Every read schema refuses an extra `apply` field, and
   strict type/limit validation is checked before database access.
5. The exact synthetic instruction-like note is returned by `get_task`;
   `list_tasks` and `search_tasks` return its exact bounded prefix. These reads
   make no logical database changes or external calls. This is not a model
   prompt-injection eval.
6. The current HTTP Host guard rejects four remote/rebinding Host examples with
   `400 invalid_host`, using an in-process ASGI client without a server socket.

Commands, run in a fresh isolated checkout on macOS:

```sh
sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  env PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest -q tests/test_cli_readiness.py
# 45 passed in 0.73s

sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  env PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -m pytest -q \
  tests/test_cli_readiness.py tests/test_assistant.py \
  tests/test_assistant_actions.py tests/test_assistant_answers.py \
  tests/test_assistant_carryover.py tests/test_assistant_g06_journey.py \
  tests/test_assistant_specialist_scope.py
# 157 passed in 4.54s, no skips
```

## Not verified and next eligible step

- No CLI currently exists in this baseline. CLI service discovery, error/exit
  codes, offline behavior, JSON stdout, token handling and p95 latency remain
  unimplemented and untested. Do not report these tests as CLI acceptance.
- The 8B/4B model digests, seven baseline model runs, battery checks and actual
  G-06 operator retry were not performed. Mocked tests do not close those gates.
- The complete six-stage `tools/check.py` suite was not rerun for this tests-only
  change. The integrator must run it on the combined candidate before merge or
  release, as repository guidance requires.
- If a named Phase-1 exception is recorded or the gate count is reduced, agree
  the tool gateway contract before implementation. Wrap the existing canonical
  models rather than copying their rules, make every action propose-only, keep
  a single service/writer, and test only disposable services/data.
- Registry changes must retain the existing Assistant schemas and per-specialist
  scope. No service-side behavior may be promoted merely because these static
  and fixture checks passed.

No new gate row is proposed for this fixture-only groundwork; all existing
acceptance gates remain unchanged.
