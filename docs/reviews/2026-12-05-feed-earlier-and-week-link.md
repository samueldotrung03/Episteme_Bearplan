# Feed: earlier this week and Week-view link

5 December 2026. Frontend lane. Started at `f51ea69`. No commit (user commits).

## What changed

Feed now lists unfinished leaf tasks planned on an earlier day of the **current**
Monday–Sunday week, even when they have no deadline, and every Feed row opens
Plan › Week with that day selected.

### Files

- `frontend/src/feedModel.ts` — earlier-this-week grouping, one-row dedup, `feedTargetDay`
- `frontend/src/feedModel.test.ts` — grouping, highlight, last-week exclusion, target day
- `frontend/src/Feed.tsx` — “Earlier this week, not done” section, wood rows, planned day
- `frontend/src/atelier-feed.css` — wood-100 fill, wood-200 border, ink text (light and dark tokens)
- `frontend/src/App.tsx` — Feed click always goes to Week, never Projects
- `frontend/src/WeeklyPlanner.tsx` — `data-task-id` / `data-planned-date`, scroll/focus/brief highlight
- `frontend/src/styles.css` — week-card `planned-card-feed-focus` wood tint only
- `frontend/src/Feed.test.tsx` — earlier list, Enter, Week navigation
- `tests/test_feed_browser.py` — landing order, last-week exclusion, keyboard open, complete-and-gone
- Evidence: `docs/reviews/evidence/2026-12-05-feed-earlier-and-week-link/`

No API, schema or saved-data change. Dark palette tokens were not edited.

## Product decisions

- **Earlier this week** = incomplete leaf with a placement in the **current calendar week** (Monday–Sunday containing `plan.today`) before today, and **no** placement on or after today. Independent of which week the planner is browsing. Planned day shown is the latest such date.
- Data reused: open-week `placements`, B1 `earlier_unfinished` scoped to this week, and closed-week placements when the displayed week is frozen. Same “no plan for today or later” cut as B1, limited to the current week.
- **Last week** follows existing carryover / Today “Earlier unfinished”. Those tasks are not listed on Feed unless they also have a this-week deadline. Verified: “Last week leftover” (planned Sunday 29 Nov) stayed off Feed.
- Dedup, most urgent group wins: overdue → due today → earlier this week → later this week. A task planned earlier **and** due later this week appears once in “Earlier this week, not done”, highlighted (acceptance b). An overdue deadline with an earlier plan stays in Overdue, still wood-highlighted.
- “N tasks today” still counts only incomplete leaves planned for service today. Earlier-day rows are not today’s count.
- Click / Enter: Plan › Week, `selectedDay` = this-week planned day, else this-week deadline, else today. Scroll into view, focus the day’s checkbox (or the day column if the task has no card), brief wood highlight ~1.6s. Projects drawer stays closed.
- Styling: opaque wood-100 fill and wood-200 hairline (DNA: cards stay opaque; hover is a 4% ink tint on wood-100 per `transparency.md`). Existing dark `wood-*` tokens. Stronger wood-400 border under `prefers-contrast: more`.

## Verification

Environment: macOS Darwin 25.6.0 arm64. Disposable data only.

Live app: `BEARPLANS_DATA_DIR=/tmp/bearplans-feed.O0Qfj9`, missing secrets file,
`python3 launch.py --port 8801 --no-browser`. Seeded via `/api` (today 5 Dec 2026,
week 30 Nov–6 Dec). Clicked through light and dark:

| Check | Result |
| --- | --- |
| Yesterday reading (Fri 4 Dec, no deadline) | In “Earlier this week, not done”, wood row, planned Friday |
| Lab and essay (Fri plan + Sun deadline) | Once, in earlier group, wood row |
| Today reading | In “1 task today” only |
| Last week leftover | Absent from Feed |
| Click Yesterday | Plan › Week, Friday selected, card visible/focused |
| Mark Yesterday done, return to Feed | Row gone |
| Enter on Due today quiz | Week, Saturday (today) selected — no placement, deadline is today |
| Dark appearance | Wood fill still readable on dark surface-raised |

Screenshots:

