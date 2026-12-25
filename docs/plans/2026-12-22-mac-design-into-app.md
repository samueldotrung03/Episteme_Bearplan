# Mac Design Into the App: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: a plan only (Dec 22). No app code changes until the user approves it and answers the decisions below.**

**Goal:** Make the running BearPlans app match the Mac designs in Figma, one screen at a time, without losing any feature or saved data.

**Architecture:** The app already has the Atelier colours, type, top tabs, data and error handling, so this is a layout and wording change to existing React screens. One shared piece is new: a row that keeps its extra actions in a menu. Every request to the backend stays as it is.

**Tech Stack:** React 19, TypeScript, Vite, the Liquid Glass kit already in `frontend/src/components/liquid-glass/`, plain CSS files per screen, Vitest, Playwright through pytest, Electron for the Mac window.

**Spec:** Figma file `Sxhit2hudslGGvwqkxpX8G`, page "macOS 27" (`214:5`), and "macOS 27 Figma design" in [PROGRESS](../PROGRESS.md), which lists each screen's differences and undrawn states. Read both.

## Decisions for the user

Each has a default. Approving the plan accepts the defaults.

1. **Glass buttons stay.** Figma shows flat Mac-style buttons; the app has the Liquid Glass kit the user chose earlier. Default: use the Figma layout, sizes and wording, and keep the glass controls.
2. **Row actions move into a "…" menu.** Rows on Today, Week and Projects show their buttons when pointed at or focused with the keyboard. Right-click opens the same menu. On touch screens the buttons always show. Default: yes, as drawn.
3. **Nothing disappears just because a sample left it out.** Default: keep everything under "Kept although not drawn".
4. **Starting despite waiting checks.** Seven owner checks are waiting: G-14, G-16, G-18, G-04, G-05 and G-06, deferred on Dec 18 for that build only, and G-20, deferred separately. This is a new build, so the project rule needs the user's own go-ahead after hearing that number.

### Kept although not drawn

| Screen | Kept, and where it goes |
| --- | --- |
| Today | Drag handle, Earlier and Later (menu), bCourses badges, Completed disclosure, Earlier unfinished, "Open timer" on the running task |
| Week | Due list, closed-week history and its read-only view, drag states, 1/3/5-day views, Move or remove (menu), "Add as task" on events, time zone line |
| Track | Ready, paused, saving, recovery, failed and finished states; hidden rewards |
| Projects | Done list, notes under a task, bCourses badges, planning controls (menu), drafts |
| Feed | Loading, errors, "Nothing due this week", the "syncing" line |
| Study | Unconfirmed-save recovery, edit conflict, archived cards, character limits near the limit |
| Stats | Streak tile, Missed explanation (behind an info disclosure), corrections and their history, Manual dates |
| Assistant | Clarifying questions, sources, unverified-result messages, "cannot be undone" warnings, no-model message, chat rename |

## Global Constraints

- No API, schema or saved-data change. If a step seems to need one, stop and ask.
- Never edit `frontend/src/components/liquid-glass/`; style it with props, `className` and CSS.
- `DESIGN_RULES.md` applies. Text contrast at least 4.5:1, controls 3:1, 200% text fits, visible focus, touch targets 44 x 44, Reduce Motion respected.
- Widths checked: 390, 640, 1280. Light and dark at each. The page column stays 1080 px.
- One accent-filled button per view. Sepia notes are lower case with no final period.
- Keyboard shortcuts are listed only in Settings › Shortcuts.
- Accessible names keep the task's title, for example `Start Problem set 6`.
- Tests keep the behaviour they protect; only layout and wording assertions change. Never skip or delete a test to get green.
- Disposable data only. Each task ends with the "Every task" steps below.

### Every task ends with

- [ ] `npm --prefix frontend run typecheck`, `npm --prefix frontend test` and `npm --prefix frontend run build` pass.
- [ ] The task's named browser tests pass, then `python3 tools/check.py` passes.
- [ ] Screenshots at 1280, 640 and 390, light and dark, compared with the Figma nodes named in the task and saved under `docs/reviews/evidence/2026-12-22-mac-design/`.
- [ ] A row is added to G-12 in `docs/GATES.md`, `docs/PROGRESS.md` and `docs/COMPLETED.md` are updated, and the work is committed. The app works after every task, so work can stop after any of them.

## Review Focus

The inputs the samples do not show that are most likely to bite, each pinned by a test in the task named.

1. **No mouse:** a touch or keyboard user must reach every action that hover reveals (Task 1).
2. **Long names:** a 120-character task title wraps, and never pushes Start or the menu off the row (Task 1; page title on Track, Task 4).
3. **A menu open when data refreshes:** the menu closes or keeps acting on the same task, never on another (Task 1).
4. **An unconfirmed save or Assistant result:** the warning stays visible after the wording is shortened (Tasks 7 and 9).
5. **Hidden rewards:** no tree, streak or shop control returns through the new layouts (Tasks 4 and 8).

