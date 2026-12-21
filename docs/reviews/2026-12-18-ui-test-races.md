# Frontend test-race review — 2026-12-18

Base: `c966eb6c4f9e907308ddecc2846e995a00784c5a` (`design-rules`). Independent checkout and dependencies. No production code, timeout, assertion-scope, or acceptance-gate changes. No commits or push.

## Findings and changes

1. **App removal test: confirmed readiness-query race.** `Projects.tsx` renders the Active/Done filter before the asynchronous project-task request completes. The original `findByText("Done")` could therefore resolve to the filter, not the task, before the subsequent `getByLabelText("Done")`. A controlled diagnostic held `GET /api/tasks?...`: the original text query resolved inside `.projects-task-filter`, the original synchronous label lookup threw, and the checkbox appeared after releasing the request. Diagnostic: 1 passed. The existing removal journey now awaits its actual checkbox by role/name, leaving every explicit-removal, cancellation, parent-completion, and total assertion intact.
2. **Weekly browser journey: confirmed date-dependent navigation assumption.** At a 1024 px viewport the planner shows five days. On Friday, `spanStart(5, 4, null) = 2`, so the visible columns are Wednesday–Sunday. The original Tuesday day-header locator exists but is deliberately hidden by `.wk-day.is-off`. The test now asserts the five-day mode and uses the existing Earlier days control before choosing Tuesday. It retains task identity, completion, move/remove, process restart, retry, narrow/dark, and overflow checks. This was not an inability for a person to reach Tuesday.
3. **Overall five-second frontend-test timeouts: load-sensitive, not fixed by relaxing tests.** The same App cases passed in isolation, but removal exceeded five seconds during a concurrent browser run. The cross-week case varied from 3195 ms to 4323 ms to 4618 ms. This is evidence of execution-load sensitivity, not proof of a product defect or a universally reliable suite. No timeout was changed.
4. **Feed focus-marker failure:** the production highlight expires after 1600 ms (`WeeklyPlanner.tsx`); keyboard focus is independent. The previously reported focused reruns passed, whereas the full-run marker check occurred after several expensive accessibility queries. No production fix is justified by that evidence. No Feed or Countdown edits made.

## Verification

- Original two App cases, serial: 2 passed, 50 filtered (8.39 s).
- Controlled delayed-task diagnostic: 1 passed, 52 filtered (10.12 s). Temporary probe retained only in the test runner evidence, not shipped.
- App suite with awaited actual checkbox: 52 passed (60.52 s). A redundant `exact` option was subsequently removed from the role query because TypeScript rejects it; string role names already match exactly.
- Final typecheck + production build: passed (`npm --prefix frontend run build`), unchanged large-bundle warning.
- Final focused App cases after our browser run ended: 2 passed, 50 filtered (10.71 s), no timeout change. Removal 3266 ms; cross-week 4618 ms.
- Corrected complete weekly assignment/movement/completion/recovery browser journey: **1 passed in 103.49 s** against a disposable real backend and cloud Chromium 158. Screenshots include wide, conflict, five-column laptop, failed-save recovery, narrow, and dark-wide states. Laptop screenshot visually inspected: Tuesday task visible in Mon–Fri span, five columns retained, no horizontal clipping.
- `git diff --check`: passed.

The parent owns aggregate suite results. These scoped checks do not certify native macOS/Electron, real provider connectivity, visual acceptance, or all frontend tests. No user gate is closed.
