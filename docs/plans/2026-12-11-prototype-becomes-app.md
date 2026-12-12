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