## Files

| File | Change |
| --- | --- |
| `frontend/src/RowMenu.tsx`, `RowMenu.test.tsx`, `atelier-rows.css` | New. The "…" menu and the reveal rule |
| `frontend/src/App.tsx`, `atelier-frame.css`, `atelier-today.css` | Plan heading; imports stay in `main.tsx` |
| `Today`, `WeeklyPlanner`, `Countdown`, `Projects`, `Feed`, `Study`, `Statistics`, `Corrections`, `Forest`, `Assistant` (`.tsx`) and their existing CSS | One screen per task |
| `desktop/main.cjs`, `desktop/main.test.cjs` | Mac window toolbar only |

---

### Task 0: Starting point

- [ ] Merge the latest `origin/main` into the working branch. On Dec 22 it was two documentation commits ahead.
- [ ] Create `.venv`, install `requirements-dev.lock`, and run `python3 tools/check.py` before any change. Record the result. On Dec 22 the typecheck passed and the unit tests gave 479 passed, 1 skipped; build and backend/browser tests were not run.
- [ ] If the baseline fails, report it before starting Task 1.

### Task 1: The row menu

**Files:** create `RowMenu.tsx`, `RowMenu.test.tsx`, `atelier-rows.css`; import the CSS in `main.tsx` after `atelier-today.css`.

**Interfaces, used by Tasks 2, 3 and 5:**

```ts
export type RowMenuItem = { label: string; onSelect: () => void; disabled?: boolean; separatorBefore?: boolean };
export function RowMenu(props: { label: string; items: RowMenuItem[]; disabled?: boolean; open?: boolean; onOpenChange?: (open: boolean) => void }): ReactNode;
/** Opens the row's menu on right-click. Ignores text fields, links and selected text. */
export function useRowMenu(): { open: boolean; setOpen: (open: boolean) => void; onContextMenu: (event: React.MouseEvent) => void };
```

CSS: `.row-reveal` holds actions that are transparent until the row (`.has-row-reveal`) has `:hover`, `:focus-within` or an open menu. Use `opacity`, never `display: none`, so the keyboard reaches them. Under `(hover: none)` they always show.

- [ ] Write failing tests:
  - `opens from the button and runs the chosen item`: click "More actions for Essay", choose "Edit"; `onSelect` is called once and focus returns to the button.
  - `opens on right-click but not inside a text field`.
  - `closes when its row is removed`: rerender without the row; no menu remains.
  - `a disabled item cannot be chosen`.
- [ ] Run `npx vitest run src/RowMenu.test.tsx`; expect failure because the module is missing.
- [ ] Implement with `GlassDropdownMenu` (controlled `open`) and `GlassDropdownMenuTrigger asChild` around a plain 32 px button, 44 px touch target. A plain trigger avoids one WebGL surface per row.
- [ ] Add `tests/test_row_menu_browser.py`: with a touch context the actions are visible without hover; with Tab the hidden actions become visible; a 120-character title keeps the actions inside the row at 390 px.
- [ ] Run both test files; expect a pass. Finish with the "Every task" steps.

### Task 2: Plan heading and Today

**Design:** `229:110`, `229:291`. **Files:** `App.tsx` (`planHeading`, `weekNavigation`), `Today.tsx`, `atelier-today.css`. **Browser tests:** `test_today_browser`, `test_plan_header_browser`, `test_drag_browser`.

- Page title is the date (`Tuesday, December 22`), or the range on Week (`December 21 – 27, 2026`). Keep the ids `planning-heading` and `planning-context` and a visually hidden "Plan" in the heading, so focus and screen readers still work.
- Today | Week sits top left, Add task top right; the summary stays below the title.
- Events and Tasks fill the left, the focus card (296 px) the right; at 900 px and below they stack in today's order.
- `TodayRow`: Start shows on the focused row and otherwise on hover. Menu: Start, Move earlier, Move later. The drag handle uses the reveal rule.

- [ ] Update failing tests: `the Plan heading names the day`, `Start is reachable by keyboard on every row`, `Move later is in the row menu and saves the order`, `a completed row has no menu`.
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 3: Week

**Design:** `233:302`, `233:533`. **Files:** `WeeklyPlanner.tsx`, `WeekActions.tsx`, `atelier-week.css`. **Browser tests:** `test_weekly_browser`, `test_week_overview_browser`, `test_compact_week_tasks_browser`, `test_week_footer_browser`, `test_weeks_browser`, `test_drag_browser`.

