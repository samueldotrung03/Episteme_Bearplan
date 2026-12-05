# No data recorded empty states

December 4, 2026. Worktree `episteme_bearplan-13`. This change is not committed. No push and no pull request.

macOS (Darwin). Disposable app: `BEARPLANS_DATA_DIR=/var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/tmp.IQLyH7Xc73`, `python3 launch.py --port 8783 --no-browser`. Health: `{"status":"ok","schema_version":26}`. URL: http://127.0.0.1:8783/.

## What changed

Recorded-data panels that can be empty now share one heading, **No data recorded**, plus one short hint. Loading stays `role="status"`. Errors stay `role="alert"`. Empty is static copy with neither role, so those three states stay distinct.

New shared component:

- `frontend/src/EmptyState.tsx` — `NO_DATA_RECORDED` plus `EmptyState({ hint, className })`
- `frontend/src/EmptyState.test.tsx`
- `frontend/src/styles.css` — `.empty-state`, `.empty-state-title`, `.empty-state-hint` using existing Atelier tokens (`--color-surface`, `--color-ink`, `--color-ink-muted`)

Wired in:

| Screen | Component | Hint |
| --- | --- | --- |
| Track → Streak details | `DailyStreak.tsx` | Finish a focus session to start your streak. |
| Track → Tree shop → Recent coin activity | `Shop.tsx` | Finish a focus session to earn coins. |
| Track → Tree shop catalog fallback | `Shop.tsx` | Species will appear here once the shop is ready. |
| Stats → Focus per day (this week) | `Statistics.tsx` `FocusChart` | Start a timer on Today and each day’s minutes appear here. |
| Stats → Focus per day (other ranges) | `Statistics.tsx` `FocusChart` | Saved focus in this range will appear here. |
| Stats → History | `Corrections.tsx` | Saved sessions in this range will appear here. |
| Stats → Forest | `Forest.tsx` | Finish a focus session to grow your first tree. |
| Plan → Projects → Done | `DoneView.tsx` | Complete a task to see it here. |
| bCourses → upcoming / no due date | `BCourses.tsx` | New upcoming assignments appear here after a sync. / Assignments without a due date appear here after a sync. |
| bCourses → no followed courses | `BCourses.tsx` | Choose courses in Settings to see their assignments. |
| Settings → bCourses course list | `BCourses.tsx` | Choose Sync now to load your bCourses course list. |
| Settings → Google calendars | `Google.tsx` | Choose Refresh calendars to read your calendar list from Google. |

`FocusChart` hides the plot when every day is 0 minutes, so a flat zero chart is not shown without the message. `atelier-stats.css` `.atelier-stats-chart-empty` is now margin only.

`App.test.tsx` waits for focus after Keep-draft (`requestAnimationFrame` restore) so the extra empty-state DOM does not flake the Projects drawer test.

## Product decisions

- EmptyState has no `role="status"` and no `role="alert"`.
- Streak details count as empty when `current_streak` is 0 and every day has `active_microseconds` 0. The compact 0-day streak in the Track footer stays as a live readout.
- Tree shop catalog is always present on a new store (Pine owned). Empty recorded data there is coin history. When `recent_entries` is empty, that `<details>` opens so the message is visible without an extra click.
- Forest with trees that the Stats filter excludes still shows the empty plot and sky (search-like no-match). The shared empty state is only when the forest itself has no trees.
- Today/Week “nothing planned”, DayCalendar, and empty CalendarEvents days stay as they were. Those are planning/setup surfaces, not recorded-data lists.
- bCourses/Google with no token stay on their setup rows. EmptyState is for a configured connection with an empty list.
- Stats tiles may still show `0 min` / `0 of 0 planned` / `—` for Missed. Those are summary figures. The chart and History list use EmptyState.
- Assistant and the app header were not touched.

## Browser click-through (port 8783, disposable data)

Light and dark via Settings → Appearance. Evidence: `docs/reviews/evidence/2026-12-04-no-data-empty-states/`.

