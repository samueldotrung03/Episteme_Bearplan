# BearPlans — current progress

Updated December 25, 2026. Read [AGENTS.md](../AGENTS.md) before resuming.
Finished work and evidence are in [COMPLETED.md](COMPLETED.md); this file is the
single current handoff.

## December 25 · Five features merged on main (Claude swarm, pushed December 26, not installed)

**Before you push or install:** `main` also holds the Assistant goals (`31f498f`, `dd7e596`). Read the note "For the
agent that finishes the other Dec 25 work" in the next section; its docs are uncommitted and must go in too.

Built as a swarm (Fable 5.2 lead, Opus builders in worktrees, Sonnet reviewers and on-screen looks) and merged one at a
time into local `main`, with `tools/check.py` run in full after each merge. Checks and commits are in
[COMPLETED](COMPLETED.md). Widgets were left out at the user's choice.

| Feature | Merge on main | Branch |
| --- | --- | --- |
| Mini timer window (Track shrinks to a small always-on-top window) | `70aa5a8` | `swarm/mini-timer` |
| Three task levels and moving a task to another level | `d9c6580` | `swarm/task-levels` |
| Project page, Tree view, a starting view per project (migration 0037) | `2153f6f` | `swarm/tree-view` |
| Week screen: Alt+arrows no longer reorder a task while its menu is opening (a fix, one commit) | `daf0fd5` | `fix/week-menu-reorder` |
| Light background running (start at login without a window) | `01dec48` | `swarm/background` |
| Planner view (month and year) | `6eb22ea` | `swarm/planner` |
| Notifications: morning summary and due-date reminders (migration 0038) | `120c45b` | `swarm/notifications` |
| Mindmap view and loose ideas (migration 0039) | `f5e1c7e` | `swarm/mindmap` |
| Polish: "Closed weeks" switch in the Planner, a warning before removing a subtask that ideas point at, project screen fixes | `c5e3b69` | `swarm/polish` |

Another session merged "Assistant goals" (`31f498f`) into main between the Mindmap and polish merges; `c5e3b69`
holds both.

**Gate limit.** The user chose "Override for these five" on December 25 when asked about the open-gate limit, so this
build started with more than three user-owned gates open. The override covers these five features only.

**Decided by the user on December 25:** past tracked time stays where it is when a task moves; the Planner shows one
project by default with an "All projects" option; each project remembers its starting view; green is kept for forest
trees; "Finish these first" is a side panel; Tree and Planner are locked until every idea has its details, ideas are
always saved and every other page stays open; notifications use macOS's built-in script notifications (they appear
under Script Editor's name), because macOS refuses Electron's own notifications for this ad-hoc signed app; in the
Mindmap "Add task" stays and each task box has a "+"; finishing a project is refused while it has ideas (open tasks
do not block it); the Assistant says up front when a project still has ideas; the Planner can also show the days
planned in closed weeks, as an option that is off by default; removing a subtask that ideas are set to go under stays
allowed, with a warning in the confirmation window; Notifications stays a group in Settings › Appearance.

**Not done, in order:**
1. Pushed to `origin/main` on December 26 after the full check passed on `dd7e596` and a final review, on the
   user's instruction. The installed app is unchanged: installing is the user's to start. The database on main is schema 39; installing needs the usual
   rehearsal on a copy and a rollback folder.
2. Hands-on checks G-24 to G-27 in [GATES](GATES.md): none has been done. No real notification has been seen: the app
   must be rebuilt with `npm run package` first.
3. Known small faults, left as they are: at 1280 px the Mindmap's title row sits 92 px inside the canvas edges; at
   375 px its header buttons wrap unevenly; the side panel's heading scrolls away with many cards; on a large map at
   640 px the zoom control covers two boxes until scrolled; a five-week Planner month with three chips in a day
   scrolls about 70 px at 1280×860; the Tree does not scroll by itself while dragging; `ai_proposals.py`
   `_row_to_project` always reports the starting view "tree"; `will-navigate` in `desktop/main.cjs` guards only http(s).
   From the polish round: turning "Closed weeks" on makes the month taller as chips arrive; in the Year view a month
   with open due tasks says only "3 tasks due" even when it also has closed days; at 390 px the Planner toolbar takes
   three rows; a six-week month scrolls a little more on short windows now that names get two lines.
   Not built: the Assistant cannot list or read Mindmap ideas. `MAX_TASK_LEVELS` is defined twice
   (`backend/domain/tasks.py`, `frontend/src/projectTreeMoves.ts`).
   Where the two Dec 25 builds meet (final review of `dd7e596`, not fixed, for the Assistant work to pick up):
   "Break this project into tasks" does not look at the project's unfinished ideas, so it can suggest a task with an
   idea's title; the task is created, the idea stays, and finishing the project is refused until the idea is dealt with
   (`backend/domain/assistant_planner.py:246`, `assistant_goals.py:466,587`). Plan-card rows show title and project but
   not the parent, so two sub-subtasks with the same name look alike (`frontend/src/AssistantPlanCard.tsx:153`). When
   Undo of a break-down is refused because an idea now points at one of its tasks, the message says "This task"
   without naming it (`backend/domain/tasks.py:650`).
4. An awake, unlocked Mac gets the morning summary at 5:01 from a timer, not at first use: macOS reports only wake,
   unlock and switching back to the account.
5. Worktrees under `.claude/worktrees/` (mini-timer, task-levels, task-levels-readers, tree-view, background, week-fix,
   planner, notifications, mindmap, polish) and their branches can go once the user is content with main.

**Next:** the user installs (once, for this build and the Assistant goals together), then does G-24 to G-27.

## December 25 · A more autonomous Assistant (Claude swarm, merged on local main, not pushed, not installed)

The Assistant can now work toward three whole-message goals and returns one plan card to review:
"Plan my week around my deadlines", "I missed two days. Fix my plan", "Break this project into tasks and schedule them".
Nothing is saved before Apply; one Undo; Apply only plans days or creates tasks, never deletes; the first two goals call
no model, the third asks the local model only for task titles and estimates.
[Build record](reviews/2026-12-25-autonomous-assistant-build.md) · [plan](plans/2026-12-25-autonomous-assistant.md) ·
[ledger](plans/2026-12-25-autonomous-assistant-ledger.md).

**Where it is:** merged into local `main` as `31f498f` on Dec 25 at the user's request (branch
`swarm/assistant-goals` at `0a61f35`). Not pushed, not installed.

**Checked on merged main:** full `python3 tools/check.py`, all 6 steps: page tests 1,007 passed, backend 4,674 passed
(real-browser tests included), extension unit and e2e. On the branch before the merge: `tools/goal_evaluation.py`
with qwen3:8b, goal A 6/6, B 6/6, C 16/16 runs, 10 of 10 projects usable and safe, median 2.4 s; the three goals, Apply
and Undo tried in the app on a throwaway data folder. Not run: live Google sync, the installed app.

**For the agent that finishes the other Dec 25 work (read before you commit, push or install):**
- The Assistant goals are already in local `main`: merge commit `31f498f` and the fix `dd7e596`. Do not merge the
  `swarm/assistant-*` branches again and do not reset or rebuild `main` from an older point; keep these commits in
  whatever you push or install.
- These uncommitted files in the main folder belong to this work and must go in with it: `docs/PROGRESS.md`,
  `docs/COMPLETED.md`, `docs/LOCAL_ASSISTANT.md`, the goal-plan paragraph in `AGENTS.md` (under the five-changes rule),
  `docs/plans/2026-12-25-autonomous-assistant*.md` and `docs/reviews/2026-12-25-autonomous-assistant-build.md`.
- Install: on Dec 26 the user asked to install all of `main`, then paused it so it happens once, together with your
  work. Nothing was installed and nothing on the real data was touched. When you install, use the usual steps (new
  folder in `BearPlans-Releases`, rehearsal of schema 36 to 39 on a copy, backup, rollback folder), then add the three
  goals to the hands-on checks: type each sentence, look at the card, and press Apply only on a throwaway copy first.
- After `dd7e596` only `tools/check.py --fast` was run; run the full check again before installing.

**Decided Dec 25 (later):** a week plan shares the work between the days before each deadline instead of filling
the first free day. It falls back to first-day filling when sharing would leave a task out or add a late row.
Catch-up and project plans still take the first day with room.

**Known limits:** a task snoozed even one day is left out of the whole week (it is named on the card); stage 2 (the
model fills a typed form and code builds the steps) is not started. Fixed Dec 26: a duplicate title found at Apply
keeps the card open and names the row to untick; AGENTS.md and `docs/LOCAL_ASSISTANT.md` describe goal plans.

**Next:** a manual gate in the installed app for the three goals; then decide on stage 2.

## December 24 · Finish a project (Claude, built and installed, not committed on main)

A project can be finished as a whole, from Projects or the Assistant, and reopened from Projects › History (the old Done tab).
[Build record](reviews/2026-12-24-finish-project.md) with the edge cases and known limits; checks in [COMPLETED](COMPLETED.md).

The code is in the main folder, uncommitted. The same work is on the local branch `claude/finish-project-ui`
(worktrees `finish-project-ui` and `finish-project-chat`, which can go once this is committed).

Installed the same day at the user's request from `2026-12-24-tree-ffa97af-runtime`. The database is now schema 36, so no
earlier app can open it. The app before it and a backup are in `BearPlans Rollback 2026-12-24 tree-ffa97af`.

**Next:** the user commits, then runs G-23 in the installed app.

