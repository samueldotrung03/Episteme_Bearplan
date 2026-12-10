# Week whole-week overview

December 5, 2026. Worktree `episteme_bearplan-20`, branch `ao/dev/task-in-the/root`, started at `f51ea69`.
Not committed. No push and no pull request.

**Verdict:** Pass.

**OS:** macOS (Darwin), verified in Chromium Playwright and the live app on port 8802.

## What “expanded” means

There is no Week expand control. The Week board has two layouts:

| Width | Layout |
| --- | --- |
| Compact, `max-width: 47.5rem` (640 px in tests) | “Selected day” chip row plus **one** visible day column |
| Split / wide, 800 px and up | All **seven** day columns at once |

Before this change, single-day hiding used `max-width: 81.25rem` (~1300 px). Laptop and the primary split width (800 / 1024) still showed only the chosen day, which matches the user’s words: “when we expand it, we should have an overall view for the whole week, not just the day we choose.”

**Decision:** treat “expanded” as leaving compact. Compact keeps the selector. From 800 px the board is a whole-week overview. Selected day is an ink wash plus `aria-pressed` on the weekday header; it does not hide the other days. Today stays the ink pill on the weekday label.

## What changed

| Piece | Files |
| --- | --- |
| Weekday header is a select control | `frontend/src/WeeklyPlanner.tsx` |
| Compact cutoff 47.5rem; selected wash; tighter 7-column gap | `frontend/src/styles.css` |
| Vitest | `frontend/src/WeekActions.test.tsx`, `frontend/src/App.test.tsx` |
| New e2e | `tests/test_week_overview_browser.py` |
| Intentional e2e updates for 7-day laptop / 800+ | `tests/test_wide_layout_browser.py`, `tests/test_weekly_browser.py`, `tests/test_weeks_browser.py` |

`WeeklyPlanner.tsx`: each `.week-day-label` is a button with `aria-pressed` and the existing accessible name (`Monday, Nov 30, 2026`, plus `, Today` when it is today). Clicking it calls `setSelectedDay`. Drag, drop, load text, and completion are unchanged.

`styles.css`:

- Moved `.day-selector { display: grid }` and `.day-column { display: none }` / `.day-selected { display: block }` from `81.25rem` to `47.5rem`. The leftover `81.25rem` block still only tightens `.workspace` columns.
- Atelier selected column: `color-mix(in srgb, var(--color-ink) 5%, transparent)` plus an inset hairline. Compact clears that wash because only one column is on screen.
- Weekday button reset (no accent chrome). Today pill stays ink on the label.
- `.week-board` gap `space-2`, restored to `space-4` from `90rem`.
- Title `overflow-wrap: anywhere` so 7 narrow columns do not overflow.
- While a drag is in progress, card buttons/inputs/labels use `pointer-events: none`. Chrome skips form controls as drag targets; without this, hovering Later on a same-day card fell through to the column and read “same day: no change”.

No Feed, global palette, API, schema, or saved-data change.

## Live click-through (port 8802)

Disposable data: `/tmp/bearplans-week-overview-sFqR`. Secrets file `/tmp/bearplans-no-secrets.env` (does not exist). `python3 launch.py --port 8802 --no-browser`. Today 2026-12-05, week Nov 30 – Dec 6. Seeded one task per day plus a second Tuesday task.

- Light expanded Week: all seven days, titles, done state, estimates, day load (`1 · 45m`, `2 · 50m`, …). Sat 5 is Today (ink pill). Selecting Fri 4 applies the ink wash; Mon–Sun stay visible.
- Dark (Appearance → Dark): same 7-day overview, selected wash, Today pill.
- Later on Tuesday reading: order becomes Tuesday notes, then Tuesday reading.
- Native drag Wednesday → another day: covered in Playwright at 800 px (`week-overview-drag-800.png`). Native within-day reorder: `tests/test_drag_browser.py::test_within_day_reorder_keeps_time_conflict_retries_and_closed_week_is_read_only` at 1440 px after the pointer-events fix.
- Compact 640: selector visible, one day (Playwright `week-overview-640-light.png`). No horizontal overflow at 640 / 800 / 1440.

Evidence: [screens](evidence/2026-12-05-week-whole-overview/).

Console: cancelled `GET /api/planning`, `/api/timer`, `/api/streaks`, `/api/google/changes` (`ERR_ABORTED`) while changing screens. Same pattern as other Plan views; Week still rendered.

## Tests

New:

- Vitest `selecting a weekday keeps every day's tasks on the week board`.
- Playwright `test_week_overview_shows_all_days_when_expanded` at 640 (1 day), 800 light (7), 1440 dark (7).
- Playwright `test_expanded_week_drag_move_and_reorder`: drag Wednesday → Monday at 800; Later reorder on Friday at 1440 dark.

Updated (behaviour intentionally changed):

- `test_wide_layout_browser.py`: `weekSingle` media query `47.5rem` (was `81.25rem`). 640 = 1 day; 800 and up = 7.
- `test_weekly_browser.py` and `test_weeks_browser.py`: laptop 1024 selects via `.week-board button.week-day-label` and expects 7 visible columns.

Existing compact-week tests still use the Selected-day group at 375/640. Native within-day reorder e2e still runs at 1440, now a 7-day board.

## `python3 tools/check.py`

```
PASS            frontend typecheck       0.5s
PASS            frontend tests          13.5s — 363 passed | 1 skipped (364)
PASS            frontend build           0.8s
PASS            backend tests          371.8s — 1217 passed, 1 skipped in 371.14s (0:06:11)
check: all 4 steps passed in 386.6s
```

macOS, disposable `BEARPLANS_DATA_DIR`. The compact-week reopen-failure flake did not appear.

## Open

- Restyle-only: no API / schema / saved-data change. When shared records are consolidated, append this screen’s acceptance check to G-12 rather than a new blocking gate.
- Compact still uses the single-day selector. That is the intended narrow layout.
- `docs/PROGRESS.md` and `docs/COMPLETED.md` were not edited.

## Suggested commit message

```
feat(week): show all seven days in the expanded Week board

Compact (≤47.5rem) keeps the Selected-day chips and one column.
From 800px the week is an overview: every day stays visible, the
chosen day is an ink wash, and drag/reorder still work.
```
