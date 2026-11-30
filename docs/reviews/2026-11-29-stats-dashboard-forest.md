# Stats Dashboard and Forest

November 29, 2026. Worktree `episteme-30`. This change is not committed. No push and no pull request.

## Authorization

On November 29, 2026 the user said “okay, go ahead and execute the plan.” That sentence covers this slice: the Dashboard and Forest switch, the shared day and project filters, History, and the Appearance setting. Six user-owned gates stay open (G-14, G-16, G-18, G-04, G-05, G-06). None were closed or deferred.

No database migration. Timer rules, coins, species, and prices were not changed. Schema stays 26.

## What the page does

Stats opens on Dashboard. A centered switch, labelled “Stats view”, chooses Dashboard or Forest. The daily streak sits under the switch, aligned left, and does not follow the filters. One filter row has the day range, then the projects. The line under that row is “All”, or the chosen project names in statistics order. It updates from the selection, before the filtered numbers return.

This week is the default, Monday through Sunday. This month and This year are the full calendar month and year, including future days. All time runs from the earliest saved day through today. Manual opens a calendar dialog. The first tap selects that day, and the next tap on another day selects the inclusive span. Arrow keys move the focused date. Escape closes the dialog and returns focus to the control that opened it.

Focused, Tasks done, and Missed tasks use the filtered statistics response. Focus per day draws every day in the range. A range longer than 14 days scrolls sideways. The September average line is drawn only for This week, from the unfiltered days. By closed week lists the weeks on that filtered response. History is the saved-session list on the Dashboard, with the same range and projects, and the existing correction editing. By project, Estimates vs actual, and the Recent sessions button are gone.

The Forest view is the existing isometric plot for the trees in that same filter. An empty match shows the empty plot, including the sky. The “ready to grow” message stays only when the forest itself has no trees. Light theme shows a sun. Dark theme shows a moon. Track no longer has a Forest section. Tree shop, streak details, and the small tree inside a saved countdown stay.

Appearance is a Settings section at `#settings/appearance`, after Data. System is the default and stores nothing until a choice is made. Light and Dark set `data-theme` on the document, including a small script in `index.html` that runs before the app paints. The choice is stored in `localStorage` under `bearplans.appearance`.

`GET /api/statistics` with no query is the same response as before. Optional `start`, `end`, and repeated `project_id` filter days, focus, tasks done, missed, and closed weeks. The projects list, the tasks list, and the session count stay unfiltered.

## Checks

- `npm --prefix frontend run typecheck`: passed (`tsc --noEmit`, exit 0).
- Vitest, run from `frontend` so it loaded `vite.config.ts`: 5 files, 77 tests, all passed, in 12.08s. Statistics 11, Forest 9, forestScene 4, Countdown 45, Settings 8.
- `.venv\Scripts\python -m pytest -q -p no:cacheprovider tests/test_statistics.py tests/test_statistics_api.py`: 20 passed in 2.30s. The unfiltered statistics contract test is unchanged and still passed.

Disposable app: http://127.0.0.1:8771/ on the existing temporary data directory. Health returned `{"status":"ok","schema_version":26}`. The server was left running.

In the browser, Stats opened on Dashboard with the switch, the streak, “All”, Focused, Tasks done, the missed caption “No closed week in this range.”, Focus per day, and History. Forest showed the plot and opened a tree’s session. This month kept the same filter and drew November 1–30, including the empty future day. A manual span showed “Nov 23 – 29” and Escape closed the calendar. Appearance offered System, Light, and Dark, with System selected at the start. Track still has Streak details, Tree shop, and the small session tree, and it has no Forest section. Console noise was the known aborted timer and streak requests during navigation, plus Assistant status 503 while Ollama is down.