- Open week: the counts and a slim progress bar replace the "Weekly completion" sentence, whose text becomes the bar's accessible name. A closed week keeps its full note.
- Day card: weekday, number, "Today" pill, `5 · 2h 35m`, `3 events` disclosure, tasks. Today's card has the accent outline. Empty days say "Nothing planned".
- `PlannedCard`: checkbox, title, then `Project · 50 min`. A due date is added when there is one. Menu: Start tracking, Earlier, Later, Move or remove…; the last opens the existing `PlacementActions` form under the card, unchanged.

- [ ] Update failing tests: `the events disclosure reads "1 event" and "3 events"`, `Move or remove from the menu changes the date`, `a closed week shows no menu and keeps its history note`, `the progress bar names completed and total`.
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 4: Track

**Design:** choose `235:554`, `235:916`; running `235:755`, `235:1117`. **Files:** `Countdown.tsx`, `atelier-track.css`. **Browser tests:** `test_timer_browser`, `test_timer_eligibility_browser`, `test_m2_recovery_browser`, `test_streaks_browser`, `test_shop_browser`, `test_rewards_visibility_browser`.

- Choosing: timer card left, "Up next on Today" and the task picker right; stacked at 900 px and below, timer first.
- Running: the task name is the page title, with "Track" as visually hidden text before it. It wraps to at most three lines.
- Streak details and Tree shop sit beside the title. Their panels open directly below the header. With rewards hidden, the first reads "Focus activity" and the shop is absent, as today.
- "Refresh task choices" goes. Call `onRefreshTasks` each time Track becomes visible; if the plan failed to load, show the error with a Retry button.
- Timer logic, recovery and request order do not change.

- [ ] Update failing tests: `opening Track refreshes the task choices once`, `a plan error offers Retry`, `a running session is titled with its task`, `hidden rewards shows no shop or tree`, `a 120-character title does not cover the buttons`.
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 5: Projects

**Design:** list `238:825`, `238:1184`; editor `238:1027`, `238:1384`. **Files:** `Projects.tsx`, `atelier-projects.css`. **Browser tests:** `test_project_controls_browser`, `test_compact_project_tasks_browser`, `test_project_list_scroll_browser`, `test_add_task_disclosure_browser`, `test_bcourses_browser`.

- Header: project count, Active | History (named Done until December 24), Add project, Add task (accent). Panel head: name, `1 of 4 done`, Rename.
- `ProjectTaskRow`: title, then `Due Dec 23 · 50 min · Planned today`. On hover or focus: Start, Edit and the menu, which holds Add subtask and the planning actions. Notes stay under the row in at most two lines, with the full text in the editor.
- A parent's progress bar sits at the right of its row. Subtasks are indented.

- [ ] Update failing tests: `Start, Edit and the menu name their task`, `Add subtask opens from the menu and returns focus to it`, `planning a task from the menu saves its date`, `a parent task has progress and no Start`, `a completed task shows only its checkbox and title`.
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 6: Feed

**Design:** before `244:1654`, `244:1939`; after `244:1785`, `244:2070`. **Files:** `Feed.tsx`, `atelier-feed.css`. **Browser test:** `test_feed_browser`.

- The visible count is the number of rows listed on the page (`5 tasks to review`, `1 task to review`), hidden when there are none. The existing screen-reader summary counts today's tasks, so do not reuse it for this.
- Rows end with an arrow (`aria-hidden`). No sepia edge.
- Results: one block per service. Synced shows `Synced at 11:32 AM`; not connected shows Open Settings; an error shows the service's own message.

- [ ] Update failing tests: `the count matches the rows and is singular for one`, `each service reports its own result`, `one service failing does not hide the other's success`, `Open Settings leads to connections`.
- [ ] Implement, then run the named test and the "Every task" steps.

### Task 7: Study

**Design:** review `241:1228`, `241:1505`; cards `241:1342`, `241:1619`. **Files:** `Study.tsx`, `study.css`. **Browser test:** `test_study_browser`. This does not close G-20.

- `2 cards due now` under the title; Review | Cards at the right as one switch, using the same control as Today | Week.
- Review card: question, answer, four ratings in a row (two by two at 640 px and below), "Your rating sets when you see this card next". The tagline becomes the sepia note.
- Cards: editor left, saved cards right. Edit and Archive use the reveal rule.
- The recovery note shows only while a save is unconfirmed. The character limit shows from 90% of the limit.
- Refresh buttons go. Refresh when the window regains focus, but never while an answer is revealed, a save is running or a draft has text. Errors keep their Retry buttons.

- [ ] Update failing tests: `an unconfirmed save keeps its note and Retry same save`, `window focus does not replace a revealed answer`, `window focus keeps a draft`, `the limit appears at 900 of 1,000 characters`, `Archive is reachable by keyboard`.
- [ ] Implement, then run the named test and the "Every task" steps.

### Task 8: Stats and Forest

