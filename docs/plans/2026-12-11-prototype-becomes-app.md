# Plan: the Atelier prototype becomes the app (Dec 11, for approval)

**What the user asked for (Dec 11):** “I want the 5180 to be the app and the UI/UX design as the whole thing.” The prototype at `prototypes/liquid-glass-atelier/` (port 5180) is the design for all of BearPlans: its screens, layout, flows and motion, not only its colours. This replaces the narrower restyle in [the Atelier live-app plan](2026-12-11-atelier-live-app.md). Phases 1–5 of that plan (tokens, fonts, scene) are already built on `atelier-live` and become this plan's foundation. Its phase 6 is folded in below.

**Status: a plan only.** Nothing changes until the user approves it.

## The idea in one paragraph

The prototype has the screens; the live app has the data. The prototype keeps every piece of state in `App.tsx` as sample data (`useState(SAMPLE_TASKS)` and so on). The live app reaches the backend through `frontend/src/api.ts` (about 75 calls: planning, tasks, projects, timer, stats, corrections, close week, forest, shop, Assistant, Profile, bCourses, Google). So the work is: move the prototype's screens into `frontend/`, then replace each piece of sample state with the real calls, one screen at a time. The backend, the database and saved data stay as they are.

## How it is built

- **Where:** branch `atelier-live` (worktree `../Episteme_Bearplan-atelier-live`), with its own pull request into `main`. The prototype folder stays as the design reference and is not edited.
- **Shell first, then screens.** Slice 1 puts the prototype's frame into the live app: top bar, sliding nav, settings gear, phone bottom bar, the live-bar slot, toasts, the scene. The live screens keep running inside the new frame, so the app works after every slice. Each later slice swaps one live screen for its prototype screen, wired to real data.
- **Keep the live app's plumbing:** `api.ts`, `appearance.ts`, `motionPreference.ts`, timer recovery, task-capture recovery, the error handling for revision conflicts, and keyboard shortcuts (listed in Settings › Shortcuts, as the user asked).
- **Same kit:** both apps carry the identical Liquid Glass kit, so components move without changes. Kit files stay untouched.
- **Drop the prototype's fakes:** sample data, the screen-state switcher (Sample / Empty / Loading / Error) and the scripted Assistant brain (`assistant.ts`). Real empty, loading and error states come from real requests.

## Screen by screen

| Prototype screen | Real data it connects to | Live features the prototype lacks (kept, drawn in its style) |
| --- | --- | --- |
| Feed | planning, bCourses review, Google sync | bCourses follow, dismiss and due-date choices; Google sync conflicts |
| Plan › Today | planning, order, completion, timer start, streaks, Google events | event times and placing a task at a time of day (the day calendar) |
| Plan › Week and Close week | planning, move, close week, carryover | carryover preview and dates as the live app has them |
| Projects (Active, Done, steps, task editor) | projects, tasks, steps, capture | rename project, capture recovery |
| Track, live bar, tree | timer start / pause / resume / finish, recovery, forest, shop | buying a species in the shop |
| Stats, Forest, Correct session | statistics, saved sessions, correction preview and apply, forest | none expected |
| Assistant | ask, apply, undo, status | chats stay for the session only, as now |
| Settings (Connections, Profile, Assistant, Appearance, Data, Shortcuts) | connections, Google and bCourses flows, profile, saved answers, extension pairing, appearance | the profile's other fields: address, education, experience, skills, résumé |

## What needs the user's say

1. **Prototype features with no backend behind them.** Each is either dropped or built with its own approval and gate:
   - The Assistant ending a running session (“done” ends it, “stop”, Undo restores it). This needs new Assistant actions in the backend (`bearplans-assistant-actions` pipeline), so it gets its own gate row.
   - The Assistant source and effort choices (local / cloud). Only the local model exists today.
   - Saving chat history between launches.
   The live bar, its motions and the read receipt need no backend: they come with the screens.
2. **Live features the prototype doesn't show** (table above). The default is to keep every one in the prototype's style; none is removed without the user saying so.

## Gates and tests