- [feed-light.png](evidence/2026-12-05-feed-earlier-and-week-link/feed-light.png)
- [week-friday-light.png](evidence/2026-12-05-feed-earlier-and-week-link/week-friday-light.png)
- [feed-dark.png](evidence/2026-12-05-feed-earlier-and-week-link/feed-dark.png)
- [week-friday-dark.png](evidence/2026-12-05-feed-earlier-and-week-link/week-friday-dark.png)

Automated:

```text
npm --prefix frontend test          # 369 passed | 1 skipped (370)
npm --prefix frontend run typecheck
python3 tools/check.py
```

```text
PASS            frontend typecheck       0.5s
PASS            frontend tests          14.8s — 369 passed | 1 skipped (370)
PASS            frontend build           0.8s
PASS            backend tests          378.8s — 1215 passed, 1 skipped in 378.19s (0:06:18)
check: all 4 steps passed in 394.9s
```

First full check failed three Feed e2e assertions: `get_by_role("button", name="Week")` also matched “Previous week”, “Back to this week”, “Next week”, “End Week”. Fixed with `exact=True`. Focused rerun: `tests/test_feed_browser.py` 3 passed in 6.02s. Second full check passed.

Intentional test updates:

- `Feed.test.tsx` “a review item opens that task in Plan” now expects Week (Friday selected, card focused), not the Projects drawer.
- `test_feed_browser.py` landing click goes to Week; light/dark test covers earlier group, Previous week then Feed, Enter, complete-and-gone. Clock is pinned to Saturday 5 Dec 2026 so it always has an earlier weekday.

## Verifier fixes

Independent verifier FAIL 5 Dec 2026 (`episteme_bearplan-25`). Two defects, both fixed. No commit.

### Defect 1 — previous/next week leaked into “Earlier this week”

`earlierThisWeekDates` now uses Monday–Sunday of `plan.today`, not `plan.week_start` / `plan.week_end`. Feed grouping, later-this-week deadlines, and `feedTargetDay` stay on the current calendar week while the planner browses another week. Clicking a Feed row from another week navigates back to the week that contains the target day.

Added `feedModel.test.ts` cases for previous-week and next-week plans (leftover stays out; current-week earlier row stays in). Browser test: Plan › Week › Previous week › Feed; Monday lab remains in the earlier list, Last week leftover does not.

### Defect 2 — tests vs week-overview (worker 20)

- `Feed.test.tsx`: selected day is `.week-board .day-column.day-selected` plus any pressed button named Wednesday. Passes with one compact-chip button and with worker 20’s extra day-header button.
- `test_feed_browser.py` at 1280px asserts the selected week-board column (`aria-label` weekday, and `button.week-day-label[aria-pressed=true]` when that button exists). No longer uses the compact “Selected day” group.
- The earlier-this-week e2e pins the service clock to Saturday 5 Dec 2026 via `sitecustomize` in the service subprocess. It never skips on Monday.

### Checks

Own worktree (this change only):

```text
PASS            frontend typecheck       1.0s
PASS            frontend tests          16.8s — 371 passed | 1 skipped (372)
PASS            frontend build           1.2s
PASS            backend tests          373.3s — 1215 passed, 1 skipped in 372.65s (0:06:12)
check: all 4 steps passed in 392.3s
```

Combined tree at `f51ea69` (`/tmp/bp-combo-19`, removed after the run): worker 20 staged diff, then this staged diff, `:(exclude)*.png`.

```text
PASS            frontend typecheck       0.5s
PASS            frontend tests          17.1s — 372 passed | 1 skipped (373)
PASS            frontend build           0.8s
PASS            backend tests          376.5s — 1219 passed, 1 skipped in 375.90s (0:06:15)
check: all 4 steps passed in 394.7s
```

Frontend skip remains `ConnectionPanels.test.tsx`. Backend skip remains `test_timer_clock.py` (Windows). Known flake `test_compact_week_reopen_failure_retry` did not appear.

## Left open

- A Feed row with only a deadline (no this-week placement) selects the deadline day or today; there is no week card to highlight.
- User acceptance of the wood tint and Week jump.

## Suggested commit message

```
fix(feed): surface earlier-this-week work and open it in Week view
```