| Surface | Screenshot |
| --- | --- |
| Track → Streak details (light) | `track-streak-details-light.png` |
| Track → Streak details (dark) | `track-streak-details-dark.png` |
| Track → Tree shop coin history (light) | `shop-coin-history-light.png` |
| Track → Tree shop coin history (dark) | `shop-coin-history-dark.png` |
| Stats → Focus per day + History, this week (light) | `stats-focus-chart-week-light.png`, `stats-history-light.png` |
| Stats → Dashboard (dark) | `stats-dashboard-dark.png` |
| Stats → Focus per day, this month (dark) | `stats-focus-chart-month-dark.png` |
| Stats → Forest (light) | `stats-forest-light.png` |
| Stats → Forest (dark) | `stats-forest-dark.png` |
| Plan → Projects → Done empty (light) | `plan-done-light.png` |
| Plan → Projects → Done empty (dark) | `plan-done-dark.png` |
| Plan → Projects → Done with a completed task (dark) | `plan-done-with-data-dark.png` |
| bCourses, no token (setup, not EmptyState) | `bcourses-setup-light.png` |
| Settings → Google, not set up (setup, not EmptyState) | `google-setup-light.png` |

Acceptance:

- (a) Brand-new data: Streak details shows “No data recorded” / “Finish a focus session to start your streak.”
- (b) Every other recorded-data empty area above shows the same heading. Configured-empty bCourses assignment lists and Google calendars are covered by vitest; a disposable folder has no token, so the live pages show setup copy instead.
- (c) Completing “Empty-state sample” in Inbox removed the Done empty message and listed the task. Vitest covers with-data for streak, forest, shop coin history, stats chart, and corrections.
- (d) Loading copy (`Loading daily streak…`, `Loading statistics…`, `Loading forest…`, `Loading coins and species…`, `Loading completed tasks…`) uses `role="status"`. Failures use `role="alert"`. EmptyState uses neither.

No live 1-minute focus session was saved in the disposable folder, so streak/forest/stats with-data in the running app is from tests, not a finished countdown.

## Checks

Frontend tests were run from this worktree on macOS.

```
python3 tools/check.py --fast
```

```
BearPlans checks (fast); disposable data: /var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-check-gok_ox47/data
PASS            frontend typecheck       0.5s
PASS            frontend tests          12.6s — 338 passed | 1 skipped (339)
PASS            frontend build           0.7s
PASS            backend tests (fast)    93.1s — 1132 passed, 1 skipped, 80 deselected in 92.51s (0:01:32)
check: all 4 steps passed in 106.9s
```

Also: `npm --prefix frontend test -- src/Shop.test.tsx src/EmptyState.test.tsx` — 16 passed.

Full `python3 tools/check.py` (earlier, before the last Shop test) failed 8 Playwright e2e tests. Chromium launched. Failures are pre-existing locators from the Stats/Forest move, not this empty-state copy:

- `open_track_panel(..., "Forest")` — Track’s “More on Track” group is only Streak details and Tree shop.
- `get_by_role("button", name="Recent sessions")` — History lives on Stats.
- Statistics `heading` level 2 “Stats” — the Statistics region has the Dashboard/Forest switch, no h2.

The statistics e2e snapshot already showed the new empty copy on Focus per day and History. Those 8 tests were not updated here (out of this slice). `--fast` is the recorded pass.

## Left open

- Playwright e2e still looks for Forest and Recent sessions on Track.
- Configured-empty bCourses/Google lists were not clicked in the disposable app (no token, no real Canvas/Google).
- Compact streak, Today/Week empty planning copy, and CalendarEvents empty days were left unchanged on purpose.

## Suggested commit message

```
feat(frontend): show No data recorded empty states

Share EmptyState across streak, stats charts, history, forest, done,
shop coin history, bCourses lists, and Google calendars. Keep loading
and error copy on status/alert roles.
```
