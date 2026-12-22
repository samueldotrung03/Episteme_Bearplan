# R0 infrastructure verification · 2026-12-21

## Scope and ownership

Base `d0255f5` on `codex/r0-infrastructure`, macOS 26.6.2, Python 3.13.15 and Node 24.21.0. Main is reserved for Claude. No frontend, browser test, production logic, route, migration, provider, secret or user data changes. This lane review is the handoff to the sole main writer.

The trial and alpha blocking tables contained zero User rows before R0. Previous deferrals remain unverified. The user authorized parallel coding workers for the master plan in this session (“Use as much as coding workers as you need for each tasks  from the master developement plan”). This changes worker capacity, not gate or merge authority. Two GPT-6 Astra Medium workers each owned one file at the same base in separate worktrees. Another performed read-only review. Integration used exact file copies on the backend branch. No commit or merge.

| Package | Actual evidence and scope |
| --- | --- |
| R0a | Refreshed the backend checkout's own environment with `.venv/bin/python -m pip install -q -r requirements-dev.lock` (FSRS had been missing), `npm --prefix frontend ci --no-audit --no-fund` and the equivalent for extension. Fresh disposable `open_database` reported schema 28, integrity_check ok, foreign_key_check empty. Existing startup, migration, task capture, calendar, source proof, Assistant, Study, CLI and timer tests retained. Feed and job helper remain existing features, with no new live provider claims. |
| R0b | Recovery worker on `codex/r0-recovery` added `tests/test_infrastructure_restore.py`. A live backup of a planned leaf, unresolved timer and rated card survives restore and two service reconstructions. Assert row equality, rating replay after edit, changed-key conflict, no additional time during the gap, explicit finish at 7.25 seconds, one award and unchanged source. Separate assertion in `tests/test_chain.py` compares Track and legacy qualification on identical records. |
| R0c | Offline worker on `codex/r0-offline` added `tests/test_infrastructure_offline.py`. A denied network/model/subprocess journey creates a task, moves the placement, reopens SQLite and replays the original receipt without reverting the move. Separate `test_assistant_sync_boundary.py` verifies read-only Assistant requests do not initiate sync. Manual writes retain existing sync behavior. CLI and source proof fixtures cannot certify live credentials. |

## Verification

Worker environments required network approval for the locked packages after sandbox DNS failures. The offline test's initial fake auth lacked account_binding and was corrected. Each worker ran its own file via `.venv/bin/python -m pytest -q`, one pass apiece. Independent static review found no blocker in either new file.

- `.venv/bin/python -m pytest -q -rs tests/test_infrastructure_restore.py tests/test_infrastructure_offline.py tests/test_assistant_sync_boundary.py tests/test_cli_readiness.py tests/test_source_proof.py tests/test_local_cli.py tests/test_chain.py tests/test_study.py tests/test_timer_restart.py` passed 138 tests and 50 subtests.
- `.venv/bin/python -m pytest -q -rs -p no:cacheprovider -m 'not e2e'` passed 1,348 tests and 50 subtests, 108 deselected, one Windows-only skip. After strengthening the streak comparison, `.venv/bin/python -m pytest -q -p no:cacheprovider tests/test_chain.py tests/test_streaks.py tests/test_infrastructure_offline.py tests/test_infrastructure_restore.py tests/test_assistant_sync_boundary.py` passed all 77.
- `npm --prefix extension run test:unit` passed 17. `npm --prefix extension run test:e2e` passed 9 with disposable data and evidence.
- `.venv/bin/python -m pytest -q -p no:cacheprovider tests/test_forest_scene_browser.py::test_a_dense_forest_keeps_every_tree_readable` failed independently in 39.28s. In a 640 × 900 dark viewport with 24 trees, Plot 7's SVG highlight intercepts the click on Plot 1. Frontend owner should check the actual hit area and retain keyboard, popup and pointer coverage. No forced click or skipped test.

The two new cases exercise reconstructed services and request handlers. They do not certify physical Mac sleep, actual network loss with background polling, operator restore, providers, live model evaluation or owner acceptance.

## Full baseline and disposition

`python3 tools/check.py` ran against the isolated backend worktree. This baseline collected tests before the two worker files and the chain assertion were integrated. The combined new cases were checked separately above.

```text
PASS            frontend typecheck       1.3s
PASS            frontend tests          32.5s — 479 passed | 1 skipped (480)
PASS            frontend build           2.2s
FAIL (exit 1)   backend tests         1365.5s — 1 failed, 1453 passed, 1 skipped, 50 subtests passed in 1364.27s (0:22:44)
FAILED tests/test_forest_scene_browser.py::test_a_dense_forest_keeps_every_tree_readable - playwright._impl._errors.TimeoutError: Locator.click: Timeout 30000ms exceeded.
check: FAILED at 'backend tests' after 1401.5s
```

Frontend skip is the existing placeholder in ConnectionPanels.test.tsx. Python skip requires Windows. Extension steps were run separately because the full runner stops on failure.

**Fail for integrated R0 readiness.** Backend regressions pass. No product code changed. Keep R1 pending. Proposed gate for main writer, without ID — Agent (frontend), blocks integrated review. Reproduce the 24-tree hit-target conflict above (about one minute), repair and demonstrate opening the intended Plot 1 popup at all three test widths. Recheck the combined candidate with `python3 tools/check.py` on the branch and after authorized integration on main. No new user-owned acceptance gate. Leave existing deferred checks unchanged.