- **Gates.** Screens that keep the API and saved data unchanged add their acceptance check to G-12 (Nov 15 rule). Anything that changes the API or saved data (the Assistant session actions above) gets its own row.
- **Tests.** 36 frontend test files and 32 browser test files (60 tests) are written against today's screens. Each slice rewrites the tests for the screens it replaces, keeping the behaviour they protect (saving, conflicts, recovery, undo, keyboard access). No slice is done while `python3 tools/check.py` fails.
- **Every slice:** `tsc`, `vitest`, build, `tools/check.py`, kit diff, disposable data only, light and dark at 390, 640 and 1280 px, Reduce Motion on, and a record in PROGRESS, COMPLETED and G-12, including what was not seen.

## Order

1. Shell: frame, nav, bottom bar, live-bar slot, toasts, scene and the prototype's stylesheet.
2. Plan › Today and Track with the live bar (the daily loop).
3. Projects, Done and the task editor.
4. Week and Close week.
5. Feed.
6. Stats, Forest and Correct session.
7. Assistant.
8. Settings: Connections, Profile, Appearance, Data, Shortcuts.
9. Remove the old screens and their CSS; final review.

## Size, honestly

This is the largest change since the Atelier redesign: about 16 prototype screens to wire to real data, about 16,000 lines of live screen code to retire, and most of the UI tests to rewrite. Expect several working sessions, about one slice per session for the bigger screens. Each slice ends working and reviewable, so it can be paused after any of them.

## Decisions for the user

1. Approve this plan and the slice order, starting with slice 1 on `atelier-live`.
2. The three prototype-only features: build them later with their own approval (my suggestion), or drop them.
3. Confirm that every live feature the prototype lacks is kept, drawn in the prototype's style.

## Approval and progress

- **Approved Dec 11** by the user (“yes, commit and start the frame”), with the defaults above: every live feature is kept; the three prototype-only features wait for separate approval. The user asked for slices after the first screen to be built with Sonnet 5.5, each reviewed before commit.
- **Slice 1 (frame): built Dec 11, committed `660d3f7`.** See PROGRESS for checks.
- **Slice 2 (Plan › Today and Track): built Dec 11.** See PROGRESS for checks.
- **Slice 3 (Projects, Done, task editor): built Dec 11 by Sonnet 5.5, reviewed.** Paused here; slice 4 is next.

## How each slice is built (patterns set by slice 1)

Follow these in every slice so the screens stay consistent:

1. **Port, don't link.** Copy a prototype component into `frontend/src/` as its own file (for example `LiveBar.tsx`). Never import from `prototypes/`, and never edit the prototype.
2. **Real state comes from the live app's existing hooks and `api.ts`.** The live bar takes the `useCountdown()` object (`timer.active`, `timer.remaining`, `timer.control()`, `timer.busy`) instead of the prototype's local session. Don't add new fetches when a hook already exists; don't change the backend.
3. **Keep accessible names that tests and users rely on.** The live bar keeps the old compact timer's landmark, `complementary` “Active countdown”, and its “Open Track” button. Page navigation stays real links (`navigation` “Main navigation”, `aria-current="page"`) even though the prototype drew GlassTabs; the look matches, the roles stay honest. Never hide a landmark with `display: contents`.
4. **Colours are tokens, never prototype variables.** Borders and hairlines use `--color-line` (there is no `--color-border`; an undefined token silently drops the whole declaration). Map the prototype's `--lapis`, `--ink-soft`, `--sepia`, `bg-lapis`, `bg-lapis-pale text-lapis` to `--color-accent` / `GLASS_ACCENT`, `--color-ink-muted`, `--color-sepia`, `bg-[var(--color-accent-pale)] text-[var(--color-accent-ink)]`. Use `light-dark()` or both dark selectors, never `html.dark`.
5. **See-through fills are images.** Any translucent surface that holds kit glass paints its fill as `linear-gradient(c, c)`, not `background-color` (the kit-tint lesson).
6. **Icons:** the live app's CSS mask icons (`<span className="icon icon-…">`, assets in `src/assets/atelier/`), not Hugeicons. Add a missing icon as an SVG there.
7. **Styles:** frame rules live in `atelier-frame.css`, imported last in `main.tsx`. Each ported screen gets its own stylesheet, imported in `main.tsx` right after the frame (`atelier-today.css`, `atelier-focus.css`), so it beats the old screen CSS without `!important`; old screen CSS is deleted in slice 9, not before. The shared prototype pieces (`.panel`, `.list`, `.row`, `.row-title`, `.row-meta`, `.row-actions`, `.crumb`, `.note`, `.text-link`, `.error-line`, `.screen-head`, `.columns`) live in `atelier-today.css`; reuse them. **Old class names carry old rules:** never reuse a class the old screens styled (`.today-task`, `.today-start`, `.today-streak`, `.track-timer`…); unlayered old rules override the kit's background on glass buttons. Pick a new name and update the tests that used the old one.
8. **Motion** follows the prototype, with the same Reduce Motion fallbacks (a short fade, no confetti).
9. **Checks per slice:** as listed under “Gates and tests”, plus a look at the screen with a real session running (the live bar must not cover content).