**Design:** dashboard `243:1400`, `243:1770`; forest `243:1656`, `243:2024`. **Files:** `Statistics.tsx`, `Corrections.tsx`, `Forest.tsx`, `atelier-insights.css`. **Browser tests:** `test_statistics_browser`, `test_corrections_browser`, `test_forest_browser`, `test_forest_scene_browser`, `test_rewards_visibility_browser`.

- Time, project and Dashboard | Forest controls sit beside the title and wrap below it when narrow. "This week" stays the default.
- Summary keeps every current tile, including Streak.
- Chart: solid accent bars, a side scale using `chartScale` from `statsModel.ts`, dashed goal line, day labels as now. Values on bars stay for ranges of 14 days or fewer. Bars keep keyboard focus and their exact time.
- Focus per day (left) and Top projects (400 px, right), then Sessions and By closed week. One column at 900 px and below.
- By closed week starts open. "How missed is counted" is a closed disclosure holding today's explanation word for word.
- Sessions: `Project · Today, 11:05 AM`, minutes, Correct through the reveal rule. `SavedSession.project_name` already exists.
- Refresh buttons go only where the screen already reloads on window focus; otherwise add that reload, not during a correction. Errors gain a Retry button, and their text stops naming the removed buttons ("Use Refresh forest", "Refresh saved sessions").

- [ ] Update failing tests: `the scale has a top at or above the tallest bar and the goal`, `the missed explanation can be opened`, `Correct is reachable by keyboard and opens the same editor`, `window focus does not close an open correction`, `hidden rewards shows no Forest or Streak` (match today's behaviour in `test_rewards_visibility_browser`).
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 9: Assistant

**Design:** start `247:1872`, `247:2167`; chat `247:1999`, `247:2294`. **Files:** `Assistant.tsx`, `atelier-ask-screen.css`. **Browser tests:** `test_assistant_browser`, `test_assistant_actions_browser`.

- Chats and conversation fill the window height; the question box stays at the bottom. The transcript scrolls inside its panel. At widths where the app hides the chat list today, the Chats button stays.
- Start: "What do you want to know?" and the three suggestions, centred. Search shows once a chat exists.
- Change card: server summary as the title, then `Not applied yet`, followed by `presentation.detail` when it is not empty and the "cannot be undone here" sentence when it applies. All unverified-result messages stay word for word.
- Sources start closed: `1 record used`, `5 records used`, counting distinct items across every source's list. When no source has a list (saved time, Study queue), keep today's `Sources used · N`. The opened panel ends with the model and seconds. `Sources · none matched` stays visible.
- Rename is a button. The pencil in the chat list uses the reveal rule.

- [ ] Update failing tests: `a timer change still says it cannot be undone`, `an unverified result keeps its full warning`, `sources start closed and list their records`, `search appears after the first chat`, `Escape still stops an answer`.
- [ ] Implement, then run the named tests and the "Every task" steps.

### Task 10: The Mac window

**Design:** the toolbar on every window. **Files:** `desktop/main.cjs`, `desktop/main.test.cjs`, `atelier-frame.css`, `App.tsx`.

- On macOS only: `titleBarStyle: "hiddenInset"`, with the window's own traffic lights beside the tabs. Other systems and the browser keep the current bar.
- The page needs to know it is in the Mac window without a preload script: the desktop shell loads the service URL with `?window=mac` (`serviceUrl` itself stays without it, since the external-link rule compares against it); `App.tsx` reads it once, keeps it in `sessionStorage` and sets `data-window="mac"` on the root element.
- Under `[data-window="mac"]`: the bar is sticky and 52 px high, leaves 84 px at the left for the traffic lights, hides the word BearPlans visually, and is a drag region (`-webkit-app-region: drag`) with links and buttons excluded. The live timer bar sticks below it.

- [ ] Write failing tests: window options on macOS and elsewhere, the query on the loaded URL, and that the external-link rules still hold; in the browser, `data-window` appears only with the query.
- [ ] Implement and run `node --test desktop/main.test.cjs`, plus the "Every task" steps.
- [ ] **Needs a Mac:** dragging, double-click to zoom, full screen, and 640 px width. This environment is Linux, so add it to G-12 as an owner check and do not claim it.

### Task 11: Final review

- [ ] Every tab at 1280, 640 and 390, light and dark, at 200% text, with Reduce Motion and Reduce Transparency, by keyboard only.
- [ ] Undrawn states (empty, loading, error, recovery) reviewed from real screenshots, since they are built from the same parts rather than drawn in Figma first.
- [ ] Remove CSS the old layouts used and nothing else uses.
- [ ] Full `python3 tools/check.py`, a review record in `docs/reviews/`, and one list for the user of what to look at.

## Order and stopping points

Tasks 0 and 1 come first. Tasks 2 to 9 are separate screens in daily-use order. Task 10 can move earlier. The first point worth showing the user is after Task 2: Today in the new layout.