**Added later the same day, installed too:** Projects › Change default lets another open project take tasks without a project,
so the former default (the user's is a real course, renamed from Inbox) can be finished. No new migration.
The app now runs from `2026-12-24-tree-d0d9619-runtime`; the one before it and a backup are in `BearPlans Rollback 2026-12-24 tree-d0d9619`
and can open the current database.

## December 24 · Assistant memory tests no longer depend on today's date (Claude, merged)

`tests/test_assistant_memory.py` now sets the clock in every loaded `backend.domain` module (`freeze`). The app was right: it says
“tomorrow” and “today” for near days. Details: [COMPLETED](COMPLETED.md).

**Open, not changed:** `test_routes` in `tests/test_google_reading.py` compares a fixed 2027-12-31 with a 62-day limit
and will fail from October 29, 2027 until December 30, 2027. `test_assistant_edge_cases.py`, `test_assistant_understanding.py` and `nov_11` in
`test_assistant_actions.py` still use the old partial fixture. They passed on all six dates tried, but a new test there
that checks “today” or “tomorrow” in an answer would follow the real date; use `freeze` for it.

## December 24 · Add tasks from ChatGPT and Claude (Claude, built and installed)

An AI app on this Mac sends one project with up to 50 tasks. The list waits in the Inbox, and only the user's Add
saves it. Undo is offered for an hour while nothing was used. [Build record](reviews/2026-12-23-chatgpt-claude-connector.md),
[design](superpowers/specs/2026-12-23-chatgpt-claude-connector-design.md). Merged into `main` in pull request 7.

Installed the same day at the user's request from `2026-12-24-tree-e939bda-runtime`. The database is now schema 35,
so no earlier app can open it. Do not run `launch.py` from a checkout without migration 0035 on the real data folder.

G-22 was run in the installed app on December 24 with the user and every step passed. Add and Undo were tried
only with Claude's list, and one label was wrong ([results](reviews/2026-12-23-chatgpt-claude-connector.md#real-app-test-december-24)).
The connector is left disconnected. A label fix (lists from Claude's Code tab said "An AI app") is merged
and was installed the same day from `2026-12-24-ffe31da-runtime`.

**Next:** the user connects again, sends one list from Claude's Code tab to see “From Claude”, and decides whether G-22
counts as passed.

**Follow-up:** the throwaway `bearplans-test` connector
was removed from both apps on December 24; ask the user before deleting `~/Library/Application Support/BearPlans Connector Test`.

## December 23 · Countdown effects no longer jump on first use (Claude, built and installed)

The lag came from the graphics process preparing pages and effects the first time they are drawn. Effects now wait for
smooth frames and continue from the same place after a freeze (`smoothStart.ts`); use `playSmoothly` for new
effects of this kind. Measurements: [COMPLETED](COMPLETED.md).

Installed the same day from `2026-12-23-tree-0aaadd9-runtime`.

**Next:** the user says whether it looks smooth.

## December 23 · A loose name finds the task being timed (Claude, built and installed)

“I'm done with my final exam prep, end it” offers Mark complete or Stop & save for the running countdown. Real messages
that went wrong are kept in `tests/test_assistant_real_messages.py`; add new ones there. Details: [COMPLETED](COMPLETED.md).

Installed the same day from `2026-12-23-tree-3b02e9f-runtime`.

**Next:** the user tries it on a real countdown. **Open, from the review and older than this change:** when the model
reads a message as “finish the countdown”, one naming another task (“finished week 4 notes, end it” while Week 3 is timed) gets the timed
task's card, and “finished exam prep and move essay to friday” does not mention the move.

## December 23 · Slower countdown effects and the clock turning into the top bar (Claude, built and installed)

The rise, the closing sides and the celebration each last 0.5 s longer (`LIVE_MOTION` in `LiveBar.tsx`), and
leaving Track turns its clock into the top bar (`clockFlight.tsx`). Details: [COMPLETED](COMPLETED.md).
These changes sit on top of the staged countdown changes in `LiveBar.tsx` and `atelier-frame.css`.

Installed the same day from `2026-12-23-tree-6685ebf-runtime`.

**Next:** the user checks the speeds in the installed app.

## December 23 · Smarter assistant (Claude, built and installed)

User request. The Assistant understands shortened and misspelled task names and follow-ups, offers buttons
when unsure, takes a task off a day, saves start times, lets “actually Sunday” replace an open card, and
turns several changes into one reviewed list with one Undo. It still runs only on the local model.
Database schema 33 to 34. Details, review findings, limits and checks:
[build record](reviews/2026-12-23-smarter-assistant.md).

Installed the same day at the user's request, before a commit: the release folder
`2026-12-23-tree-83468b4-runtime` holds `e00d8f1` plus the staged countdown changes and this work. The
database is now schema 34, so no earlier app can open it. Do not run `launch.py` from a checkout without
migration 0034 on the real data folder. Going back:
[installed app](plans/2026-12-11-prototype-becomes-app.md#after-the-uiux-update-update-the-installed-app-deferred-by-the-user-dec-21).

Fix after the install (Dec 23, installed the same day from `2026-12-23-tree-7de4df0-runtime`): “I just finish, end it” offered only to stop the countdown.
The card now asks “Did you finish …?” with Mark complete and Stop & save. Naming the countdown, or just
“end it”, still only stops it. No migration or prompt change.

**Next:** the user tries it in the installed app (see [GATES](GATES.md)) and commits: the staged countdown
changes first, then this work.

## December 23 · New logo and app icon (Claude, light icon added to the Mac app)

The user asked for a new BearPlans logo and app icon in Figma: Van Gogh, simple line, a
bear writing in a notebook. After three rounds they chose E1 · Refined ("keep E1"). The final
set is on the page "Logo and app icon" (`249:5`) of file `Sxhit2hudslGGvwqkxpX8G`:
[board](https://www.figma.com/design/Sxhit2hudslGGvwqkxpX8G?node-id=254-1470) ·
[picture](../frontend/design/brand/2026-12-23-logo-final.png).

- Editable masters are in "BearPlans logo · Masters" (`254:1351`), bound to the "Color macOS"
  collection: symbol and horizontal logo (outlined name) in light, dark, one-colour ink and
  one-colour paper; a small symbol in light and dark; and the app icon in light and dark.
- Each icon has a full drawing (64 px and up) and a heavier small drawing (32 and 16 px), as
  a plain 1024 px square ("Artwork 1024") and as a Mac shape ("Mac 1024") with an 824 px tile
  and 100 px margins. The margins were measured from Apple's bundled icons, about 10% a side.
- Checked by screenshot in light and dark at 1024, 128, 32 and 16 px. Clear down to
  32 px. At 16 px the bear's outline, pencil and page remain, but the face does not.
- Earlier rounds, including E and E2–E5, are kept in "Earlier ideas (set aside)" (`250:938`); pictures:
  [A–C](../frontend/design/brand/2026-12-23-logo-directions.png) ·
  [D–G](../frontend/design/brand/2026-12-23-logo-options-d-to-g.png) ·
  [E1–E5](../frontend/design/brand/2026-12-23-logo-one-line-e1-to-e5.png).
- No app code, icon file, existing Figma page, colour or style was changed.

**In the app (Dec 23).** The user said “go ahead” to the light icon. `makeIcon()` in
`desktop/package.mjs` now builds it from `desktop/icon/`: the small drawing at 16 and 32 px,
the full one above that. The SVGs are the Figma masters with the smooth tile outline put
back, because Figma's SVG export drops it; the PNGs are drawn from them. A plain Figma PNG
export of a master includes the board's background, so do not use one. Every size in the
built app was looked at on light and dark backgrounds as macOS draws it. Committed as
`899d3f1` and installed the same day. The user's Mac uses the Clear icon style, so macOS
shows this and every other app icon in grey; the icon file itself is in colour.

**In the top bar and browser tab (Dec 23, installed as `22f6952`).** The user said “Yes, use the
bear”. The lotus was only in the browser tab: the top bar had it hidden, showing the name alone
(nothing in the Mac window). The bear's small drawing now stands beside the name, and beside the
traffic lights in the Mac window; it hides from 641 to 820 px, where the sections need the room.
The browser tab uses the bear on its own tile, because a tab bar does not follow the app's theme.
The lotus files are kept as the backup marks.

Seen in the real Mac window in light: clear of the buttons, about 8 px from the green one.

Pushed to `main` the same day.

## December 23 · Slower countdown motion and a four-section small-window bar (Claude, built and installed)

User request. The countdown bar that rises after starting a task in chat, and the completion
celebration, last 1.25 times as long; the bar's two sides closing last 1.5 times as long
(`LIVE_MOTION` in `LiveBar.tsx`). At 640 px and below the bottom bar is Feed, Plan, Track and
Assistant. Projects, Inbox, Study and Stats moved under a More button beside the gear, so they stay
reachable. At 200% text the bar now scrolls to the current section (left open on Dec 22).

Installed the same day at the user's request, before a commit: the release folder
`2026-12-23-tree-11b9dd8-runtime` holds `e00d8f1` plus these staged changes.

**Next:** the user looks at the speeds and commits.
The motion was checked by timing tests, not watched in the Mac window.

## December 23 · Google and bCourses connected in the installed app (setup only, no code change)

Google Calendar/Tasks and bCourses are connected in the installed app. Calendar uses a copy of the
sign-in file added for email, so both share one Google Cloud project: disconnecting Calendar may
also end email access for that same account. At the user's request Claude turned on the Calendar
and Tasks APIs there and started fresh with the signed-in account, because the November links had
no recorded owner. The user signed in to Google and added the bCourses token.

First syncs worked: 4 lists and 17 tasks sent to Google, 5 calendars found with 1 followed, and
bCourses read 12 courses (5 followed) and 94 assignments. Tasks were identical before and after the
Google sync. Nothing was checked inside Google itself, and G-09 stays open.

**Next:** the user picks calendars and courses, and removes the old BearPlans lists in Google Tasks
if they appear twice. Known flaw: in a narrow window the bear touches the green window button.

## December 23 · Morning email (Claude, built and installed)

**Gate override (Dec 23).** Told that seven of the user's acceptance checks are still waiting, the user answered “Yes, build it” for one build: morning email. It covers that build only. Connecting the real mailboxes and updating the installed app each need their own OK. Design and choices: [plan](plans/2026-12-23-morning-email.md). The build is finished and the override is used up: [build record](reviews/2026-12-23-morning-email.md).

Committed as `9f1bc5d` and installed at the user's request (Dec 23). The user loaded a new client secret and connected both mailboxes the same day; at the user's request Claude labelled one course email in each. The first real check worked: two suggestions with exact quotes, none from an email with nothing to do, a working Gmail link, and no duplicates on a second check. The old client secret and the downloaded sign-in files are deleted.

**Next:**
1. Work whose due day had passed before the email arrived is no longer suggested, unless the email still asks for it (“late”, “overdue”, “missing”…). Committed as `d48ad7d` and installed on Dec 23. Pushed to `main` the same day.
2. The user accepts morning email (G-21): add a suggestion as a task and disconnect one mailbox.

## December 22 · Track, Inbox and Study in chat (Claude, built and committed)

**Gate override (Dec 22).** Told that seven of the user's acceptance checks are still waiting, the user answered “Yes, start” for one build: the chat reads the Track page and works with Inbox and Study. It covered that build only and is used up. The build is finished and committed to local `main` at the user's request: [review record](reviews/2026-12-22-chat-track-inbox-study.md).

**Next:** the user tries it in the installed app (new G-12 row). It has not been independently reviewed.

**Morning email: sign-in test only.** Course mail arrives in both mailboxes, personal Gmail and Berkeley. With seven acceptance checks still waiting, the user answered “Build the test” (Dec 22). That override covers `tools/gmail_spike.py` only, which is built and was run on both real accounts on Dec 23. It asks for read-only access, shows label names and counts, and saves nothing. The user follows the [setup steps](reviews/2026-12-22-gmail-sign-in-test.md) and reports both results. Dec 23: Google refused to create a project in the Berkeley account (no Project Creator permission), so setup there is blocked; with the user's OK, a Testing mode project in the personal account now has both addresses as testers; Berkeley allowed the sign-in and reading, and the personal account works too. Open: the BearPlans label did not save in either mailbox, and the client secret must be replaced before lasting use. The rest was approved and built on Dec 23, see above. AGENTS.md rules out cloud models such as Gemini.

## December 22 · Assistant everyday requests (Claude)

The user asked to check the chat's functions, cover edge cases and research how people rely on chat. Wrong cards, wrong answers and unread dates were repaired, and moving a planned day now really moves it. **G-06 stays open** until the user retries the chat. Details, proposed defaults and known limits: [review record](reviews/2026-12-22-assistant-everyday-requests.md). Research: [how people rely on chat](plans/second-brain/research/chat-reliance/README.md).

**Gate override (Dec 22).** Told that six blocking gates are open against a limit of three, the user answered “yes, built it” for one build: the chat remembers the last task mentioned, so “move it to Friday” works. The override covered that build only and is used up. The build is finished, and committed and pushed to main at the user's request: [review record](reviews/2026-12-22-assistant-last-task.md).

**Next:**
1. The user retries the chat for G-06, in the installed app. It has had Track, Inbox and Study in chat since Dec 22 (now `22f6952`).
2. The user decides on more abilities. Six gates are still open, so each needs the user's OK. Suggested order: take a task off a day, correct an open card (“actually Sunday”), set a start time, several changes in one reviewed list, delete.
3. The last round of last-task repairs has not been independently reviewed.
4. `Feed.test.tsx` “a review item opens that task in Plan” can fail on a very busy computer: it checks a highlight that is removed after 1.6 seconds.

## macOS 27 Figma design (Dec 22, Claude, every main screen drawn; app build approved and started)

The user asked to set the Figma design up on Apple's official macOS 27 kit and
chose **"Apple kit, Atelier look"**: Apple's components with the Atelier colours
and type. Figma only; no app code changed.

- File `Sxhit2hudslGGvwqkxpX8G`, new page "macOS 27" (`214:5`): light sheet
  `214:6`, dark sheet `214:127`.
- Added collection "Color macOS" (`VariableCollectionId:213:5`, 27 colours, Light
  and Dark, values from `frontend/src/styles.css`) and eight `Mac/` text styles.
  The existing "Dimension" collection is reused. Existing screens, components,
  colours and styles were not edited. Restore point: "Before macOS foundation".
- Checked: both sheets by screenshot; every swatch and text layer is bound to the
  new colours and styles.
- **Apple's kit still cannot be used from the connected account.** The user reported
  accepting the licence, the kit was added to the file and Figma was reconnected, but
  imports still return "Not permitted to upsert from library". A non-Apple community
  kit imports normally. The user then chose **"Draw Mac-style parts"**: original parts
  following Mac conventions, not Apple's components.
- Built from original parts: "Mac parts" (`226:9`) with window controls `226:11`,
  button `226:92`, segmented control `226:105`, checkbox `226:114`, tab
  `231:276`, icon button `231:297`, day dot `226:153`, menu item `226:162`, task row
  `229:98` and task menu `229:101`; four scene colours; and the Today sample in
  light (`229:110`) and dark (`229:291`), 1280 by 832, with made-up tasks.
- The first sample used a sidebar. The user chose **"Use top tabs"**, matching the
  app, so the sidebar was removed. The right-click task menu is new and needs
  approval before any build.
- Checked by screenshot, both modes; computed contrast for main text and buttons is
  5.1:1 or better. Pale button hover text missed 4.5:1 in lapis, so it uses ink. Not checked: phone width, 200% text, long titles.
- Licence: the 2023 text limits mock-ups to software for Apple systems and bars
  embedding the resources in products. Keep kit designs to the Mac app, and check
  the current terms.
- `design-dna.md` lists older dark values (for example canvas `#16140f`); the code
  has `#121214`. The code was followed.
- The user then asked to "Design Week next". Week is drawn in light (`233:302`) and
  dark (`233:533`), 1280 by 900, with seven days in the app's 1080 px column. New
  parts: week card `233:258`, day heading `233:273`, disclosure `233:286` and week
  task menu `233:289`. Checked by screenshot in both modes; no text overflows its box.
- Differences from the app to settle before a build: the date is the page title (the
  app shows "Plan" with the date below), card actions appear on hover and in a menu,
  events read "3 events" instead of "From your calendar (3)", and the completion
  sentence is reduced to counts and a bar. The time zone line, closed weeks, Due
  items and drag states are not drawn.
- The user then asked to "Design Track next". Track is drawn at 1280 by 832 in two
  states: choosing a task (light `235:554`, dark `235:916`) and a running session
  (light `235:755`, dark `235:1117`). New parts: pine sapling `234:520` (the app's own
  artwork, with seven tree colour variables), dial `234:575`, pop-up button `234:605`,
  number field `234:629`, up next row `234:632`. Checked by screenshot in both modes;
  no text overflows its box.
- Track differences from the app to settle before a build: the timer and the task list
  sit side by side (the app stacks them), a running session uses the task name as the
  page title, Streak details and Tree shop sit beside the title instead of at the
  bottom, "Refresh task choices" is left out, and the running tree note is two lines.
  Not drawn as windows: ready, paused (dial part only), saving, recovery, failed and
  finished states, the opened streak and shop panels, and the hidden-rewards version.
- The user then asked to "Design Projects next". Projects is drawn at 1280 by 900 as
  the project list (light `238:825`, dark `238:1184`) and the Edit task dialog (light
  `238:1027`, dark `238:1384`). New parts: project row `237:851`, project task menu
  `237:854`, field `237:892`, and a `color/scrim` variable behind dialogs. Checked by
  screenshot in both modes; no text overflows its box.
- Projects differences from the app to settle before a build: row actions appear on
  hover, with Add subtask and the planning actions in a menu (the app shows its
  buttons all the time); "Start tracking" reads "Start"; "work items complete" reads
  "done"; notes show only in the editor; a parent task's progress bar sits at the
  right of its row. Not drawn: the Done list, adding or renaming a project, New task,
  subtask editing and removal, bCourses badges, empty, loading and error states.
- The user then asked to "Design Study next". Study is drawn at 1280 by 832 as Review
  with the answer revealed (light `241:1228`, dark `241:1505`) and Cards (light
  `241:1342`, dark `241:1619`). New parts: rating `240:1227`, text area `240:1242`,
  search field `240:1257`, study card row `240:1278`. Checked by screenshot in both
  modes; no text overflows its box. This is design only and does not close G-20.
- Study differences from the app to settle before a build: Edit and Archive appear on
  hover; due counts sit under the title; the tagline is an italic note under the review
  card; the "saved in this app, no AI" line, "Recall before you reveal", Refresh
  buttons, character limits and the unconfirmed-save note are left out; the rating
  caption is shorter; due cards read "Due now" and review dates drop the time. Not
  drawn: the question before Reveal answer, all caught up, editing a card, archived
  cards, save errors and retry, loading and empty states.
- The user then asked to "Design Stats next". Stats is drawn at 1280 by 900 as the
  dashboard (light `243:1400`, dark `243:1770`) and the forest (light `243:1656`, dark
  `243:2024`). New parts: stat tile `242:1404`, project share row `242:1407`, session
  row `242:1431`. The forest is the app's own artwork rendered with made-up trees and
  uploaded as vectors; its colours are fixed per mode, not variables. The user allowed
  `mcp.figma.com` in the cloud environment for that upload. Checked by screenshot in
  both modes; no text overflows its box.
- Stats differences from the app to settle before a build: filters sit beside the view
  switch instead of in their own panel; panels sit two across; chart bars are solid
  lapis with minute labels at the side (the app uses faded ink bars); the Streak tile is
  left out to match Today's "days focused"; closed weeks show open, without the missed
  total or the note on how missed is counted; session correction appears on hover;
  the correction lead-in line and both Refresh buttons are left out. Not drawn: other time
  ranges, the calendar, the project menu, a selected tree's details, the correction
  form, hidden rewards, empty, loading and error states.
- The user then asked to "Design Feed next". Feed is drawn at 1280 by 832 before a sync
  (light `244:1654`, dark `244:1939`) and after one (light `244:1785`, dark
  `244:2070`), the second with an unfinished task from earlier in the week. New part:
  review row `244:1651`. Checked by screenshot in both modes; no text overflows its box.
- Feed differences from the app to settle before a build: a visible count under the
  title (the app keeps a summary for screen readers only); an arrow on each row; no
  sepia edge on earlier tasks; sync results are listed by service with the time, and
  Open Settings is a button instead of a link. Not drawn: syncing in progress, sync
  errors, nothing due, loading and load errors.
- The user then asked to "Design Assistant next". Assistant is drawn at 1280 by 832 as
  a fresh start (light `247:1872`, dark `247:2167`) and a chat with an answer and a
  suggested change (light `247:1999`, dark `247:2294`). New parts: chat row `246:1850`,
  change card `246:1884`, question box `246:1935`; new text style "Mac/Answer lead".
  Checked by screenshot in both modes; no text overflows its box.
- Assistant differences from the app to settle before a build: the start screen asks
  "What do you want to know?" in the middle instead of an intro sentence; chat search is
  hidden until there is a chat; the change card says only "Not applied yet"; sources
  read "5 tasks used" and start closed; the line with model, seconds and "Read only"
  under each answer is left out; Rename is a button. The change card's title is sample
  wording. Not drawn: answering in progress, questions back to the user, open sources,
  search results, renaming, no local model, errors, the narrow layout.
- All seven tabs now have a sample (Plan as Today and Week). The user
  then chose "Plan the app build".
- Plan: [Mac design into the app](plans/2026-12-22-mac-design-into-app.md),
  12 tasks (0 to 11), restyle only. Checked on Dec 22 before planning: frontend typecheck passed; unit
  tests 479 passed, 1 skipped. Build, backend and browser tests were not run (no Python
  packages in this container).
- **Approved Dec 22.** After being told that seven owner checks are waiting (G-14, G-16,
  G-18, G-04, G-05, G-06 and G-20), the user said **"Approve and start"**. This covers
  this plan only, with its four defaults; the seven checks stay open. The build runs in
  one session. The user later asked for more agents in parallel, so four independent reviewers, one
  per part of the app, replaced the single review at the end.
- **Built: all 12 tasks**, reviewed and fixed ([review](reviews/2026-12-22-mac-design-into-app.md), [final checks](COMPLETED.md)). Waiting on the user: the nine "Mac design" rows under G-12 in [Gates](GATES.md). Main at `a7a4af0` is merged into the branch and tested (Dec 22). Merged into local main later on Dec 22 at the user's request, together with the Assistant changes; no pull request. The first start of this version upgrades the database from schema 28 to 32, after saving a copy in `backups/`.
- Baseline before any app change: on this container the first page load takes 4 to 4.5 s (glass is
  drawn in software), so tests with a 5 s limit fail by timing. **Every browser result in this
  work used 30 s waits**, set outside the repository, so it would not show a page that became slow.
  `test_wide_layout_browser.py` had failed before this work because it needed Ollama running; Task 9
  fixed that.
- The plan asks for `python3 tools/check.py` after every task. That was **not** done; each task ran its
  named browser tests, typecheck, build and the frontend suite.
- Full run at `7310079` (after Task 9, 30 s waits, four groups at once): 1455 passed, 1 skipped, 1
  failed. The failure, `test_project_task_subtask_journey_survives_restart`, happened just after the
  test restarts its server while the machine was overloaded, and passed four times out of four after.

## December 21 · Backend infrastructure and Inbox screen, merged to main

The user asked “Claude stopped, go ahead and have the team continue with R1 and the rest of the backend infrastructure from our master development plan until everything is ready for me to review.” Parallel coding workers were explicitly authorized for this plan. Zero User rows in trial/alpha blocking tables at intake. R0’s Forest browser failure remains an independent frontend issue. No authorization to change frontend, merge, enable providers or bypass checks.

All four assignments start at `d0255f5`, attempt 1. The lead serializes integration on `codex/assistant-infrastructure`. Each worker uses a separate checkout and synthetic tests. No worker edits shared records.

| Owner | Branch | Exclusive files and outcome |
| --- | --- | --- |
| W1 lead | codex/assistant-infrastructure | Inbox, resume and opportunities, 0029, app wiring, cross-domain checks and R0 carry-in |
| W6/W2 | codex/infra-sources | intake modules, 0030, source isolation, refresh/replay tests and intake review |
| W3 | codex/infra-study | academic modules, 0031, syllabus, practice and demand tests and academic review |
| W5 | codex/infra-planning | dayplan modules, 0032, scheduling, reversal, weekly tests and dayplan review |

### Resume here: merged to local main (Claude, Dec 21)

Codex stopped at 17:40 near its usage limit with nothing committed. Claude took over all four rows above as orchestrator, with coding agents and an independent review agent. **Codex must not resume those rows from its own copies.** The current code is on main. The `/private/tmp/bp-infra-*` and `bp-r0-*` folders are old copies.

| Part | State | Contract |
| --- | --- | --- |
| Inbox, resume, opportunities (0029) and sources (0030) | Accepted by review, merged | [infrastructure review](reviews/2026-12-21-infrastructure.md) |
| Study and course facts (0031) | Accepted by review, merged | `2026-12-21-academic.md` in the same folder |
| Day planning (0032) | Accepted on the third review, merged | `2026-12-21-dayplan.md` in the same folder |
| R0 Forest browser test | Accepted by review, merged | `tests/test_forest_scene_browser.py` |

Checks: 1,586 non-browser backend tests passed. Browser suite 107 of 108; the weekly test then passed three of three reruns. Frontend and extension checks passed. The infrastructure review lists details and known limits.

The Forest failure was in the test. With some random tree shapes, a front tree's tip covers the exact centre of the tree behind it, where the test clicked. The test now fixes that arrangement and clicks a visible part, at all three widths.

**Next:**
1. Done at the user's request: both pieces were committed and merged to local main as `0488893`. `python3 tools/check.py` passed as one command on the identical tree first: 538 frontend, 1,696 backend and browser, and 9 extension browser tests. Pushed to GitHub on Dec 21 at the user's request.
2. Done on Dec 22 at the user's request: the installed app now runs `c48b629`, with the Mac design and database schema 32. It still runs a fixed release folder, so later work on main needs another install. Steps and going back: [after the UI/UX update](plans/2026-12-11-prototype-becomes-app.md#after-the-uiux-update-update-the-installed-app-deferred-by-the-user-dec-21).
3. Small follow-ups: likely timing gap in `tests/test_weekly_browser.py` near line 208; a stale-calendar warning in day plans; Assistant Undo after a block is locked.

No provider was connected and no real data was used. R2 to R4 have backend support only, so none of R1 to R4 is complete.

### Inbox screen, R1a and most of R1b (Claude, Dec 21, merged `0488893`)

The user asked to build the Inbox screen. It sits after Feed in the bar and under More on phones. It captures text, makes one task (Today by default), edits, splits, links to an existing task, brings back later, parks, dismisses and moves back. An unconfirmed save survives a reload and is checked with the same request. Files: `frontend/src/Inbox.tsx`, `inboxModel.ts`, `inboxRecovery.ts`, `atelier-inbox.css`, their tests, `tests/test_inbox_browser.py`, and small edits to `App.tsx`, `More.tsx`, `api.ts` and `main.tsx`.

- **Review:** the first round found two serious defects (one refused value could turn off all Inbox saves; an open form could overwrite another window's edit) and four smaller ones. All were repaired. The second round accepted all eight criteria and found two small issues, also repaired and tested by the lead, not reviewed again.
- **Checks,** in a disposable copy joining this frontend to the backend branch: typecheck, 538 unit tests (1 skipped) and build passed on the final code. All 110 browser tests passed; after the last small repairs to `Inbox.tsx`, only the Inbox, Study and Feed browser tests (Inbox alone after the final focus repair) were rerun. Looked at 390, 700, 800 and 1280 px, mostly in light and dark.
- **Not checked:** two real windows saving at once, a real phone, a screen reader.
- **Not built:** opportunities, resume notes (R1c), next-action suggestions (R1d). A changed source can be marked as reviewed, but the screen does not show the source itself.
- **Known limit:** if the stored record of an unconfirmed save is damaged, Inbox changes stay off and the app offers no way to clear it. This matches task capture.

## December 21 · Executive assistant planning handoff

**Planning complete. R0–R7 implementation has not started under this plan.** The user wants one home for todos, calendar-aware editable schedules, academic and email intake, internship and research support, and no passive usage measurement. The [master plan](../BearPlans_Build_Plan.md) supersedes the separate Tasks-page rule and old study-first sequence. See the [28 packages](../BearPlans_Dated_Roadmap.md), [six-stream crosswalk](plans/second-brain/README.md), [orchestrator rules](plans/executive-assistant/ORCHESTRATOR.md) and [documentation review](reviews/2026-12-21-executive-assistant-plan.md).

Reconcile the older intake below with main at `c18dfb7` or its successor. The [Track chain review](reviews/2026-12-21-daily-streak-chain.md) documents a distinct metric. S1, CLI and synthetic source proof are inputs to verify. Previous branch checks do not establish combined readiness. [Gates](GATES.md) has empty trial and alpha blocking tables at this inspection. December 18 deferrals remain unverified and scoped to their original build. No gate or live permission changed.

**Next on implementation authorization** — Recheck worktrees, active slices and gate count, announce the count and pin R0a on disposable data. Keep the single main writer and two engineering lanes. Record future claims here only. Continue repair through combined review within the authorized scope.

## Earlier handoff and evidence

## Manual Study S1 authorization (Dec 18, review only)

After hearing the six waiting owner checks, the user chose on December 18,
2026 at 9:34 a.m. Pacific: **“Override for manual study cards and spaced
review only”**. This covers S1 on disposable test data and a review branch.
It does not cover later features, native installation, provider/account
activation, real records, or release approval. Existing deferred checks
remain unverified and are due at integrated evaluation. The assembled
implementation passed scoped Linux and Chromium tests; see the [S1
review](reviews/2026-12-18-study-s1-replay.md). Owner acceptance
[G-20](GATES.md#study-s1-owner-acceptance) is deferred and unverified.
Rollback to the prior build requires a verified pre-upgrade backup.

## Integrated build intake (Dec 18, 2026)

**In progress; no new slice has passed at this checkpoint.** Review baseline:
`bf1efa1f6f404daf1840b1df0ffd514d58108c31`, tree
`0254290bb38bd57160b4165492321c44f32dbf38`.

After being told six owner checks were waiting, the user said on December 18:
> you can tell the team to go ahead, test and work on all the features, they don't need me until everything are built so I can check and evaluate the app.

G-14/G-16/G-18 and G-04/G-05/G-06 are [deferred, not passed](GATES.md#december-18-build-only-deferral)
during this build, and all six are due again at integrated evaluation.
The build intake is S1 manual cards, Phase 0/1 read-only local CLI
(status/tasks), and a synthetic Phase C source proof. Each lane retains
its own review record; see the [intake checklist](reviews/2026-12-18-integrated-build-checkpoint.md).
No native install, merge to main, live provider consent, account access or
new release has been verified. Automated acceptance requirements remain.

## Rewards display and focus activity (Dec 18, review candidate)

Six user-owned trial/alpha gates remained open (G-14, G-16, G-18, G-04, G-05,
G-06). After being told the count, the user chose **“Override for rewards/streak
only”** on December 18, 2026. This override covers this display-only build,
not later reward policy, study, schema, account, or integration work.

Settings → Appearance now offers Hide rewards. Focus activity counts days with
confirmed focus without requiring consecutive days. The preference changes
presentation only; it does not change the existing streak, ledger, timer, or
forest data. See the [review](reviews/2026-12-18-rewards-display.md).
The optional display check remains open as G-19. At this earlier checkpoint, the six existing trial/alpha checks were
unchanged; their later build-only deferral is recorded above.

## Design rules (Apple HIG) and the user's notes (Dec 15, branch `design-rules`, in progress)

`DESIGN_RULES.md` added (setup skill checklist plus BearPlans rules; the kit's own dialogs are an allowed glass-on-glass exception). Audit: [2026-12-15-design-rules-audit](reviews/2026-12-15-design-rules-audit.md). The user approved all fixes, including visible ones. Done by Sonnet 5.5 agents:

- **Text and contrast:** all font sizes in rem; body text and titles 16 px, meta 13–14 px, nothing under 12 px; darker sepia and muted greys; a `--color-control-edge` for checkbox and field edges.
- **Touch and focus:** 44 px hit areas on every control (visibly 44 px on phones), 8 px between glass buttons, a focus ring on every control including kit glass buttons.
- **Phone tab bar:** Feed, Plan, Track, Projects, More (`#more` lists Stats, Assistant, Settings); `viewport-fit=cover` and safe-area padding; Escape closes New task from anywhere; Feed Sync card is a CSS panel (no glass on glass).
- **User's notes:** "Plan" and "Track" are the big titles (date / task name smaller below); the Stats manual date sits inside the Time box; Forest land is an n×n square (n = max(2, ceil(√trees))) that fits its frame; Week breaks out of the 1080 px column (up to 1680 px) and shows 7 / 5 / 3 / 1 days by width, with Earlier/Later days buttons, and the Plan header aligns with it.
- **Dark mode to Apple's guidance:** neutral base `#121214`, elevated `#1c1c1f`, raised `#2a2a2e`; three text levels (≥ 7:1); accent `#3c66d4` with accent-ink `#9db8f5`; sepia `#d9bc94`; Forest and sky adjusted; `prefers-contrast: more` and `prefers-reduced-transparency` supported. The in-app System/Light/Dark setting is kept although Apple advises against it.
- **Checks:** tsc clean, vitest 420 passed / 1 skipped, build passes, kit diff only LICENSE. Browser tests: the first-round run had 10 failures (old sizes, new bottom bar); a full run on the final state is in progress and its failures still need fixing. Not yet re-audited.

### Resume here
1. Browser tests updated for the new design (Dec 16): one app fix (Week card reorder needed `onDragEnter`), 12 tests updated to the new layout (phones reach Stats/Assistant via More; `open_screen` helper in `tests/test_e2e_browser.py`). Every changed file passes alone; a 14-file combined run had 10 timeouts while the machine was under heavy load. Run one clean `tools/check.py` on a quiet machine to confirm.
2. Re-run the design-rules audit; look at the dim reorder arrows in dark and the kit glass buttons' contrast.
3. Local only, never commit: `frontend/vite.swarm.config.ts`.

## Swarm refinement to match the 5180 prototype (Dec 13–15, Claude + Sonnet 5.5 agents, uncommitted)

The user asked to keep refining the live app until it matches the prototype on port 5180, using many agents and asking only on true obstacles. Five rounds of Sonnet 5.5 agents, each owning separate files in this worktree, with two screenshot audits (1280 and 390, light and dark) between rounds. All on top of `a46e932`, uncommitted.

- **Frame:** full-width header, flat nav track with a white active pill, gear button (`assets/atelier/gear.svg`), no focus ring on programmatic heading focus, thin CSS chevrons for `details > summary`, plain links in accent ink, sketch mask aligned to the 1080 px column.
- **Plan:** header at the prototype's height, Add task in the accent, kit glass checkbox (`PlanCheckbox` in `Today.tsx`, with `describedBy` so failure messages stay attached), Week title "December 7 – 13, 2026", week navigation on the right, text-only day strip on phones with muted inactive days, pale-pill card actions, no title hyphenation. At 640 px and below, Add task and Add project are round icon buttons so the switch and week navigation fit on one row.
- **Projects:** every project is its own panel (`tasksByProject`, `refreshAllTasks` in `App.tsx`), compact rows, `PlanCheckbox`, pale-pill actions and disclosures, rebuilt task dialog (Cancel before Save), Done as per-project panels grouped by week.
- **Track and Forest:** pale-pill "Streak details" and "Tree shop"; Forest shows only "Forest" and "N trees" with a pill Refresh, and the plot is capped at 360 px and scrolls (trees keep their size).
- **Feed and Stats:** prototype meta wording, Sync and summary as GlassCards, Time as a GlassSelect, chart with value labels, weekday labels, a dashed goal line and caption, new "Top projects" (real data), "By closed week" disclosure, "History" renamed "Sessions", full-width hero with four metrics, centred streak caption.
- **Assistant and Settings:** one-row composer (also at 390), Settings tabs in the head (GlassSelect at 720 px and below), single pane panel, Profile inputs with the prototype's soft glass shadow, duplicate "Skills" and "Resume text" headings visually hidden (labels kept), glass-style Profile radios.
- **Kept live-only on purpose:** Close week and Correct session inline, the isometric Forest plot, Projects' live actions, the Assistant model select, Settings' Back to work. The separate streak card on Stats was removed on Dec 15 (the prototype shows the streak only in the summary; a failed streak load now reads "Streak: Unavailable" there).
- **Tests:** browser and unit tests were updated only where they pinned the old design (class names, duplicate kit labels, new wording); app fixes where behaviour was lost. The timer test now waits for the dialog's glass to finish its first draw before timing the save (the user chose this on Dec 15; the 3 s bound is unchanged): the kit's one-time software-GL frost compile (about 2.9 s, also present at `a46e932`) could land inside the timing. The Forest popup test's wait now also covers top and bottom, as its comment intends. A "glass warm-up" workaround was tried and removed because it froze the first click in the drag tests.
- **Checks (Dec 15):** `tools/check.py` all 6 steps passed (frontend 413 passed / 1 skipped, backend 1,263 passed / 1 skipped, extension e2e 9 passed); kit diff only LICENSE.
- **Not seen with real data in the final pass:** the Mac restarted mid-run and wiped the disposable data, so the last look was at an empty app (Plan matched). The agents' screenshots with sample data covered every screen.
- **Local only, never commit:** `frontend/vite.swarm.config.ts` (deleted at the end) and the `atelier-live-dev` entry in the main checkout's `.claude/launch.json`.

### Resume here (next session)

1. The swarm work is uncommitted on `atelier-live`; ask the user before committing.
2. Next: the user tests the whole app against 5180 and lists anything that still differs.

## Prototype becomes the app: slices 2–9 (Dec 11–13, all built; slices 4–9 uncommitted)

Slices 2–3 committed as `9e5950d`. Slice 4 by Opus 5.5; slices 5–9 by Sonnet 5.5 (the user's choice, Dec 12). The user asked to finish every slice before they test the app. Slice 2 by Claude; slices 3–9 by Sonnet 5.5 subagents, one at a time in this worktree, each reviewed by Claude before the next. Patterns: `docs/plans/2026-12-11-prototype-becomes-app.md`.

- **Slice 2, Plan › Today and Track (Claude):** prototype head (crumb, date as title, "N to do · N done · planned"), Today as events + tasks + earlier panels beside the streak card, rows with arrow Earlier/Later and Start (the running task shows its time left and Open timer); Track as one frosted card with a dial and the session tree inside, choices for length and species under Start, Up next and the task picker below. Every live behaviour kept (reorder, drag, conflicts, recovery, failed finish, mark done with Undo, Next task, shop, streak details). Keyboard hint lines removed (Settings › Shortcuts, slice 8). New files `atelier-today.css`, `atelier-focus.css`; `DailyStreak` gains `variant="card"`; `SessionTree` gains `art`. Checks: tsc clean, vitest 410 passed, browser tests for Today (10), Plan header (2), timer, wide layout pass after updating them to the new layout. Seen in the app at 1280 light/dark and 390: Today, Track running, saved and needs-review states. Full `tools/check.py` waits for slice 9.
- **Slice 3, Projects (Sonnet 5.5):** Projects is its own section in the main navigation (`#projects`, between Track and Stats; the Plan header's Projects button and the drawer are gone, P and Ctrl+P go to the section). Head with crumb "Projects › Active/Done", 40 px title and a project count; Active/Done tabs and the one Add task button on the right; a switcher panel (project pills, Rename, Add project) above the chosen project's task panel; rows with the native check, meta line, notes, progress bar for a task with subtasks, Start tracking, Edit, Add subtask, and the existing Plan task controls. Edit task, edit subtask and add subtask are one Liquid Glass dialog (`GlassDialog`) holding the old form (title, notes, deadline, estimate, Remove subtask with its confirm); closing it with changes keeps a draft that comes back with "Your unsaved changes are back. Start over" (the prototype's editor behaviour). New task (capture with recovery, per-project drafts, Keep draft, pending-save review) is a kept-mounted glass dialog too; pending-save and load-error notices are panels. New files `Projects.tsx`, `atelier-projects.css`, `openDialog.ts`; `App.tsx` lost the drawer, `TaskRow`, `TaskForm`, `TextForm`; drawer-only rules deleted from `atelier-projects-drawer.css` (shared form rules stay until slice 9). Shortcut guards now see glass dialogs (`OPEN_DIALOG`); `test-setup.ts` shows `[popover]` elements the way a browser does. Done is still the live `DoneView` (by week, all projects) inside a panel, not the prototype's per-project grouping. The project list loads one project's tasks at a time, as before (the prototype shows every project at once). Tests changed: App (drawer test became a section test; "child save preserves another editor" became "editor cannot be dismissed while saving"; new draft test), Countdown (Projects reached by link; timer test pauses before the modal dialog opens), Feed (nav links), 20 browser files (Projects link, dialog editor, `.project-task` selectors). Full `tools/check.py` waits for slice 9.
- **Claude's review of slice 3:** tsc clean, vitest 411 passed / 1 skipped, build passes, kit diff only LICENSE; Projects seen at 1280 light in the app. Deviations the user may want to weigh in on: one project shown at a time (pills), not the prototype's all-projects panels; Done stays the live by-week list. Full `tools/check.py` after slices 2 and 3: all 6 steps passed (frontend 411 passed / 1 skipped, backend 1,263 passed / 1 skipped, extension unit and e2e 9 passed).
- **Slice 4, Plan › Week and Close week (Sonnet 5.5):** Plan header keeps its geometry and gains the prototype's sub line ("3 to do · 2 done", or "Closed · 2 of 5 complete"; hidden at 640 px and below so the switch does not move). Week is a status panel (Open/Closed badge, completion with an accent meter, the closed week's saved note), the Closed-week history GlassSelect, then seven frosted day columns (prototype `.day-col`: weekday and big date, Today pill, task load, a sepia "Due" list of unfinished deadlines that day, calendar events, planned tasks, "Nothing planned", an "all done" note) and, below 47.5rem, one day with a frosted tile picker (hand-built tablist + GlassLens, drop targets kept). Planned task: native `.row-check` box and title, then grip · start time · project, estimate · due, arrow Earlier/Later group, Start tracking, Move or remove (slice-1 refocus effect kept). Close week and carryover stay inline (not the prototype's dialogs): a status line under the week with End Week / Carry unfinished work (pale accent glass), and the review, choices and preview as panels with glass Cancel / Close week / Review / Apply buttons; every step, error and lost-response path unchanged. Timezone note moved to the bottom. New `atelier-week.css` (all classes `wk-*`; `.weekly-planner`, `.weekly-planner-closed`, `.drag-indicator`, `.placement-drag-handle`, `.reorder-over`, `.order-step` kept as test hooks with harmless old rules). Tests changed for the new class names only (WeekActions, WeeklyDrag, Feed, App unit tests; 12 browser files). No Week shortcuts removed (Alt+↑/↓ reorder and Esc to cancel a drag stay; list them in slice 8). Checks: tsc clean, vitest 411 passed / 1 skipped, build passes, kit diff only LICENSE, 52 week-related browser tests passed. Not seen in the live app (no preview server); looked at test screenshots at 375, 640, 800, 1440 light/dark.
- **Claude's review of slice 4:** tsc clean, vitest 411 passed / 1 skipped, kit diff only LICENSE; Week seen at 1280 dark in the app. Review found `--color-border` undefined (slices 2–3 panel and row borders were dropped); all three stylesheets now use `--color-line`. Slices 5–9 use Sonnet 5.5 (the user's choice, Dec 12).
- **Slice 5, Feed (Sonnet 5.5):** Feed head (crumb, 40 px title, 30 px at 640 px and below, `.sub` with today's task count) and a two-column grid: the focal frosted Sync card (description, accent Sync button, a sepia "last synced at …" note from this session, or "not synced yet today", and the live per-service results list with Open Settings links) beside "Earlier this week, not done" and "Needs review" panels whose rows open the task (`onOpenTask` → `openTaskFromFeed`/`feedFocus` unchanged; earlier rows keep a sepia edge). Loading and error states are panels (error has a pale-accent Retry). No bCourses/Google logic lives in Feed beyond `runFeedSync`, so nothing else changed. New `atelier-feed.css` (old file overwritten; classes `feed-screen`, `fd-*`; imported after `atelier-week.css`; old `atelier-feed-*` rules left in `glass.css` are dead until slice 9). Tests changed for the class rename only (`atelier-feed-item-earlier` → `is-earlier` in Feed.test.tsx and test_feed_browser.py). Feed had no keyboard shortcuts of its own (items are buttons: Enter/Space). Checks: see the slice report.
- **Slice 6, Stats, Forest and Correct session (Sonnet 5.5):** Stats head (crumb "Stats › Dashboard/Forest", 40 px `h2` title, 30 px at 640 px and below, `.sub` with the chosen range, Dashboard/Forest tabs on the right). Filters panel (Day range tabs, manual dates button, project menu with search, unchanged behaviour) sits beside the Today-style streak card (`StreakCard`, replaces `CompactStreak` on Stats). Dashboard: one focal frosted summary card (Focused with exact title, Tasks done, Missed tasks), Focus per day as a panel with the goal and average lines, By closed week as a disclosure panel, History panel (saved sessions, Refresh, pencil, correction history, reversal). Correct session stays inline (interval seconds, reason, Review correction, preview with coins and tree, Apply, retry after a lost response, 409/422 re-edit, Undo toast) restyled with the prototype fields and preview wash; it is not the prototype's minutes dialog because live corrections edit saved intervals. Forest is a panel (count, "N mature · N unfinished", Refresh forest, tree popup unchanged with the slice-1 `placePopup` fix). The prototype's per-day folding of sessions and its Time select (Last week) were not ported; live "All time" kept. New `atelier-insights.css` (classes `ins-*`; imported after `atelier-feed.css`); the forest scene SVG classes (`.forest-scene*`, `.tree-art`) and `.forest-tree-popup` keep their old harmless rules. Tests changed for class renames (`atelier-stats-*` → `ins-*`), the Stats page now has an `h2` "Stats", the streak text check, and the removed hint line "Enter reviews · Esc cancels" (shortcuts for slice 8 Settings › Shortcuts: in the correction editor Enter reviews, Esc cancels or leaves the preview; project menu Esc closes, Up/Down move). Old `atelier-stats.css` and its `glass.css` rules are dead until slice 9. Checks: see the slice report.
- **Slice 7, Assistant (Sonnet 5.5):** Assistant head (no crumb in the prototype; 40 px `h2` title, 30 px at 640 px and below, `.sub` "Answers come from your saved plan. Changes wait for you to apply them.") and the prototype's two columns: a 240 px chats panel (New chat, Search chats, date groups, search results with snippets, pencil rename per row) beside the chat panel and a sticky glass composer. Chat panel: head with the chat's name as an `h2` and a Rename link (inline rename kept), unavailable/no-model banner as an error line (Open Settings link, pale Try again), suggestions as pale glass pills, accent-pale question bubbles, answer lead and body, clarify choices as glass buttons, proposed-change cards (Dismiss / Apply / Undo, applying and undoing states, carry-over list, error line; card state still lives in the parent), collapsible Sources with each source's detail, and the model/time/Read only line. Composer: textarea, frosted model select pill, accent Ask / pale Stop (still named "Stop answering"); Esc stops. Below 900 px the rail hides behind a Chats / Hide Chats glass button (Escape closes it, focus goes to New chat); the old floating rail and scrim are gone. Not ported: the prototype's Sent/Seen receipt and its source-via line (the context, privacy, "runs on this laptop" lines and footnote stay removed). New `atelier-ask-screen.css` (all classes `ask-*`, imported after `atelier-insights.css`); `Assistant.tsx` no longer imports `atelier-assistant.css`, and its `assistant-*` rules in `atelier-assistant.css`, `styles.css` and `glass.css` are dead until slice 9 (the `.page > .assistant.atelier-assistant` bleed rule in `atelier-frame.css` was deleted). Tests changed for class names and the new layout only (Assistant.test.tsx; `assert_assistant_layout` in test_assistant_browser.py, rewritten for rail 240 px / 900 px breakpoint; test_wide_layout_browser.py selectors). Shortcuts for slice 8 Settings › Shortcuts: Enter sends, Shift+Enter adds a line, Esc stops an answer, Esc closes the chats list or clears the search box or cancels a rename, Enter saves a rename. Checks: see the slice report.
- **Slice 8, Settings (Sonnet 5.5):** Settings head like the other slices (crumb `Settings › <section>`, 40 px `h2` title, 30 px at 640 px and below, `.sub` line, Back to work on the right) over the live section list (Connections, Google Calendar and bCourses with their status lines, Profile, Assistant, Appearance, Data) beside the pane, restyled as the prototype's pale-accent current row; on narrow screens the list wraps above the pane. New **Shortcuts** pane (`#settings/shortcuts`, `SettingsShortcuts.tsx`): read-only, grouped by Everywhere, Today, Week, Projects, Track, Stats and Assistant, each key checked against its keydown handler; the app accepts Ctrl, never Cmd, so no ⌘ is shown. Forest arrow-key movement between trees is not listed because the code has no such handler. Every live pane and flow is untouched (credential forms, Google and bCourses connect/disconnect/sync options, Profile editor with its leave guard, Assistant model status, Data path copy, System/Light/Dark and Always animate glass; the switch now reads the accent token instead of a fixed blue). New `atelier-settings-screen.css` (classes `set-*`, imported after `atelier-ask-screen.css`), `keyboard.svg` icon. Pane contents keep their `settings-*` names and `.settings-shell` stays as their scope: those old rules set layout, tokens and text only, no backgrounds behind kit glass (`.settings-rows` already is the intended card). Dead until slice 9: `settings-nav-*`, `settings-shell-head`, `settings-body` and `appearance-*` rules. Tests: `Settings.test.tsx` gains a Shortcuts link check, new `SettingsShortcuts.test.tsx`. Checks: see the slice report.
- **Slice 9, remove the old screens and CSS (Sonnet 5.5):** Deleted `atelier-assistant.css`, `atelier-stats.css` and `atelier-projects-drawer.css` (its still-live shared form rules moved to the end of `atelier-projects.css`; its unused `--color-glass-strong` token dropped); the `Statistics.tsx` and `App.tsx` imports went with them. Dead code removed: `CompactTimer` and `TimerControls` (Countdown.tsx; the Track screen has its own controls), `hasPendingCorrection`; no component file was orphaned. Rules whose selectors name a class no `.tsx`/`.ts` (comments stripped), test or `tests/*.py` mentions were pruned with a postcss script (dynamic `is-*`, `tree-*`, `settings-icon-*` and `forest-soil-*`/`forest-top-*` names kept); a few leftovers in `glass.css` (`:is()` lists) were cut by hand. Selectors that sit inside `:not()` or `:is()` were kept. Left on purpose: `getGoogleEvents` (API client), the `compact` DailyStreak variant, the `[data-glass-highlight]:not(.day-choice-pill)` rule (specificity). Stats: the project scope line (`.ins-scope`) is now the last row inside the filters panel with a drawn "Projects:" label (CSS `::before`, so its text is still just the scope); `Statistics.test.tsx` now expects it inside `.ins-filters`. `darkPalette.test.ts` reads `atelier-insights.css`/`atelier-projects.css` instead of the deleted files, pins the new `.ins-bar`/`.is-goal` colour roles, and lost its `.day-choice-*`/`.chip-on` pins (classes no longer rendered). Also `Forest.tsx`: the tree popup is re-placed when the colour scheme changes (panels are frosted only in dark, which changes what `position: fixed` measures from; the old Stats layout hid this, the moved scope line exposed it in `test_forest_scene_browser.py`). Built CSS 337,352 B to 260,505 B. Checks: tsc clean, vitest 413 passed / 1 skipped, build passes, kit diff only LICENSE; `tools/check.py` backend step: 1262 passed, 1 failed, the failure being `tests/test_feed_browser.py::test_feed_is_the_landing_screen_with_review_order_and_manual_run`, which asserts a "Lab and essay" task that the test only creates when the day is not Sunday (test bug on Sundays, unrelated to slice 9; fix by guarding line 136 with `later > today`). Extension steps were not reached because the check stops at the first failure.
- **Claude's review of slices 5–9:** each slice checked (tsc, vitest, build, kit diff) and seen in the app. Claude removed two new subtitle lines that only restated the screen (Assistant "Answers come from your saved plan…", Settings "Connections, your profile…"), matching the user's earlier removals. Fixed the Sunday bug in `tests/test_feed_browser.py` (the "Lab and essay" count is now 1 only when the week ends after today). Final `tools/check.py` on Dec 13: all 6 steps passed (frontend 413 passed / 1 skipped, backend 1,263 passed / 1 skipped, extension unit and e2e 9 passed).

### Resume here (next session)

1. All nine slices are built. Slices 4–9 are uncommitted in this worktree; ask the user before committing.
2. Next: the user tests the whole app (all screens, light and dark, phone width). Deviations from the prototype they may want to decide on are listed in each slice bullet above (Projects one-at-a-time pills; Close week stays inline; Correct session stays inline; Forest keeps the isometric plot; Assistant rail inline below 900 px).

## Prototype becomes the app: slice 1, the frame (Dec 11, Claude, committed `660d3f7`)

On `atelier-live`, per the [approved plan](plans/2026-12-11-prototype-becomes-app.md) (“yes, commit and start the frame”; phases 1–5 committed as `14fa39c`). The live screens now sit in the prototype's frame:
- **Top bar** (`atelier-frame.css`, loaded last): brand left, sections centred, gear right, no band of its own, scrolls away. The nav landmark spans the bar on a subgrid, so `navigation` “Main navigation” keeps its role.
- **Page column** 1080 px, 24 px sides (16 px on phones).
- **Phones (≤640 px):** the same nav moves to a fixed bar at the bottom with a canvas fade; the gear stays top right.
- **Live focus bar** (`LiveBar.tsx`) replaces the compact timer on every page but Track, wired to `useCountdown`: Focusing / Paused / Needs review, title, project, time left, Pause/Resume, Open Track. It keeps the landmark `complementary` “Active countdown”. When the session ends away from Track it squeezes, pops and celebrates (a fade under Reduce Motion).
- **Checks:** `tsc` clean; `vitest` 410 passed, 1 skipped; build passes; kit diff only `LICENSE`. In the browser pane on disposable data: frame at 1280 light and dark and at 390; Pause and Resume from the bar change the real session (paused → running); ending the session from outside played the exit (bar 637 → 60 px, pop, celebration layer seen, then gone).
- **First full check: 6 browser tests failed**, all from the new 1080 px column. Four pinned the old full-window layout and were updated to the frame as decided: the Assistant layout check (`assert_assistant_layout`, used by three tests) now measures against the page column; the wide-layout test checks a centred 1080 px column, 24/16 px sides and a static top bar; the Google settings width threshold is 700 px inside the column. Two were real: the old Assistant's phone margins assumed the old padding (it now fills the column exactly), and the forest popup landed off-screen at 640 px because a frosted ancestor (backdrop-filter) becomes the box `position: fixed` is measured from; `placePopup` in `Forest.tsx` now measures where it landed and takes the offset out. All six pass when re-run.
- **Second full check: 2 failed, both timing.** The forest test read the popup before its resize handler ran after a viewport change; `_popup_inside` now waits up to 2 s for it to settle (it still fails if the popup stays outside). `test_compact_week_reopen_failure_retry` lost focus about 1 run in 10 (10/10 passed on `14fa39c`, 9/10 with the frame): after a failed reopen, `WeeklyPlanner` refocused the checkbox in the next animation frame, which could run before React re-enabled it, leaving focus on the page body (seen in a failing run). It now refocuses in an effect once `busy` is false: 10/10 after the fix. A real keyboard-focus bug from before the frame, which the frame's extra rendering made show up.
- **Third full check: 1 failed, timing.** `test_credential_error_exposes_name_and_description_in_accessibility_tree` sometimes typed the bCourses token before the kit's `GlassInput` had set itself up; the field stayed empty (same element, value "") and Connect stayed disabled (7/8 with the frame, 8/8 on `14fa39c`). The kit can't be edited and a person can't type that soon after load, so the test now waits for the field's `data-glass-ready` and checks the value before clicking: 10/10.
- **Final full check:** frontend typecheck, tests (410 passed, 1 skipped) and build passed; backend tests 1,263 passed, 1 skipped. The run then stopped at the extension step because the worktree had no extension packages; after `npm ci` in `extension/`, `test:unit` passed (16) and `test:e2e` passed (9), run separately.
- **Seen, not fixed (old screens, later slices):** Today rows clip Start at 390 px; once, right after a scripted reload, Stats and the streak showed “Streak unavailable” and an empty page until the requests settled, which they did on their own.

Next: slice 2 (Plan › Today and Track with the live bar), then the remaining slices with Sonnet 5.5 as the user asked. Patterns for every slice are in the plan's “How each slice is built”.

## Live app: the Atelier look, phases 1–5 (Dec 11, Claude, uncommitted)

Branch `atelier-live` from `main` (`6ac6c42`), in the worktree `../Episteme_Bearplan-atelier-live`. The user chose the atelier look on Dec 11 (“I want the Atelier — the one that we have been working on since yesterday”) after the [prototype comparison](reviews/2026-12-11-prototype-comparison.md), and approved phases 1–5 of the [plan](plans/2026-12-11-atelier-live-app.md) (“Approve 1–5”). Restyle-only: no API, schema or saved-data change; acceptance appended to G-12.
- **Tests:** `tests/test_dark_palette_browser.py` now checks the atelier canvas, ink, lapis and wood in the running app.
- **Records:** AGENTS.md (decision; Inter and IM Fell English bundled), the `bearplans-product-design` skill and its token reference.
- **Tokens and fonts:** `styles.css` light and both dark blocks moved to canvas, ink, lapis, sepia and the warm night; new `--color-accent-ink`, `--color-accent-pale`, `--color-sepia`, `--font-note`. Accent-as-text uses moved to `--color-accent-ink` (17 rules). About 90 old ink, ivory and gilt literals replaced across the CSS. Trees keep their own pine. Geist replaced by `@fontsource-variable/inter` 5.3.1 and `@fontsource/im-fell-english` 5.3.1 (exact pins). `darkPalette.test.ts` now pins the atelier values and adds light AA contrast and a trees-not-accent test.
- **Scene:** new `AtelierScene.tsx` + `atelier-scene.css` (sky, haze, clouds, warm light, grain, masked sketch; night variant). The body's sage/ochre light is gone. The sketch only shows beside the page column, and live pages are full width (up to 160rem), so in practice it appears only on very wide displays.
- **Surfaces:** frosted cards paint their fill as a background-image (kit-tint lesson); Dark panels are white 7 %.
- **Type:** page titles 40 px, 30 px under 640 px (Feed, Plan, Projects, Track, Settings; Stats has no page title). No live text was moved to the IM Fell italic yet: there is no short-note line like the prototype's.
- **Found and fixed:** the kit's GlassInput Clear button has no `data-slot`, so the base `button` rule painted it as a solid accent disc in the Assistant's chat search (pre-existing, formerly pine/gilt). Buttons inside `[data-glass-host]` now keep the kit's look.
- **Checks:** `npx tsc --noEmit` clean; `npx vitest run` 410 passed, 1 skipped; `npm run build` passes; kit diff only `LICENSE`. `python3 tools/check.py`: frontend steps passed; backend tests 1,262 passed, 1 failed (`test_dark_palette_browser.py` still pinned the gilt values), updated to the atelier values and re-run alone: passed. The full check was not re-run after that fix. Seen in the browser pane on disposable data (`BEARPLANS_DATA_DIR` in the scratchpad): Feed, Plan Today, Track, Stats Dashboard and Forest (empty), Assistant, Settings, light and dark at 1280; every destination at 640 (no sideways scroll, titles 30 px). Not seen: Week, Projects drawer, Done, a forest with trees, Reduce Motion with my own eyes, 1440+.
- **Known, not changed:** if the system switches light/dark while a screen is open, kit glass keeps its old tint until the screen remounts (seen when emulating the switch on Plan).

Next: on Dec 11, after seeing the live app on port 8793, the user clarified the goal: “I want the 5180 to be the app and the UI/UX design as the whole thing.” The [plan for making the prototype the app](plans/2026-12-11-prototype-becomes-app.md) (uncommitted) waits for approval. It builds on these phases and replaces phase 6.

## Live whole-app UI refinement (Dec 9)

Six user-owned gates block the trial or alpha. The user authorized this single coordinated live UI pass on December 9: “Override the gate limite for the whole-app UI refinemetn”. Scope: the shared app bar, appearance and reading surfaces across Feed, Plan, Track, Stats, Assistant and Settings. The shared navigation and appearance changes are implemented. [Live UI review and verification](reviews/2026-12-09-live-ui-refinement.md). Combined visual acceptance is listed under G-12.

### Resume here

The checkout is mid-merge with `origin/main` (job helper `ce78bde`, gilt accent `09488bd`). Conflict markers are gone, but 13 files are still unmerged and nothing from the post-merge pass is staged. The user finishes the merge and commits; leave `.claude/launch.json` (a local preview config) out of the commit.

The post-merge review fixed the Profile tab selection, the Plan header at phone width, Feed's Sync action and alignment, and the design skill notes. It also synced the vendored kit to `476bd84` (`LIQUID_GLASS.md`). On the merged tree `python3 tools/check.py` passed all six steps: 408 frontend tests and 1,263 Python and browser tests passed, one skipped each. [Post-merge review](reviews/2026-12-09-post-merge-review.md) · [Earlier verification](reviews/2026-12-09-live-ui-refinement.md).

Next: the user commits the merge, then the combined visual review under G-12. Palette decided Dec 11: the atelier look; phases 1–5 are built on `atelier-live` (entry above).

## Walkthrough navigation (Dec 9)

[The shared glass bar](reviews/2026-12-09-navigation.md) is ready to try in all four previews. The revised lens has a softer resting rim and becomes more transparent during dragging; navigation labels stay crisp. Edge grabs retain their pointer offset through reversals. Release over a destination to open it. Touch targets are 44 px tall and vertical swipes scroll the page. Visual acceptance remains with the user.

## Settings and Profile design review (Dec 9)

[The walkthrough and checks](reviews/2026-12-09-settings.md) cover a saved walkthrough appearance shared by direct links, open tabs and reloads, disconnected providers and a proposed local display name with draft recovery. Next decision: whether to adopt a local display name. The walkthrough is the last follow-on screen group listed in the December 8 brief.

## Assistant and Liquid Glass design review (Dec 9)

[The three walkthroughs](reviews/2026-12-09-assistant-glass.md) now share the app’s glass controls. The Assistant sample covers sourced answer, proposal, Apply and Undo.

## Stats and Forest design review (Dec 9)

The [clickable tree-to-session walkthrough and checks](reviews/2026-12-09-stats-forest.md) are ready for review. Both tree time labels now pass the light and dark contrast check. Select the afternoon Pine to inspect and correct the exact session. Live integration is separately scoped.

## Week wrap-up design review (Dec 9)

The [clickable walkthrough and checks](reviews/2026-12-09-week-wrap-up.md) cover closure, frozen history and carryover recovery. The next design decision is whether the refreshed choices give enough context to review the surviving task. Production carryover still rebuilds the selection on refresh.

## Figma logo concept (Dec 9)

The new [Hand-painted lotus proof](https://www.figma.com/design/jobFe4sXDot7BKsej0arNB?node-id=331-8929)
is ready to review on Foundations. Two hands drawn with simple gold contours
cradle the ivory-white lotus while three loose petals drift above it.
The transparent PNG is in [`frontend/design/brand`](../frontend/design/brand/bearplans-painted-lotus-drifting-petals.png).
The next decision is whether to adopt the painted direction for the app.
[Design review and node ledger](reviews/2026-12-09-hand-painted-lotus.md) ·
[Previous vector studies](reviews/2026-12-08-lotus-in-hand.md).

## Live app: Liquid Glass controls (Dec 8, Claude, uncommitted)

**Electron desktop app (Dec 8).**
- The user asked for BearPlans as an Electron app. No Electron setup existed in the repo, its sibling copy, branch history or Applications, so Claude built one in `desktop/`. It has its own npm package (electron 45.6.2 and @electron/packager 20.3.1, exact pins), `main.cjs`, `package.mjs` and a README.
- The shell runs `launch.py --no-browser`, loads the address the service prints, joins an already-running instance for the same data folder, and keeps the window on localhost (other links open in the browser). Cmd+Q sends SIGTERM through `launch.py`, waits up to 20 s and never force-kills. The log is at `~/Library/Logs/BearPlans/launcher.log`.
- `npm run package` builds an unsigned `desktop/out/BearPlans-darwin-arm64/BearPlans.app` with the lotus icon. It runs this checkout (path in `desktop.json`, which is gitignored).
- Checks, all on a throwaway data folder:
  - `npm start` came up on port 8777 in 2 s.
  - The packaged app opened with `open -n --env …` on 8778 in 6 s; the window showed Feed.
  - In both, quitting stopped the service in 2 s with "BearPlans stopped." in the log.
- npm skipped Electron's binary download on install. Running `node node_modules/electron/install.js` fixed it, and the README documents this.
- Not checked: opening the app on the real data folder, dark mode in the window, and the Google/bCourses sign-in links from inside the window.

**Product design skills (Dec 8).**
- The user asked for the kit's skill to be added as BearPlans' product design skills, with their design DNA integrated.
- `.claude/skills/liquid-glass/` holds the kit's own skill (SKILL.md and references), copied verbatim from bilalgursen/liquid-glass at `54339a38` with its MIT LICENSE. The upstream repo has no newer commits, so the app's kit is current.
- `.claude/skills/bearplans-product-design/` is new. It holds the design DNA: Atelier tokens, material recipes, which glass goes where, the deliberate departures from the kit (frosted panels, a lens nav, the motion opt-in), the per-screen control map, the user's design decisions and the verification steps.
- CLAUDE.md points to both skills. The Codex Figma skill `.agents/skills/bearplans-design` is untouched.
- The app was rebuilt and restarted on real data. 363 tests pass and the build passes.

**Ninth pass (Dec 8).**
- Plan's closed-week history is now a GlassSelect.
- Nav links now drag like the Day range tabs. Native link drag was cancelling the lens press-and-drag; the fix is `draggable={false}` plus `-webkit-user-drag: none` in `glass.css`.
- Checks: 363 tests and the build pass. On real data, the DOM shows the glass select and nav links that are not draggable as links.
- Not checked: a real drag gesture. The drag only animates when "Always animate glass" is on or Reduce Motion is off.

**Eighth pass (Dec 8, Assistant annotations).**
- The user asked to remove four Assistant lines:
  - the "Context: …" line
  - the composer's privacy line
  - "· runs/thinking on this laptop"
  - the footnote under the composer
- The local model is now a frosted pill select with a chevron. It stays native for keyboard and typeahead, and it is disabled while answering.
- Tests were updated to match.
- Checks: 363 tests and the build pass. On real data, the DOM no longer has the four lines and the picker shows qwen3:8b.

**Seventh pass (Dec 8, eight annotations).**
- The resting tab pill (nav, Stats, Day range, Appearance) is now translucent frosted glass: `--glass-pill` is a white wash at 62%, plus a gradient, blur, rim and lift. Tab tracks get a faint groove.
- The Stats Projects filter is a small glass button with a chevron, and the filter row wraps instead of cutting off Day range.
- Week view follows the planner's own width (container query at 52rem): all seven days side by side, with the day picker hidden. Below that width the day picker shows frosted tiles (weekday, large date, month, count badge, Today dot).
- Track: Refresh is aligned with the select trigger. An old `align-self: flex-start` rule in styles.css had pinned it to the top.
- Checks: 363 tests, the build, and a live DOM check on real data (Refresh and trigger bottoms equal, 7 columns at 887px, pill backdrop blur). The tablet day tiles were looked at.
- Not checked: dark mode, and the seven-column cards with long task titles.

**Sixth pass (Dec 8, from the kit docs and three annotations).**
- Why the tabs and the nav didn't slide: this Mac has Reduce Motion on. The kit freezes every spring and lens when that is on, and it has no setting to turn this off. A new `src/motionPreference.ts`, imported first in `main.tsx`, answers the kit's reduced-motion query with "no preference" only when Settings → Appearance → "Always animate glass" is on (localStorage `bearplans.glassMotion`). It defaults to following the system; changing it reloads the page. The theme choice there is now GlassTabs.
- Main nav (`role=tablist` with GlassLens) and the Today/Week tabs: the motion was already wired; it plays once the switch is on.
- Component swaps, made by four subagents, each working in its own files:
  - Stats Day range → GlassTabs (sm).
  - History correction buttons → TintedButton.
  - Track "Task to track" → GlassSelect, with its keys kept away from the Track shortcuts. Refresh is now `lg`.
  - Task title, project name, capture title, bCourses token and Assistant "Search chats" → GlassInput.
  - Earlier/Later → one GlassButtonGroup per row; the disabled item is `aria-disabled`, and the Alt+arrow handler checks for it.
  - Week card start time → GlassDateReel (time, 5-minute steps).
- Kept native, with reasons:
  - The planned-day dates accept any date, including other weeks.
  - The tree species select stays native, so the Track screen has only one stretching select.
  - The Assistant model select is inline text in a sentence.
  - The Settings course and calendar checkboxes are saved with a button, so they stay checkboxes, and the kit Checkbox can't take the row label.
- Shared fixes:
  - `glass.css` now scans all of `src`, and its base layer resets input padding and radius inside glass.
  - The Web Animations stubs moved to `test-setup.ts`.
- Checks:
  - Typecheck, 363 tests (1 skipped) and the build pass.
  - A DOM check on real data (server on 8766, backup `bearplans-pre-glass-preview-20261209T021252Z.sqlite3`) found the select, the Day range tabs, 9 glass fields and the nav tabs, with no alerts.
- Not checked by eye: the motion with the switch on, the narrow layout of the long correction button, the Date Reel in the week card, and the reorder group on real rows.

The user asked Claude to refine the app with the
[liquid-glass skill](https://github.com/bilalgursen/liquid-glass) and chose
“Add to the live app” over keeping it design-only. Claude copied the kit unedited
from commit `54339a38` (MIT) into `frontend/src/components/liquid-glass/`.
It added Tailwind 4.3.3 (no preflight) and UI SDK `0.1.0-beta.13`, pinned exactly.
The Plan Today/Week, Projects Active/Done and Stats Dashboard/Forest selectors
now use GlassTabs. Both Add task buttons use tinted GlassButton in Atelier ink.
Global element resets moved into `@layer base`. Kit buttons (`[data-slot]`) are
excluded from the global button rule. `src/glass.css` gives kit elements only the
preflight they need. The selectors are radio groups (`aria-checked`), and the tests
were updated to match.
Typecheck, 362 tests and the build pass. Claude checked Plan, the Projects drawer,
Stats, dark mode and arrow keys in the built app on throwaway data.

Second pass (user: “keep refined it”): the Feed Run button is the screen's one
GlassActionButton (pending “Running”, success “Done”). Week navigation is a
GlassButtonGroup toolbar. Projects, Close projects and the Settings link are tinted
glass in the surface colour. The app-bar links stay links but sit in a track styled
like the glass tabs. A `--glass-pill` colour lifts selected pills in dark mode. Feed's
results region is named “Run results”, and the tests stub `ResizeObserver`. Checked:
System-dark and 640 px viewed; 362 tests and the build pass.

Fix (user report, screenshot): the Feed Run label was clipped to “Ru”. The app's
unlayered `* { box-sizing: border-box }` overrode the kit's `box-content` label span,
and its padding ate the width. That rule now lives in `@layer base`. A browser audit
found no other unlayered app rule restyling kit elements on Plan, Stats, the Projects
drawer or Feed. Run measures 26 → 35 → 26 px for Run → Done → Run.

Third pass (user annotated 17 spots: app bar, week days, Track, Stats filters,
Assistant): the app-bar destinations and the narrow-window day cards are now tab lists
(`role="tab"`, `aria-selected`; nav keeps `href` and `aria-current`) so the kit's
GlassLens travels between them; the selected pill is the `[data-glass-highlight]` span.
New `src/TintedButton.tsx` maps the old accent/surface/ink button tones to tinted
GlassButton. Converted: every `button-primary/secondary/ink` in Track (Start, Start
focus, pause/resume, recover, next, Refresh task choices), Today's row Start, End Week
and Carry unfinished work, Assistant send/stop, New chat and suggestions, Stats
Retry/dates, Shop buy, the task forms' submits, Add project and the calendar's Done.
Native selects, the minutes/tree pills, Stats filters and Assistant answer chips get
the kit's frosted look in `src/glass.css`. Old Track/week rules that restyled glass
buttons now skip `[data-slot]`. Tests use the new roles; 362 pass, typecheck and build
pass; audited Plan, Track, Stats, Assistant, Feed, narrow Week and dark mode.
Fourth pass (user: “do Settings”): 27 buttons in `Settings.tsx`, `Google.tsx`,
`BCourses.tsx`, `ConnectionPanels.tsx` and `ConnectionSetup.tsx` are tinted glass
(`secondary` → surface, unstyled main actions → accent), plus Back to work (now surface,
was flat accent) and the three `settings-action-link` links (GlassButton `asChild`). The
red danger buttons, settings list rows and text links keep their own style.
`atelier-settings.css` button rules now skip `[data-slot]`; they had set `box-sizing`
and padding on every Settings button. Audited Google, bCourses, Assistant and Data panes.
Still old-style: Earlier/Later step buttons, danger buttons and inline text links.

Fifth pass (user: background, Forest and Dashboard; then view on local data): `glass.css`
gives the page a faint fixed ambient backdrop (sage, ochre, clay radial light; dimmer in
dark), a frosted app bar, and a shared frosted-glass card material (CSS, not one WebGL
GlassCard per card) on the Stats tiles, chart, History, Forest frame and popup, Today
list, week task cards, Track timer and Up next, Assistant composer and Settings lists.
The Stats hero tile has a sage wash; the Forest frame a sky wash. Drag/drop card states
are excluded. The user asked to see it on their real data: Claude backed up
`bearplans.sqlite3` with SQLite's backup API to
`~/Library/Application Support/BearPlans/backups/bearplans-pre-glass-preview-20261209T021252Z.sqlite3`
(integrity ok) and runs `launch.py --port 8766` on the real data folder (schema 26, no
migration). Note: Stats cancels its request while the page reports hidden, so in the
browser pane it can sit on “Loading statistics…”; it loads in a visible window.
Not checked visually: the Forest sky wash after its specificity fix (the pane was not
repainting), and the dark-mode backdrop on real data. The new tab lists have
no arrow-key roving (each tab is in the tab order).

Not done or not verified: no commit; Firefox/Safari; no-WebGL fallback in the live
app; glass motion (the browser pane often runs as a hidden page, which freezes
WebGL frames). The JS bundle grew to ~930 kB (chunk-size warning). Reduced motion
freezes the lens per the kit (no preview-style override in the live app).

## Current preview: Liquid Glass visual refinement (Dec 8)

The user approved refining the preview against the official demos and said
“don't care about reduce motion of my mac, keep it fixed anyway”. GPT-6.1
Terra (medium) refined Projects in a separate prototype copy, with a clear
Add task button, stable React tabs and a preview-only motion exception.
Chrome checks passed for pointer drag, keyboard selection, fallback and
sample task creation. The desktop Firefox opening could not be confirmed
for this version. [Design brief](../frontend/BEARPLANS_UX_PLAN.md#liquid-glass-ui-prototype) ·
[Current preview and review](reviews/2026-12-08-liquid-glass-visual-refinement.md).

## Prior preview: React and Liquid Glass UI (Dec 8)

The user chose “Replace the earlier prototype with a React + Liquid Glass UI
prototype.” GPT-6.1 Terra (medium) built the current design preview with
the upstream kit's Plan and Active/Done tabs and Add task button. Chrome
rendered the WebGL lens and passed keyboard, reduced-motion and no-WebGL
checks. The preview opened directly in desktop Firefox on Projects. Prior
prototypes remain review evidence. The work stays design-only.
[Design brief](../frontend/BEARPLANS_UX_PLAN.md#liquid-glass-ui-prototype) ·
[Prior prototype and review](reviews/2026-12-08-liquid-glass-redesign.md).

## In review: Projects, task entry and Done prototype (Dec 8)

The user said “keep going” after the core prototype delivery.
GPT-6.1 Terra (medium) extended a separate copy with Projects, one task editor
and project-scoped Done grouped by planned week. The design-only walkthrough
passed in Chrome at 640, 800 and 1440 px in both themes, including validation,
draft recovery, completion, reopening and the earlier Feed-to-Track route.
[Design brief](../frontend/BEARPLANS_UX_PLAN.md#projects-task-entry-and-done-walkthrough) ·
[Prototype and review](reviews/2026-12-08-projects-task-entry-done-redesign.md).

Project-scoped Done follows the UX brief. The Dec 7 runtime passes
planning-wide Done data to the Projects view. The Week wrap-up walkthrough is recorded above.

## In review: core workflow redesign prototype (Dec 8)

The user assigned Codex planning and progress tracking and GPT-6.1 Terra (medium)
building. The standalone prototype covers Feed, Plan › Today, Week and Track on
synthetic data. The builder's Chrome checks passed at 640, 800 and 1440 px.
The seven-day Week fits at 800 px, with dense wrapping on long task titles.
[Design brief](../frontend/BEARPLANS_UX_PLAN.md#december-8-redesign-brief) ·
[Prototype and review](reviews/2026-12-08-core-workflow-redesign.md).
When asked about starting the first app slice, the user chose “Keep this
design-only for now” on December 8.

Baseline: local main is `f51ea69`. The prototype uses the Dec 7 UI in the
available `origin/main` ref (`ce78bde`, including `09488bd`), reviewed through
source and recorded screenshots. That ref is two commits ahead of this checkout.

Six user-owned checks still block the trial or alpha (G-14, G-16, G-18, G-04,
G-05, G-06). The gate limit of three applies to new app builds. G-18 still
describes frontend wiring as a prerequisite. The Dec 7 baseline includes
ordering controls and the Dec 5 Week review records browser runs for them.
User acceptance remains open. The core design prototype is ready for feedback.
## Current: job-application helper (Dec 7, committed)

The local job-application helper is in this commit, on top of the Feed, Week,
and gilt commit `09488bd`. Schema 27 adds a profile, saved answers, and the
extension routes. Settings › Profile edits those records. The Chrome extension
scans a page, fills from the profile, and drafts open questions with local
Ollama (`qwen3:8b`, then `qwen3:4b`). Six user-owned gates still block the trial
or the alpha (G-14, G-16, G-18, G-04, G-05, G-06). No new row was added to
GATES.md.

Reviews:
[backend](reviews/2026-12-07-job-helper-backend.md),
[Profile UI](reviews/2026-12-07-job-helper-ui.md),
[extension](reviews/2026-12-07-job-helper-extension.md),
[integration](reviews/2026-12-07-job-helper-integration.md).
Independent verification was **PASS WITH NOTES**
(`/Users/hiberkeley/.ao/dev/data/artifacts/episteme_bearplan-32/verification-2026-12-07-job-helper.md`).
Re-verification of the fixes was **PASS WITH NOTES**
(`/Users/hiberkeley/.ao/dev/data/artifacts/episteme_bearplan-32/reverification-2026-12-07-job-helper.md`).
That re-verification's full check passed all 6 steps: frontend 407 passed and 1
skipped, backend 1261 passed and 1 skipped, extension unit 16, extension
end-to-end 9.

**Open follow-ups:**

- Drafts still add claims that are not in the profile. On the re-verification's five `qwen3:8b` drafts, four did. A sentence-level grounding check, or a stronger local model, is still needed. The prompt forbids invented traits, and the side chat says to review the draft. That did not stop the model.
- A length limit that lands on a space keeps a dangling connector such as "and". A cut through the next word drops that connector. Text already inside the limit is unchanged.
- A languages checkbox such as "Which languages do you use?" stays "Answer yourself". A field labeled Skills does map.
- A saved answer at the maximum length is shown in full on the Settings page.
- `GET` from a `chrome-extension://` origin returns 200 on safe routes such as `/api/tasks`. `POST /api/tasks` from that origin is 403. No CORS headers are added. The extension calls `/api/extension/` only.

**Pending manual check (not a GATES.md row):** load `extension/dist` in the user's own Chrome, pair it from Settings › Profile, and try one real Greenhouse or Lever page. About 15 minutes. This was not added to GATES.md.

The Dec 5 follow-ups stay open: at 640px a long week title truncates to "Nov 30 – De…", and empty Forest has no moon until a tree exists.

## Done: Dec 5 slices plus gilt dark accent (Dec 7, commit 09488bd)

On December 7, 2026 the Feed, Week, and nocturne slices were combined and the
dark accent was changed from green `#5fae86` to gilt. Committed as `09488bd`
on `f51ea69`. Six user-owned gates still block the trial or the alpha (G-14,
G-16, G-18, G-04, G-05, G-06). These slices are restyle-only (no API, schema,
or saved-data change), so their acceptance checks were appended to G-12 in the
"can wait" table, as the Week and dark-palette builders asked. They do not add
a blocking gate.

Applied in order, then the gilt follow-up:

- Feed: earlier-this-week unfinished tasks use the wood highlight; clicking a row opens Plan › Week on that day. [Review](reviews/2026-12-05-feed-earlier-and-week-link.md).
- Week: from 800px the board shows all seven days; at 640px the Selected-day chips and one column stay. [Review](reviews/2026-12-05-week-whole-overview.md).
- Dark palette from the nocturne logo, then gilt accent `#f5c451` (logo `#eec978` lifted so it stays clear of muted `#d4b878` and wood-400 `#cc9b3b`). Light accent stays `#2f6b4f`. Selected states stay ink. [Palette review](reviews/2026-12-05-dark-palette-from-logo.md). [Combine review](reviews/2026-12-07-combine-dec5-gilt.md).

Independent verification of the three slices before gilt: PASS WITH NOTES
(`/Users/hiberkeley/.ao/dev/data/artifacts/episteme_bearplan-25/verification-2026-12-05.md`).
The note that the dark accent was still green is what the gilt decision answers.

Click-through on disposable data, port 8831, with the service clock pinned to
Saturday 12 December 2026 so "Earlier this week" is not empty (the real day is
Monday). Dark: wood rows stay brown, Run/Start/progress/links/radios/focus are
gilt, selected nav and chips stay cream. Light: accent stays green; Appearance
radios are that green. Empty Forest shows "No data recorded" and no moon.

**Open follow-ups (not fixed here):**

- At 640px the week title truncates to "Nov 30 – De…" because the heading shares the row with "Back to this week".
- Empty Forest has no isometric plot or moon until a finished countdown grows a tree.

## Done: four interface changes (Dec 4)

On December 4, 2026 the user asked to combine four already-verified frontend
changes into this workspace so they can commit once. Committed as `0bd035a` on
`ao/dev/task-combine-four/root` and merged into main. Independent verification
recorded all four as PASS and the combination as clean. Applied in order: chat
rename, dark-mode logos/icons, “No data recorded” empty states, Feed page with
Run sync. No patch conflicts.

Reviews: [assistant chat rename](reviews/2026-12-04-assistant-chat-rename.md),
[dark-mode logos/icons](reviews/2026-12-04-dark-mode-icons.md),
[“No data recorded” empty states](reviews/2026-12-04-no-data-empty-states.md),
[Feed page with Run sync](reviews/2026-12-04-feed-page.md).

Six user-owned gates stay open (G-14, G-16, G-18, G-04, G-05, G-06). None were
closed or deferred.

The Keep-draft focus race is covered by `waitFor` (empty-states and the Dec 1
test commit) plus `/#plan` in `beforeEach` (Feed). The eight stale e2e locators
on base `12aee2d` (Forest / Recent sessions on Track, Stats `h2`) are rewritten
in `12d091b` (`open_forest` / `open_track`) and merged with this work:
`test_forest_recovery_early_finish_retry_and_restart`,
`test_six_trees_share_one_plot_and_a_new_session_appends`,
`test_a_dense_forest_keeps_every_tree_readable`,
`test_shop_lost_response_reload_stale_balance_species_and_restart`,
`test_wide_layout_uses_the_window_and_keeps_narrow_screens`,
`test_statistics_known_totals_navigation_layout_retry_and_restart`,
`test_reviewed_correction_lost_response_reload_reversal_and_restart`,
`test_real_one_minute_countdown_expires_with_browser_closed`.

Smoke on disposable data, port 8795: Feed opens first; Assistant rename
works; Appearance=Dark shows the nocturne lotus; Track → Streak details
says “No data recorded”. Instance stopped.

## Done: tests updated after pulling the Nov 29 commits (Dec 1)

On December 1, 2026 the user asked to pull GitHub (now at 12aee2d), then said
"Yes, investigate" the failures and "Yes, rewrite them". No app code changed.
Committed as `12d091b`.
- Vitest: one App.test assertion checked focus before the requestAnimationFrame
  focus restore ran; it now waits (`await waitFor`).
- Eight browser tests targeted the pre-Atelier screens. New helpers in
  `tests/test_e2e_browser.py`: `open_forest` (Stats › Forest, Day range All time)
  and `open_track`. Updated: test_forest_browser, test_forest_scene_browser (Stats
  view switch replaces the Track toggle; Refresh forest is pressed from the
  keyboard because a pointer press outside the tree popup closes it by design),
  test_shop_browser, test_timer_browser, test_corrections_browser (History on
  the Dashboard, All time), test_statistics_browser (Focused, Tasks done and
  History replace the removed By project / Estimates tables and Recent sessions),
  test_wide_layout_browser (Forest geometry is now checked on Stats).
- Results: typecheck and build passed; Vitest 329 passed, 1 skipped; pytest
  1212 passed, 1 skipped (Windows-only clock test).
- For the user to decide: Stats History filters sessions by saved project
  *name*, while Focused filters by project *id*. After a project rename, History
  under a project filter would leave out that project's older sessions. Not
  changed.

## Earlier: Stats Dashboard and Forest (Nov 29)

On November 29, 2026 the user said “okay, go ahead and execute the plan.” Stats now
opens on a Dashboard and Forest switch, with one day range, one project filter,
History on the Dashboard, and an Appearance setting. Committed in `1f33fc5`.
Six user-owned gates stay open (G-14, G-16, G-18, G-04, G-05, G-06). None were
closed or deferred.
[Review](reviews/2026-11-29-stats-dashboard-forest.md).

## Earlier: missing screens on the combined app (Nov 29)

On November 29, 2026 the user asked: "what about assistant, setting, the forest
3d layer that contains tree, besides, check all the new update that are not in
the current app". Assistant, Settings, the isometric forest plot, and the shared
Plan header were copied from episteme-12. The new tree drawings stayed.
Committed in `dd823fa`. Six user-owned gates stay open (G-14, G-16, G-18, G-04,
G-05, G-06). None were closed or deferred.
[Review](reviews/2026-11-29-missing-screens.md).

## Earlier: Atelier interface and tree art (Nov 29)

On November 29, 2026 the user said "ok go ahead" to putting the already-built
Atelier interface and the new trees into one app and opening it. This worktree
combines that interface with the tree artwork. Committed in `dd823fa`. Six
user-owned gates stay open (G-14, G-16, G-18, G-04, G-05, G-06). None were
closed or deferred.
[Review](reviews/2026-11-29-atelier-and-trees.md).

## Earlier: restyle-only Atelier screens A5–A10 (Nov 15, code superseded)

Merge note, December 1, 2026: when the Nov 29 GitHub commits (dd823fa, 1f33fc5,
12aee2d) were pulled, the A5–A10 code changes conflicted with the newer Atelier
screens and were not merged; the GitHub versions were kept. The A5–A10 code is
kept in `git stash` ("local A5-A10 work before pulling 12aee2d"). The reviews,
evidence and gate decisions below are kept.

User's words, Nov 15: "Restyle-only Atelier screens (no API, schema or saved-data
change) no longer open their own blocking gate. Add each screen's acceptance check
to G-12 in the "can wait" table, and I will review them together at the end. Work
that changes saved data or adds a migration still gets its own blocking gate."
Recorded in AGENTS.md (gate section); G-12 moved to "Gates that can wait" in
`docs/GATES.md`.

Build authorization, same message: "Build the remaining restyle-only screens in
the plan's order without stopping for my review between them: Done, Track, Close
week, Stats, Settings, Assistant. Run the full check and write a review for each,
and list anything that needs new data or behaviour instead of building it."
Stats slice: simplify the Forest so each tree card shows only the picture and
task title (plus a mark for unfinished trees); clicking it or Enter/Space opens
its details (species, project and parent task, active time, countdown length,
started and saved times), keyboard reachable, closes with Escape and returns
focus to the card (the user's message was cut off at "return focus to the";
"card" assumed). Open user-owned blocking gates when this started: six (G-14,
G-16, G-18, G-04, G-05, G-06); this is the user's explicit instruction to build.
B3 drag wiring stays on hold.

| Slice | Status | Review |
| --- | --- | --- |
| A5 Done | Built, recorded under G-12 | [A5](reviews/2026-11-15-atelier-a5-done.md) |
| A6 Track | Built, recorded under G-12 | [A6](reviews/2026-11-15-atelier-a6-track.md) |
| A7 Close week | Built, recorded under G-12 | [A7](reviews/2026-11-15-atelier-a7-close-week.md) |
| A8 Stats (with Forest details) | Built, recorded under G-12 | [A8](reviews/2026-11-15-atelier-a8-stats.md) |
| A9 Settings | Built, recorded under G-12 | [A9](reviews/2026-11-15-atelier-a9-settings.md) |
| A10 Assistant | Built, recorded under G-12 | [A10](reviews/2026-11-15-atelier-a10-assistant.md) |

**Not built: needs new data or behaviour (for the user to decide).** Details in
each review.

- *New data (would need backend/schema work and a blocking gate):* goals and the
  goal editor (weekly focus, tasks, per project; S6/S7/S8); weekly-scoped Stats
  (focus this week, tasks done of planned); monthly average; saved chat history
  for the Assistant (sidebar, search, pins, folders, rename, move, delete + Undo);
  Settings Data section (export, delete) and Assistant settings section.
- *New behaviour (frontend, no saved-data change):* one combined Close week flow
  (dialog, then per-row day pickers with "Not carried" and Confirm carryover);
  completing a task from Track and "next task"; screen-specific keys (Track
  Enter/Space/Esc, Close week D/Ctrl+Enter/Esc, Done Enter/P); Done as a side
  panel over Today; separate Google and bCourses settings pages; answer cards with
  Start / Open in Projects in the Assistant; "· N min focused" on Done.

## Earlier: gate review fixes for G-14 and G-16 (Nov 14)

The user reviewed G-14 to G-17 on the disposable instance. **G-15 and G-17
passed** ("This week look good for all", "THIS WORK GOOD"). G-14 and G-16 had
findings; fixes are implemented (not committed; staged for the user) and listed
in the [review](reviews/2026-11-14-g14-g16-fixes.md). Shortcut decision (user,
Nov 14): "Both": plain keys work after clicking a button, plus Ctrl+N/T/W/P from
any screen. Open: the Assistant narrow → wide layout finding was not reproduced;
waiting for the user's screenshot. Saved-time seconds remain in Stats,
Corrections and Assistant sources pending the user's say.

Note: during the Week review the user closed the current week on the disposable
instance, so its Today shows no plans now; restart or reseed it for the recheck.

**Next:** the user rechecks G-14 and G-16. Open user-owned gates: six (G-14,
G-16, G-18, G-04, G-05, G-06).

## Real data: upgraded to schema 26 on Nov 14 (record only)

On Nov 14 the app was launched on the user's real data folder
(`~/Library/Application Support/BearPlans/`) at Claude's offer, after B3 merged,
and the launcher upgraded the real database to **schema 26** (14:33 local). An
earlier launch the same day (11:41) had already upgraded it from schema 19. The
pre-upgrade backups made automatically by the service are in that folder's
`backups/` directory:

- `pre-upgrade-v19-20261114T114118-6cd5f71931ec4957bddc9d8fd5be3d09.sqlite3`
  (before the 11:41 upgrade from schema 19)
- `pre-upgrade-v25-20261114T143325-f6140569a7404433a7079cdd31892593.sqlite3`
  (before the 14:33 upgrade from schema 25 to 26)
- also `daily-2026-11-14.sqlite3` and `weekly-2026-W46.sqlite3` (11:41)

Per AGENTS.md, personal data must not be used for testing. The user asked for
that instance to be stopped; it was stopped gracefully (SIGTERM to the launcher,
"BearPlans stopped."). Gate reviews now use a disposable instance:
`http://127.0.0.1:8766/`, data folder
`/var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-gates.Fm2G3uVwHt`
(seeded for G-14 to G-17: today's tasks with a start time and a completed one,
plans across this week and next, four Earlier unfinished tasks, projects with
parent tasks and subtasks, and one very long project name). Do not launch on the
real folder again without the user asking.

## Backend lane: B3 within-day order (built Nov 14, user override; merged into main)

**Authorization:** built under the user's override with six user-owned gates
open (G-14, G-15, G-16, G-04, G-05, G-06), for B3 only: "My override still
applies to B3 only." Backend lane (Codex). The user also confirmed that timed
tasks can be reordered freely and keep their start time, and that date moves
carry that time.

**Contract:** migration 0026 adds saved positions for active placements;
`GET /api/planning` placements gain `position` (nullable in old snapshots) and
come ordered by date and position; new `PUT /api/placements/{id}/order` with
`planned_date`, `position`, and the full `source_order` / `destination_order`
lists (id + revision) the client read; 409 `placement_order_conflict` means
refresh and retry. Existing `PATCH` date moves still work and append.
[Review](reviews/2026-11-14-b3-placement-order.md): pass with follow-ups.

**Merged:** `62d7893` on branch `day-order`, merged into main as `f724857`
(merge commit reusing the B3 message); the merge adds only B3's 9 files on top
of `2f56124`. Check on merged main: `python3 tools/check.py` passed all 4 steps (219 frontend; 1186 backend/browser passed, 1 skipped; 318 s).

**Gate:** G-18 (accept within-day ordering), open on integrated delivery; it
cannot be checked until the frontend uses the new route.

**Hold (user, Nov 14):** "Do not start the drag wiring yet. Wait until I have
reviewed the open gates." No frontend work on ordering until the user says so.

## Accepted: Atelier redesign A4 Projects + Task editor (G-17 passed Nov 14)

**Authorization:** six user-owned gates were open (G-14, G-15, G-16, G-04, G-05,
G-06), above the limit of three. After the Today wiring was committed
(`5fd1476`), the user chose "Override, start Projects" in chat on Nov 14. All six
gates stay open.

**Goal:** restyle the existing Projects view and task editor to the Atelier Figma
S3 Projects and S4 Task editor sections, frontend only, no API change; list
domain gaps separately.

**Decision (user, Nov 14, chat):** "Restyle in place first". Projects stays its
own plan view; it takes the S3 panel's look and controls (project dropdown,
Active/Done, ⋯ menu for Rename/Add, Atelier task rows, S4 editor styling). Moving
Projects into a slide-in side panel over Today/Week is a later, separate step.

**State (Nov 14):** implemented and committed by the user as `2f56124`. Full check
passed (219 frontend; 1180 backend/browser passed, 1 skipped).
[Review](reviews/2026-11-14-atelier-projects.md). Awaiting gate G-17.
User-owned gates open: eight (G-14, G-15, G-16, G-17, G-18, G-04, G-05, G-06);
G-18 cannot be checked until the ordering frontend exists.

**Next concrete step:** the user reviews the open gates; G-14, G-15, G-16 and
G-17 take about 50 minutes together. No new build (B3 drag wiring or another
Atelier screen) until the user says so after that review.

## Accepted: Atelier redesign A3 Week (G-15 passed Nov 14)

**Authorization:** four user-owned gates were open (G-14, G-04, G-05, G-06),
above the limit of three. The user chose "Override, start Week" in chat on
Nov 14, after the A0 + A1 merge was pushed. G-14 stays open. A2 (Today data
gaps) is skipped for now because it needs the backend lane.

**Goal:** restyle the existing Week screen to the Atelier Figma S2 Week section,
frontend only, no API change; list domain gaps separately.

**State (Nov 14):** implemented and checked, awaiting user acceptance (G-15).
See the [review](reviews/2026-11-14-atelier-week.md) for what changed, the
deliberate differences from Figma (events stay closed by default; card keeps
checkbox, Start tracking and Move or remove) and what was not verified. Full
`tools/check.py` passed; details in COMPLETED. Not committed: the user writes the
commit.

**Next concrete step:** the user does G-15 (about 10 minutes) and G-14. Five
user-owned gates are now open (G-14, G-15, G-04, G-05, G-06), so the next Atelier
screen (Projects/Task editor) needs a gate closed or another override.

## Backend lane: B1 Earlier unfinished (built Nov 14, user override; merged into main)

**Authorization:** built under the user's override for B1 only, with four
user-owned gates open (G-14, G-04, G-05, G-06): "I am overriding the limit for
this one build: start the Earlier unfinished backend slice (B1) now".

**State (Nov 14):** Codex built B1 in the backend worktree, branch
`a2-today-data`, commit `61aa614` (`backend/domain/planning.py`,
`tests/test_earlier_unfinished.py`, review). `GET /api/planning` keeps all fields
and adds `earlier_unfinished` (current incomplete leaf tasks with a saved
placement and none on or after today; read-only; sorted by latest planned date).
Contract and checks: [B1 review](reviews/2026-11-14-b1-earlier-unfinished.md);
full `tools/check.py` passed on the branch (1178 backend/browser tests, 1 skipped).
Merged into `main` on Nov 14 as `2a5aaa8` (after the A3 Week commit `c13a50a`),
at the user's request. User acceptance: G-16.

**B2 (week dots): no backend change needed.** `GET /api/streaks` already returns
`today`, `timezone` and `days[]` (`date`, `qualified`, `active_microseconds`),
enough for the seven dots. Today already draws seven dots from it (A1, last seven
days ending today).

**Frontend wired (Nov 14, user: "Yes, do the Today wiring now"):** Today shows
"Earlier unfinished · N" with completion and "Move … to today"; the seven dots
already come from `/api/streaks`, and Figma's dot labels match the last seven
days. [Review](reviews/2026-11-14-today-earlier-unfinished.md); full check passed.
Committed as `5fd1476`.

**Next concrete step:** the user does G-16 (about 10 minutes), with G-14 and G-15.

## Awaiting acceptance: Atelier redesign A0 + A1 (started Nov 14)

**Goal:** apply the Atelier visual system (tokens, Geist, glass app bar with
Plan · Track · Stats · Assistant) and rebuild the Today dashboard to match Figma
S1 Today (`Sxhit2hudslGGvwqkxpX8G`, frame `18:5`), frontend only, no API change.
[Plan](../frontend/plans/atelier-redesign/PLAN.md). Started after G-03 passed
(user: "accept", Nov 14), leaving three user-owned gates.

**State (Nov 14):** implemented and checked, awaiting user acceptance (G-14).
See the [review](reviews/2026-11-14-atelier-today.md) for what changed, the
deliberate differences from Figma and what was not verified. Frontend tests,
typecheck and build pass; full `tools/check.py` result is in COMPLETED.
Not built (slice A2, needs backend): Earlier unfinished, bCourses Source/Sync
marks, delete Undo, project choice inside Add task.

**Next concrete step:** the user does G-14 (about 15 minutes). G-14 brings the
user-owned gate count back to four, so A2 cannot start until a gate is closed
or deferred, or the user overrides.

## Closed: task entry in the UX redesign (accepted Nov 14, G-03)

**Goal:** Save a new task and its optional planned day together from the project
task form. Preserve the entered details and make uncertain saves safely retryable.
The form is now connected in the working tree, but this slice is **not yet ready
for acceptance**: real browser checks remain open.

The atomic API and schema-24 transaction exist. The frontend recovery layer
persists the exact request and operation ID, coordinates same-origin windows with
Web Locks, and rechecks a definitive rejection before allowing replacement or
cancellation. Browsers without Web Locks fail closed. See the
[API review](reviews/2026-11-11-task-capture-api.md) and
[recovery review](reviews/2026-11-11-task-capture-recovery-followup.md).
The latest recovery checks passed 201 frontend tests and typecheck on macOS;
they did not test the integrated UI or actual browser windows. A stale window now
must identify the exact pending operation before retrying, checking or resolving it.
See the [cross-window review](reviews/2026-11-11-capture-stale-window.md).

The pending-save review now opens separately from project drafts. A simulated
second-window test confirms another open draft remains intact during recovery;
forms whose pending operation was resolved elsewhere remain locked and explain
how to close and check the task list. The full frontend suite passed 205 tests
and typecheck on macOS. [Review](reviews/2026-11-11-capture-draft-recovery.md).

The [browser check](reviews/2026-11-11-task-capture-browser-check.md) verified a
planned task, reload, cancellation and outage recovery across two tabs with a
separate draft, using disposable data. Production build, 205 frontend tests and
15 focused backend tests passed on macOS. This did not simulate a lost response
after commit or separate windows.

The [post-commit review](reviews/2026-11-11-task-capture-post-commit.md) verifies
lost-response replay across two tabs and documents fixes for a stale project list
and its refresh failure. Frontend: 207 tests and production build passed on macOS.

The [keyboard and layout review](reviews/2026-11-11-task-capture-keyboard-layout.md)
records a focus fix after successful Save and bounded light-mode form checks at
640, 800 and 1440 pixels. Frontend: 208 tests and build passed on macOS.

The [storage feedback review](reviews/2026-11-11-task-capture-storage-feedback.md)
records simulated form-level storage/lock failure checks and a clearer storage
error. Frontend: 210 tests and build passed on macOS. A separate-window browser
attempt was interrupted; no real storage/lock fault was verified.

The [separate-window review](reviews/2026-11-11-task-capture-separate-windows.md)
verifies a dropped committed response across two Chrome windows, preservation of
another draft and the original window's refresh; one task and receipt were stored.

The [dark-mode review](reviews/2026-11-11-task-capture-dark-mode.md) checks the
empty form and outage recovery at one compact Chrome viewport, including a visible
focus return. It is not a full theme or accessibility audit.

The [storage access review](reviews/2026-11-11-task-capture-storage-access.md)
records a fix for denied access to the browser storage property itself. A simulated
form check retains the draft and sends no request; 211 frontend tests and the
production build passed. A real browser storage fault remains unverified.

The [keyboard order review](reviews/2026-11-11-task-capture-keyboard-order.md)
checks Tab through the task form and Enter to save in the in-app browser, with
focus returning to Add task. Screen-reader operation and broader coverage remain open.

The [title accessibility review](reviews/2026-11-11-task-capture-title-accessibility.md)
records the associated title-length error and its correction, checked in the
in-app browser and a form test. The frontend suite passed 212 tests and build.

The [recovery focus review](reviews/2026-11-11-task-capture-recovery-focus.md)
records focus on Check save status after an outage and on the editable title
after a simulated definitive rejection. The browser outage recovery and 212
frontend tests passed; screen-reader and real storage/lock checks remain open.

The [closed-week focus review](reviews/2026-11-11-task-capture-closed-week-focus.md)
also verifies the rejection, recheck, focus return and corrected planned date in
the in-app browser using disposable data.

The [resolved-elsewhere focus review](reviews/2026-11-11-task-capture-resolved-focus.md)
records simulated checks that preserve focus in the affected form without stealing
it from another control. The 213-test frontend suite and build passed; a live
two-window check of this focus change remains open.

The [cross-tab focus review](reviews/2026-11-11-task-capture-cross-tab-focus.md)
confirms the Cancel focus in two live tabs. Closing the stale form exposed a
second focus gap; the fix returning focus to the project heading passed a live
two-tab browser recheck, the 213-test frontend suite and build.

G-02 passed its bounded keyboard and light/dark matrix at 640, 800 and 1440 px;
see the [matrix review](reviews/2026-11-11-task-capture-g02-matrix.md) for the
tested path and remaining accessibility limitations.

**Next concrete step:** Review the task-entry dialog with the user using the
[UX handoff](../frontend/BEARPLANS_UX_HANDOFF.md), including tasks with and without
a planned day, reload and retained drafts. G-03 remains open; the task-entry
integration remains in progress until that review is accepted.
For this review a disposable schema-24 instance was started on port 18992 with
data at `/private/tmp/bearplans-ux-dialog-review-20261111`; verify it is still
running and uses this data folder before relying on it.

On November 11, a joint walkthrough was started with a disposable schema-24
instance on port 18991, using `/private/tmp/bearplans-shared-check-20261111`.
The launcher rebuilt the interface successfully. Browser-control access was
unavailable in this session; the user was asked to try the task-entry acceptance
scenario directly. No acceptance has been recorded. G-01 subsequently passed
with a real Chrome storage-quota failure; see the
[quota review](reviews/2026-11-11-task-capture-real-quota.md).
Continue with the other user checks before the seven-day trial, as requested;
the old trial candidate and its checklist remain superseded by RF-04.

The user subsequently requested implementation of the remaining Figma UX in the
current project. The task-entry form now opens as a modal dialog. Escape or the
keep-draft control puts an unsaved draft aside while the page stays open; pending
save recovery retains its existing durable receipt and replay behavior. The
[dialog review](reviews/2026-11-11-task-entry-dialog.md) records bounded browser
checks and remaining acceptance. Continue the active slice before treating it as
accepted, then scope the remaining redesign under the open-gate rule. The user
requested the seven-day trial last.
The [alignment review](reviews/2026-11-11-task-entry-figma-alignment.md) records
partial 640 px light and 1440 px dark error-state inspection, passing focused
browser checks after updating stale tests, and the remaining verification.
The final `python3 tools/check.py` run passed typecheck, 213 frontend tests,
build and 1142 backend/browser tests (1 skipped), using disposable data on macOS.
The [G-13 matrix](reviews/2026-11-11-task-capture-g13-matrix.md) covered the
earlier inline form. The new dialog has separate bounded checks documented in
the [dialog review](reviews/2026-11-11-task-entry-dialog.md).

## Open follow-ups and gates

The register of open gates, with owners and actions, is [GATES.md](GATES.md); the
limit on waiting work is in [AGENTS.md](../AGENTS.md#open-gates-and-the-limit-on-waiting-work).
The bullets below are kept as context while the task-entry slice edits this file.

- **Dec 7, job helper, left open.** qwen3:8b drafts still add unsupported claims
  (four of five re-verification samples). A max length that lands on a space can
  keep a dangling connector. A languages checkbox is not mapped from skills. Long
  saved answers are shown in full. `GET` from a `chrome-extension://` origin
  returns 200 on safe routes. Pending, and not added to GATES.md: the user loads
  `extension/dist` in their own Chrome, pairs it, and tries one real Greenhouse
  or Lever page.
- **Dec 7, left open from the Feed, Week, and gilt commit.** At 640px the week
  title truncates to "Nov 30 – De…" (the heading shares the row with "Back to
  this week"; noted by the Dec 5 verifier, not changed). Empty Forest has no moon
  until a tree exists: with no finished countdown it shows "No data recorded"
  and no isometric plot. Acceptance of the wood Feed rows, the seven-day Week
  board, and the gilt dark accent is on G-12.

- The broader UX transformation and original UX-06–36 design/runtime acceptance
  remain open. Earlier unfinished, planned-week Done and within-day ordering
  require separate domain/persistence work. Continue the remaining Plan, Week,
  history and secondary screens after the active slice.
- Assistant creation, Apply/Undo and completion received bounded user walkthroughs;
  broader Assistant operator acceptance and the applied-action history view remain
  open. The user confirmed matching running/paused timers finish when their task
  is completed; Needs review must be resolved in Track first.
- **Assistant user testing, Nov 11 (G-06 partly tried, not passed):** of six
  requests, completion and the remaining-tasks list worked. Defects: a named
  project is ignored when acting on a task (A-04, wrong record risk); "Resume"
  asks for minutes (A-05); create with a planned day and deadline is refused as
  two changes (A-02); past deadlines are accepted (A-03); "next week" is searched
  as a title (A-01). Record: [user testing](reviews/2026-11-11-assistant-user-testing.md);
  fix plan and order in [GATES.md](GATES.md#planned-fixes-from-g-06-testing-nov-11).
  User decisions, Nov 11: a deadline of today is allowed (A-03); "todos for next
  week" shows both tasks planned and tasks due next week, labelled (A-01).
  A-04 and A-05 were committed (`98e0f78`; schema migration 25). A-02, A-03,
  A-01 and A-06 were fixed on Nov 12 in the working tree, not committed (router
  prompt `router-v9`; [review](reviews/2026-11-12-assistant-g06-fixes.md)): full
  `tools/check.py` passed and the live evaluation passed 30/30 with qwen3:8b.
  **Next: the user retries G-06** (the six requests plus edit and finish, with
  Apply and Undo; about 20 minutes) on a restarted disposable instance. Open
  follow-up: date pickers do not yet stop a past deadline before Save (the
  server refuses it). Disposable/demo instances on schema 24 upgrade to 25 when
  restarted with this build.
- Settings and connections were delivered with follow-ups. Real same-account
  reauthorization, real-provider verification and a system-wide offline operator
  test remain unverified and require separately bounded authorization. A reviewed
  Google-create continuation can still duplicate a remote item if one already exists.
  See the [implementation handoff](../frontend/plans/settings-connections/IMPLEMENTATION_HANDOFF.md).
- App hands-on checks of carryover/Missed and the Assistant carryover command remain
  open despite the successful bounded prototype walkthrough.
- The [seven-day local-core trial](CORE_TRIAL_CHECKLIST.md) has not been reported.
  Distinct Standby type 5 remains unverified; do not certify combined M2/M3 hardware
  or release readiness without its applicable evidence.
- The frontend/backend/test ownership map was written on Nov 14 as "Parallel
  work" in `AGENTS.md`, with lane guides in `frontend/`, `backend/` and `tests/`
  (Claude: frontend in the main folder; Codex: backend and non-browser tests in a
  separate worktree). The backend worktree has not been created and no backend
  slice has started; A2 still needs a gate closed or the user's override. Codex project registration still points at the old nested folder;
  reopen/select `/Users/hiberkeley/Desktop/Projects/Episteme_Bearplan` if needed.
- Assistant defaults 2–6 and the UX row height, cross-month filing, Earlier
  selection and Figma font were decided by the user on 2026-11-11 (rules in
  `AGENTS.md`; [decision sheet](plans/refinement/DECISIONS_FOR_USER.md)). The
  wide-layout width is to be set after a browser layout test; that test is open.

- **Atelier redesign (Nov 14, plan only).** The user asked to bring the new
  Atelier Figma dashboard into the app. The [plan](../frontend/plans/atelier-redesign/PLAN.md)
  maps tokens, compares S1 Today with the current app and proposes slices A0–A3.
  Not started: four user-owned gates are open (G-03 to G-06), so it needs a gate
  closed or deferred, or the user's override. User decisions, Nov 14: "Close G-03
  first" (review the task-entry form, then start A0+A1); "Switch to Geist" for the
  app font, replacing the Nov 11 system-font decision.

## Refinement plan (tracking and release readiness)

Separate from the active UX slice. Entry point:
[docs/plans/refinement](plans/refinement/README.md); board and handoff log in its
[STATUS.md](plans/refinement/STATUS.md). RF-01 (rebaseline the roadmap) is done;
target dates are in the roadmap's "Next" table. RF-02 is done: [GATES.md](GATES.md)
and the AGENTS.md limit. RF-03 is done: all ten decisions answered in
[DECISIONS_FOR_USER.md](plans/refinement/DECISIONS_FOR_USER.md). RF-05 (repository
cleanup): the [duplicate inventory](reviews/2026-11-11-duplicate-inventory.md)
found all 47 `(1)` paths redundant; they were moved out and the deletion was
committed and pushed (`6e5751c`), so RF-05 is done. RF-06: `tools/check.py` is
written and documented ([review](reviews/2026-11-11-rf06-check-command.md)); both
`--fast` and the full run pass, so RF-06 is done (user declined the hook and CI).
RF-07 is done: the [documentation map](README.md). Remaining: RF-04, then RF-08.
RF-04 (new core-trial candidate) waits for the task-entry slice to close (target Nov 14).

## Handoff notes

- User data and credentials stay in the app data directory; do not use personal
  data for testing. The running disposable demo may use an older service; identify
  and restart it deliberately before testing a changed API.
- Preserve existing unrelated working-tree edits. The `(1)` duplicate files were
  moved out of the repository on 2026-11-11 (RF-05,
  [inventory](reviews/2026-11-11-duplicate-inventory.md)); do not restore them.
  Do not push without a separate request. Review older planning statements against
  current product decisions and the linked evidence; preserve outstanding gates.
- A detailed historical status and delivery-register snapshot is available in Git
  as `605826e:docs/PROGRESS.md`. Completed entries and their original evidence
  remain in [COMPLETED.md](COMPLETED.md).