## Open after slice 1

- The prototype's **Projects** section in the nav waits for slice 3; until then Projects stays inside Plan.
- ~~The old Today rows clip their Start button at 390 px~~: replaced in slice 2.
- The page column is now 1080 px (prototype) instead of full width; old screens were checked at 1280 and 390 only.

## Patterns added by slice 2

- **Buttons:** `GlassButton material="tinted"` with `GLASS_ACCENT` (the one forward action), `GLASS_ACCENT_PALE` (other actions, Retry; the prototype's `bg-lapis-pale text-lapis`) or `GLASS_SURFACE`. Track's big buttons are `size="lg"`.
- **Page heads:** crumb (`aria-hidden`, it repeats the nav), then the page title at 40 px (30 px at 640 px and below), then a `.sub` line. Keep the heading element that tests and focus use (`h2`, its id and ref); a word the old heading had for tests can sit in a `.visually-hidden` span (Plan's "Today ").
- **Checkboxes stay native** (`.row-check`): the kit Checkbox takes no id, `aria-label` or focus target, and Today's focus return, X shortcut and tests rely on them.
- **Keyboard hint lines are gone** from Today and Track (the user's rule: shortcuts are listed only in Settings › Shortcuts). Settings has no Shortcuts pane yet: slice 8 must list Today's (Enter, X, N, W, P, ↑/↓, J/K, Alt+↑/↓, Ctrl+N/T/W/P) and Track's (Enter start or save, Space pause/resume, Esc or T back to Today, N next task, Ctrl+Z undo).
- **Visual-only text** like the dial's "left of 30 min" is `aria-hidden`; the accessible names stay ("Time remaining", "Saved focus").

## After the UI/UX update: update the installed app (deferred by the user, Dec 21)

**Done, Dec 22:** the app was first updated to `c2e4bb7` without the Mac design, which was still on its own branch. After that branch was merged, it was updated again to `e03d9fe`, then to `c48b629` for the top bar's pill, then to `89d0308` for Track, Inbox and Study in chat, then on Dec 23 to `9f1bc5d` for morning email, `d48ad7d` for a fix to it, `899d3f1` for the bear icon `22f6952` for the bear in the top bar, and git tree `11b9dd8` (uncommitted at the time) for slower countdown motion and the four-section small-window bar, then git tree `83468b4` (also uncommitted) for the smarter Assistant and `7de4df0` (also uncommitted) for its “I just finished” card, and `6685ebf` (also uncommitted) for slower countdown effects and the clock turning into the top bar, and `3b02e9f` (also uncommitted) for loose names of the task being timed, and `0aaadd9` (also uncommitted) for effects that do not jump on first use, then on Dec 24 to `e939bda` (also uncommitted) for tasks from ChatGPT and Claude. Use the same steps for later updates, check every branch for unmerged work first, and ask the user before starting.

**Where things stand**

- The user's daily app is `/Applications/BearPlans.app`. It runs a fixed release folder, `~/Desktop/Projects/BearPlans-Releases/2026-12-24-tree-d0d9619-runtime` (database schema 36), with the Mac design, the Inbox, the last-task memory, Track, Inbox and Study in chat, and morning email, and tasks from ChatGPT and Claude. Restarting it does not load newer code.
- The app before this one (tree `ffa97af`, schema 36) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-24 tree-d0d9619`. It can open the current database.
- The one before (commit `ffe31da`, schema 35) and a backup from before that update are in `~/Library/Application Support/BearPlans Rollback 2026-12-24 tree-ffa97af`. It **cannot** open the upgraded database; see “Going back”.
- The one before (tree `e939bda`, schema 35) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-24 ffe31da`. It cannot open the upgraded database either.
- The one before (tree `0aaadd9`, schema 34) and a backup from before the update are in `~/Library/Application Support/BearPlans Rollback 2026-12-24 tree-e939bda`. It **cannot** open the upgraded database; see “Going back”.
- An earlier one (tree `3b02e9f`, schema 34) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-0aaadd9`. It cannot open the current database.
- An earlier one (tree `6685ebf`, schema 34) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-3b02e9f`. It cannot open the current database.
- The app before that (tree `7de4df0`, schema 34) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-6685ebf`. It cannot open the current database.
- Tree `7de4df0` was reinstalled once at the user's request on Dec 23. The replaced copy and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-7de4df0 reinstall`.
- An earlier one (tree `83468b4`, schema 34) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-7de4df0`. It cannot open the current database.
- The one before (tree `11b9dd8`, schema 33) and a backup from before the update are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-83468b4`. It **cannot** open the upgraded database; see “Going back”.
- The one before (`22f6952`, schema 33) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 tree-11b9dd8`. It cannot open the current database.
- The one before (`899d3f1`, schema 33) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 22f6952`. It cannot open the current database.
- The one before (`d48ad7d`, schema 33) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 899d3f1`. It cannot open the current database.
- The one before (`9f1bc5d`, schema 33) and a backup are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 d48ad7d`. It cannot open the current database.
- The app before morning email (`89d0308`, schema 32) and a backup from before the update are in `~/Library/Application Support/BearPlans Rollback 2026-12-23 9f1bc5d`. It **cannot** open the upgraded database; see “Going back”.
- The older app (`c18dfb7`, schema 28) and two backups from before the update are in `~/Library/Application Support/BearPlans Rollback 2026-12-22 c2e4bb7`, with a receipt.
- **Old release folders removed, Dec 25 (user's request):** `BearPlans-Releases` keeps only `2026-12-24-tree-d0d9619-runtime` (in use) and `2026-12-24-tree-ffa97af-runtime` (the one before). The other 20 were moved to the Trash, in `BearPlans old versions 2026-12-25`. Every rollback app listed here except tree `ffa97af` needs its release folder put back before it can start. The database backups in the rollback folders were not touched.
- No app before tree `e939bda` can open the current database.
- If main gains a newer migration, do not run `python3 launch.py` from main on the real data folder before the next update: it would upgrade the database and lock out the installed version.
- While the installed app is open, `launch.py` from another build stops with “a different build is running”. That is the intended protection.
- For design work, use a throwaway `BEARPLANS_DATA_DIR` and a separate port.

**Include the Inbox in the UI/UX update**

The Inbox (`frontend/src/Inbox.tsx`, `atelier-inbox.css`) was built on Dec 21 and is not in the 5180 prototype, so it has no prototype design to match. It was looked at in light and dark at 1280 and 390 px and in light at 700 px, in some states only. The user has not reviewed its design yet.

**Steps when the UI/UX is ready**

1. Commit the UI/UX work and pass `python3 tools/check.py` on that commit.
2. Create a new release folder for that commit in `BearPlans-Releases`, with its own `.venv`, frontend packages and build. Keep the current one.
3. Build the app from that folder (`npm run package` in `desktop/`). The app remembers the folder it was built from.
4. Open the new app on a throwaway data folder. Check the main screens, the Inbox, and that quitting stops the service.
5. Back up the real database with `python -m backend.backup create`, then `inspect` the copy (README, “Back up and restore”). Keep it outside the repository.
6. Ask the user to quit BearPlans with no focus timer running.
7. Keep the old app as a fallback, put the new one in Applications and open it. The first start also saves its own pre-upgrade copy in `backups/`, then upgrades to the newest schema.
8. Check that tasks, history and trees are still there.

**Going back:** the old app needs the pre-update backup restored into a new folder. Anything added after the update would not be in it.
