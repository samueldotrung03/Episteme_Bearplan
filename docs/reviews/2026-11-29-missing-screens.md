# Missing screens

November 29, 2026. Worktree `episteme-30`. This change is not committed. No push and no pull request.

## Authorization

The user looked at the combined app and asked: "what about assistant, setting, the forest 3d layer that contains tree, besides, check all the new update that are not in the current app, use your agent to work on this". This continues the integration they already allowed. Six user-owned gates stay open (G-14, G-16, G-18, G-04, G-05, G-06). None were closed or deferred.

The source was episteme-12 only. That worktree was read and copied. It was not edited. Older slices (episteme-3 through episteme-11, and episteme-16) were not copied over it.

## What was brought over

Assistant is the two-column chat. Settings is the section list plus pane. Forest, inside Track, is the isometric plot. Plan has one header for Today and Week.

| Piece | Files |
| --- | --- |
| Assistant | `Assistant.tsx`, `Assistant.test.tsx`, `atelier-assistant.css`, the assistant browser tests, and `check-assistant.svg`, `search.svg`, `sidebar.svg`, `sparkle-assistant.svg`, `close.svg` |
| Settings | `Settings.tsx`, `SettingsRows.tsx`, `Settings.test.tsx`, `atelier-settings.css`, `ConnectionPanels.tsx`, `ConnectionPanels.test.tsx`, `ConnectionSetup.tsx`, `Google.tsx`, `Google.test.tsx`, `BCourses.tsx`, `BCourses.test.tsx`, the settings, Google, and bCourses browser tests, and `book.svg`, `calendar.svg`, `link-md.svg` |
| Forest plot | `Forest.tsx`, `Forest.test.tsx`, `forestScene.ts`, `forestScene.test.ts`, `tests/test_forest_scene_browser.py`, `tests/test_forest_browser.py`, and the `.forest-scene` rules in `atelier-track.css` and `styles.css` |
| Plan header | `Today.tsx`, `WeeklyPlanner.tsx`, `App.tsx`, `App.test.tsx`, the shared header rules in `styles.css`, `tests/test_plan_header_browser.py` |
| Other later UI | `atelier-done-badges.css`, `atelier-projects-drawer.css`, `atelier-stats.css`, `check-track.svg`, `tests/test_wide_layout_browser.py`, and the other browser tests that differed. The page grows to 160rem, and Track fills that width. |

`#bcourses` is still the assignment review ("Assignments from the courses you follow wait here"). `#google` opens the Google Calendar pane. `#settings/bcourses` is the token connection inside Settings.

The plot is one ground slab (soil under topsoil), not WebGL. X is the column, Z is depth toward the viewer, and Y is up. Stage is height: seedling 1, sapling 2, mature 3. The oldest tree is the back-left slot. Each tree is a button. The accessible name is the task, then the species and stage, for example "Forest art, Pine mature". One popup shows that session. The list under the plot is gone.

## What was left out

The new drawings in `frontend/src/trees/` stayed. `Tree.tsx` still paints those figures for the session card, the shop, and the plot. Episteme-12's `Tree.tsx` was not copied: that file replaces the drawings with the old stroke blobs. The placement wrapper the plot needs was added around the current figures: a scaled group, a focus rect, the ground ellipse, and the button behavior.

`styles.css` kept the filled trunk, limb, leaf, needle, and blossom rules. The old class rules were not restored: `.tree-trunk { fill: none }`, `.tree-highlight { fill: none }`, `.tree-bark { fill: none }` with a thick stroke, and `.tree-birch .tree-trunk { stroke-width: 10 }`. Bark grooves stay a stroke (`path.tree-bark { fill: none; stroke: var(--tree-stroke) }`), which is how these drawings are built. Grid lines and the focus rect use `fill: none` because they are scene chrome.

`forestScene.ts` was copied, then `TRUNK_Y` was set to 176. The brought-over constant was 165, which is the old blob ellipse. These trunks end at y=176 in the 160×180 viewBox, so the square meets the drawn base. The scene test follows the constant.

Species, prices, rewards, timer rules, and schema were not changed. The disposable database is still schema 26.

## Checks

- `npm --prefix frontend run typecheck`: passed (`tsc --noEmit`, exit 0).
- Vitest, run from `frontend` so it loaded `vite.config.ts`: 10 files, 173 tests, all passed, in 33.96s. Assistant 17, Settings 7, Forest 8, forestScene 4, Today 17, Countdown 45, Statistics 9, App 50, tree artwork 2, tree variant 14.
- Today printed a React `act(...)` warning on "Alt+ArrowDown on a focused today card reorders like Later" and still passed. App printed the same kind of warning inside "Today and Week share one header and keep week controls in a stable slot" and still passed.
- An earlier Vitest invocation from the repo root failed before the suites ran (`test is not defined`) because it did not load the frontend Vitest config. The run above is the one that executed the tests.

In the restarted app at http://127.0.0.1:8771/:

- Plan shows one header. Today reads "Today Sunday, November 29" with Today, Week, Projects, and Add task. Week reads "Nov 23 – 29" and keeps those controls, plus the week board.
- Assistant is the two-column chat: New chat, the context line "Inbox · plan for Nov 23 – Nov 29", and the question field. Ollama reports unavailable, and the page offers Open Settings and Try again.
- Settings is the section list plus pane (Connections, Google Calendar, bCourses, Assistant, Data). `#bcourses` is the assignment review and says no token is set. `#google` is the Google Calendar pane and says the account is not set up.
- Track's Forest section is the isometric plot. The buttons are "Forest art, Pine seedling", "Forest art, Pine sapling", "Forest art, Pine mature", and another sapling. The mature pine opens one popup: Mature Pine, Forest art, Inbox, confirmed time, and the started and saved stamps. Close is present. The drawings on the slab are the filled pines, with brown trunks and green foliage. The session card still says "Unfinished Pine".

Console notes from navigation: cancelled `GET /api/streaks` and `GET /api/timer` (`ERR_ABORTED`) while changing screens, and `GET /api/assistant/status` returned 503, which is the unavailable local model the Assistant screen already states. The screens above still rendered.

## Disposable app

Left running. Ports 8765, 8766, and 8767 were not listening. The process on port 8770 (episteme-29) was not stopped. Port 8771 was this worktree's previous process and was restarted.

- URL: http://127.0.0.1:8771/
- Data directory: `C:\Users\trung\AppData\Local\Temp\bearplans-atelier-trees-episteme-30`
- Schema 26. Health: `GET /api/health` returned `{"status":"ok","schema_version":26}`.

The real BearPlans data folder was not used.
