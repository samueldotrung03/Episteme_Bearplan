# BearPlans overnight hardening and review handoff

**Base:** [active design-rules checkpoint c966eb6](https://github.com/samueldotrung03/Episteme_Bearplan/commit/c966eb6c4f9e907308ddecc2846e995a00784c5a), two commits above main. No remote branch, pull request, commit, gate change, or modification to Samuel's checkout. The separate patch is intended for a clean worktree at this commit.

## What is in the patch

- [Electron launcher](2026-12-18-electron-launcher-verification.md): only accept complete stdout readiness records, wait for pipes to drain before deciding startup failed, and check lifecycle edge cases with mocked Electron and real streams. No new renderer privileges or network paths.
- [Assistant G-06 regression](2026-12-18-assistant-g06-regression.md): duplicate task clarification, explicit Apply, retry without duplicate writes, stale-proposal rejection, and Undo.
- [Assistant scope and efficiency](2026-12-18-assistant-efficiency.md): enforce each existing specialist's read scope where the tool is actually called. The separate simulation measures repeated request bytes and inference calls, not tokens, caching, accuracy, or speed on a Mac.
- [Neuron-style mind map](2026-12-18-mind-map-design.md): read-only Projects → Map design. Matching project/task IDs, dynamic AND filters, visible ancestor context, no new data store or private AI access. Implementation has not started.

## How the swarm improved the work

Each lane started from the active branch and worked in isolation. Diagnose with disposable data, record the smallest repeatable failure, make a scoped fix, rerun that case, then have a different reviewer try to break it. Save the regression and the failed attempts instead of making the model learn automatically or loosening pass criteria. This review used Astra 6.0 for the lead and the remaining independent reviews; the initial frontend and desktop lanes preceded Samuel's request that all remaining agents use Astra.

## What stays open

- [The gate register](../GATES.md) has five rows owned outright by the user: G-14 Atelier Today, G-16 Earlier unfinished, G-18 within-day ordering, G-04 the seven-day trial, and G-05 carryover/Stats. G-06 Assistant writes is also shared. The [repository gate policy](../../AGENTS.md#open-gates-and-the-limit-on-waiting-work) does not allow a new application slice with more than three user-owned gates. Existing defects and verification can proceed; no gate was closed or deferred. The map was planned, not wired into the app.
- The tracked app has no configured BearPlans MCP runtime. Its bCourses connector is a [direct read-only API](2026-11-01-bcourses-connection.md). The build plan permits MCP only behind a controlled adapter. No outside provider, credentials, subscriptions, or personal database were used.
- macOS packaging, Finder launch, Cmd+Q, local Ollama model quality or latency, and live connected accounts were not tested in the cloud. Use a throwaway data folder first; start with the exact duplicate-title Apply/Undo journey above. Keep the installed local model unless the candidate passes the existing live-model evaluation. An Electron package must be rebuilt on the Mac to pick up changed shell code.

## Integration order once the gates allow it

Start with a read-only, local adapter and a fake catalog with one allowed
resource. Keep the model behind BearPlans' existing tool and proposal
boundaries rather than giving it direct MCP access. The adapter must reject
unknown resources and unexpected payloads; a timeout should mark that source
unavailable without breaking the planner. Do not add real provider credentials,
personal file indexing, or writes in the same slice. Use a fixed set of
synthetic cases and compare direct API versus the adapter for correctness,
latency, and failure recovery before choosing either. Then add only data whose
provenance can be shown alongside a suggested action. For external source
changes, a model can propose; it cannot silently edit or widen its permissions.

## Apply without touching your active checkout

Save the patch outside the checkout and substitute its full download path:

```sh
git fetch origin
git worktree add --detach ../BearPlans-overnight-review c966eb6c4f9e907308ddecc2846e995a00784c5a
git -C ../BearPlans-overnight-review apply --check /path/to/BearPlan-review-c966eb6.patch
git -C ../BearPlans-overnight-review apply /path/to/BearPlan-review-c966eb6.patch
```

Use the [desktop package instructions](../../desktop/README.md) from that
worktree. Keep the first launch on a disposable data directory. Re-run
`node --test desktop/main.test.cjs` to check the stream lifecycle without
having to start the Electron window. Git application, code checks, and a
working browser are not substitutes for Finder launch or installed-model
evaluation.

## UI retests

- [App task-removal test](../../frontend/src/App.test.tsx): holding the task
  request open reproduced the failure. The old wait matched the Projects
  “Done” filter, not the task checkbox. The test now waits for the checkbox
  itself. The isolated App file passed 52/52 before the last type-only
  cleanup. Concurrent runs also showed load-sensitive five-second timeouts;
  no timeout was raised and no production UI behavior was changed.
- [Weekly browser journey](../../tests/test_weekly_browser.py): at 1024 px and
  late in the week, today's five-day window starts Wednesday, so Tuesday is
  intentionally hidden. The test now uses the actual Earlier control to reach
  Tuesday and still asserts five visible days, saves, restart recovery, and
  responsive layouts. The corrected journey passed in 103.49 s on Linux
  Chromium with disposable data. The original run had timed out clicking the
  hidden column.
- Four other targeted browser journeys passed in that original session: two
  Assistant actions journeys, within-day keyboard ordering, and Settings
  credential-form retry. The Assistant journeys used a deterministic router,
  with UI Apply/Undo on a real disposable service. The screenshot included
  in the bundle is from that run, not a native Mac or live-model session.

## Combined verification snapshot (Linux cloud)

| Check | Observed result |
| --- | --- |
| `node --test desktop/main.test.cjs` | **9 passed** on the integrated files. An independent broader stream/lifecycle simulation separately passed 8/8; the two new shutdown cases failed before the fix. |
| Python non-browser suite | **1,174 passed**, 1 Windows-only skip, 94 browser cases deselected. An earlier cold-launch timeout did not recur with a writable package cache and initialized workspace; the specific launcher restart and in-repository-data refusal retest passed 2/2. |
| Assistant targeted tests | **115 passed** in the integration checkout, also independently reproduced. The reviewer additionally exercised 29 synthetic specialist-dispatch cases. |
| Frontend typecheck and build | Passed. |
| Frontend unit rerun with repository timeouts | **418 passed, 1 skipped, 2 five-second Countdown test timeouts** at one worker in the cloud. Both timed-out cases passed 2/2 when re-run together at the default deadline. The whole frontend suite is not claimed green at its default timing. |
| Targeted Chromium browser journeys | Five passed across the original and corrected runs; the corrected weekly journey passed in its entirety. |
| Extension unit/build | **16 passed** and extension build passed. Its end-to-end run could not start the required extension-capable Chrome binary in the cloud. The pinned Playwright browser download was unavailable; the headless fallback used for targeted app journeys does not establish extension support. |
| macOS Electron, installed Ollama, actual account/adapter connections | Not run. |

The code changes are limited to the Electron main process and the
existing Assistant specialist read boundary. UI changes here are tests only.
No release sign-off follows from the counts above.
