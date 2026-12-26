# BearPlans — open gates

Created November 11, 2026 (refinement ticket RF-02). A **gate** is a check that
must pass, or be explicitly deferred by the user, before something counts as done.
This file is the one list of open gates. Sources: `docs/PROGRESS.md` ("Open
follow-ups and gates"), the historical snapshot `605826e:docs/PROGRESS.md`
("Next up", "Open follow-ups", "Pending manual gates") and the reviews linked below.

**Classes.** *Blocks the trial*: must pass before the seven-day core trial can
start. *Blocks the alpha*: must pass, or the feature must be left out, before the
personal alpha decision (target Nov 24). *Accepted as unverified*: the user
chose not to require the check; it blocks nothing and has not passed.
Time estimates are rough and unverified. No gate here has passed. A build-only deferral postpones hands-on checks; it
never substitutes for owner evaluation or operational acceptance. The limit
on waiting work is in [AGENTS.md](../AGENTS.md#open-gates-and-the-limit-on-waiting-work):
no new build while more than three user-owned gates block the trial or the alpha
(four on November 11: G-03 to G-06; three from November 14 after G-03 passed; four again after G-14 opened the same day; six after G-15 to G-18 opened and G-15/G-17 passed on November 14: G-14, G-16, G-18, G-04, G-05, G-06).

## Gates that block the trial

| ID | What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened |
| --- | --- | --- | --- | --- | --- | --- |

## Gates that block the alpha

| ID | What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened |
| --- | --- | --- | --- | --- | --- | --- |
| G-21 | Accept morning email and its saved data | User | After the client secret is replaced: connect both mailboxes, label two course emails “BearPlans” and press Check now. Compare each suggestion with its email, open the Gmail link, add one as a task, then disconnect one mailbox. About 15 minutes | Daily use of morning email; it can be left disconnected | [Build record](reviews/2026-12-23-morning-email.md) | Dec 23 |
| G-22 | Add tasks from ChatGPT and Claude | User | In the installed app (updated Dec 24): Settings › Connections › ChatGPT and Claude, Connect, run each command in Terminal and reopen that app. Ask each app to send a project with three tasks, untick one in the Inbox, Add, then Undo. Disconnect and confirm a new list is refused. About 15 minutes | Daily use of the connector; it can be left disconnected | [Build record](reviews/2026-12-23-chatgpt-claude-connector.md) | Dec 24 |
| G-23 | Accept finishing, reopening and creating projects | User | In the installed app (updated Dec 24): finish one real project you are done with, check History, Stats and Today, press Reopen and see the same tasks open again. Then finish one from the Assistant and press Undo. Then choose another default and check that the former one can be finished. About 10 minutes | Relying on Finish project; tasks can still be ticked one by one | [Build record](reviews/2026-12-24-finish-project.md) | Dec 24 |

### Planned fixes from G-06 testing (Nov 11)

Agent-owned work, not separate gates; G-06 remains unverified until the user's
retry passes. Order: A-04 first (it can change the wrong record), then A-05, A-02,
A-03, A-01. Each fix gets backend tests that replay the user's exact wording;
the full `python3 tools/check.py` run is required before handoff.

| ID | Defect | Planned fix | User decision |
| --- | --- | --- | --- |
| A-04 | A named project is ignored when acting on an existing task ("Test #1 in projecting" was offered for completion) | **Fixed Nov 11, awaiting your retry.** Accept `project` for every action on an existing task. If the project does not exist, say so; if the task is not in it, say where it is ("Test #1 is in Testing, not Projecting") and offer no Apply | No |
| A-05 | "Resume" asks for a countdown length | **Fixed Nov 11, awaiting your retry** (schema migration 25, approved by the user). Add a `resume_timer` intent with no required details, like pause: resume the paused countdown or say nothing is paused. Uses the existing timer resume | No |
| A-02 | "Create Test#2 on Wednesday, Nov 18th 2026, due Nov 20th 2026" is refused as two changes | **Fixed Nov 12, awaiting your retry.** Let `create_task` take an optional planned day and propose one change (create and plan, one Apply, one Undo), matching the app's task form. Teach `parse_day` to accept a weekday before a date and ask when they disagree. Update the router example that calls this `multiple` | No |
| A-03 | A deadline before today can be saved | **Fixed Nov 12, awaiting your retry.** Reject a newly entered or changed deadline before today in the API, the form and the Assistant. Keep stored overdue deadlines valid when other fields are edited, and keep imported (Google Tasks, bCourses) past deadlines | Decided by the user, Nov 11: a deadline of today is allowed ("YES") |
| A-01 | "Todos for next week" searched for a task titled "next week" and limited itself to one project | **Fixed Nov 12, awaiting your retry.** Parse this/next/last week as a Monday–Sunday range in code; never use date words as title search words; keep searches across all projects unless the user names one | Decided by the user, Nov 11: show both, labelled — tasks planned next week and tasks due next week ("YES") |
| A-06 | Task lists are not ordered by deadline (minor) | **Fixed Nov 12, awaiting your retry.** Order incomplete-task answers by deadline, then title | No |

## Gates accepted as unverified (not open)

Each of these covered a feature that can be left out of the alpha, or a condition
with no known way to test it. **User decision, November 11, 2026:** first "We can
wait for these all", then "yes accept them as unverified". All six were accepted (G-12 moved to "can wait" by the user on Nov 15)
as unverified: they no longer count as open gates or block anything. They have
**not passed**. No review, roadmap or alpha decision may describe these checks as
passed or verified; say "accepted as unverified by the user, Nov 11, 2026".
Rows are kept so the check can still be run later; a later pass moves the row to
[COMPLETED.md](COMPLETED.md) with its evidence.

| ID | What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened | User decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-07 | Standby type 5 (one Mac sleep mode) keeps timers correct | User decides | No supported way to put this Mac into that mode was found; decide whether to accept it as unverified; 1 minute | Full M2/M3 hardware certification | [Standby assessment](reviews/2026-11-01-standby5-capability.md) | Nov 1 | Accepted as unverified, Nov 11 |
| G-08 | bCourses works with your real token: course selection, assignment review, Add | User | Requires your real token and separate permission; about 20 minutes. Fake-token setup already passed | bCourses in the alpha | [bCourses review](reviews/2026-11-01-bcourses-connection.md), [operator walkthrough](reviews/2026-11-10-settings-operator-walkthrough.md) | Nov 1 | Accepted as unverified, Nov 11 |
| G-09 | Google Calendar/Tasks work with your real account, including signing in again with the same account | User | Requires your real account and separate permission for any remote writes; about 30 minutes | Google sync in the alpha | [Google sync review](reviews/2026-11-02-google-sync.md), [settings handoff](../frontend/plans/settings-connections/IMPLEMENTATION_HANDOFF.md) | Nov 2 | Accepted as unverified, Nov 11 |
| G-10 | The app behaves well when the whole Mac is offline | User | Turn off Wi-Fi, use the app and the Settings connections, turn it back on; about 15 minutes | Connections in the alpha | [Settings handoff](../frontend/plans/settings-connections/IMPLEMENTATION_HANDOFF.md) | Nov 6 | Accepted as unverified, Nov 11 |
| G-11 | Known risk: continuing an interrupted Google create can make a duplicate remote item | User decides | Decide whether to accept this known limitation; 1 minute | Google sync in the alpha | [Create-guard review](reviews/2026-11-06-google-create-guard.md) | Nov 6 | Accepted as unverified, Nov 11 |

### December 18 build-only deferral

After seeing the six owner checks, the user said on December 18, 2026:
> you can tell the team to go ahead, test and work on all the features, they don't need me until everything are built so I can check and evaluate the app.

The six rows below are **deferred and unverified**, not passed or waived.
They don't count against the current build's waiting-work limit. All six
come due at the integrated owner evaluation; their original release
conditions still apply. Keep G-04 as a seven-day trial, and preserve
G-06's agent regressions plus the owner retry. No automated safety,
privacy, schema, browser or release check was deferred. G-12 and G-19
stay in the evaluation checklist as before.

| ID | What must be checked | Owner | What to do, roughly how long | Original blocks at evaluation | Evidence | Opened | User decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-14 | You accept the Atelier Today dashboard and new app bar (A0 + A1) | User | Open the app on disposable data, add two or three tasks for today (one with a start time), then look at Today in light and dark mode: use ↑/↓, Enter, X, N, W, P, open Completed, and check bCourses/Google are reachable from Settings. Say "accept" or what is wrong; about 15 minutes. Review Nov 14 (user): header, streak dots, rows, dark mode and narrow window good. Findings: Start should default the Track countdown to the task estimate; shortcuts stop working after clicking a button and should also work as Ctrl+N/T/W/P from any screen; hide the bottom status line; Assistant layout shifts left after narrow → wide (not reproduced yet); widen Track. Fixes in [review](reviews/2026-11-14-g14-g16-fixes.md); recheck those items | Closing the Atelier A0 + A1 slice and the RF-04 trial candidate; the next Atelier slice (A2) | [Review](reviews/2026-11-14-atelier-today.md) | Nov 14  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |
| G-16 | You accept Earlier unfinished on Today (B1 backend + Today frontend) | User | After the Today frontend shows it: on disposable data, plan tasks in the past, today/future and a closed week, then check the Earlier unfinished list and its controls; about 10 minutes. Cannot be checked until the frontend is connected. Review Nov 14 (user): list and "Move to today" good. Finding: saved time records on Track show seconds; show hours and minutes only. Fixed (see [review](reviews/2026-11-14-g14-g16-fixes.md)); recheck | Acceptance of the integrated Today slice with Earlier unfinished | [B1 review](reviews/2026-11-14-b1-earlier-unfinished.md); future frontend review | Nov 14  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |
| G-18 | You accept within-day ordering (B3 backend + frontend drag) | User | After the frontend connects it: on disposable data, reorder timed and untimed rows in a day, move a task across days, cancel a drag, try a stale view (change order in a second window first) and check that a closed week keeps its order; about 15 minutes. Cannot be checked until the frontend is connected | Acceptance of integrated within-day ordering | [B3 review](reviews/2026-11-14-b3-placement-order.md); future frontend review | Nov 14  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |
| G-04 | Seven days of real use of the core app | User | After RF-04 names a new candidate: follow the [trial guide](CORE_TRIAL_CHECKLIST.md), report Day 1 (date, data folder, backup result), then short daily notes and a closing review; about 30 minutes to start, 5 minutes a day | The alpha (M4 release). The Nov 1 candidate folder is superseded by RF-04 | [Trial guide](CORE_TRIAL_CHECKLIST.md) | Nov 1  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |
| G-05 | End-of-week carryover, the Stats "Missed" count and the Assistant carryover command work in the app on real data | User | Run End Week once in the app, check the carried tasks and the Missed count, try the Assistant carryover command and Undo; about 15 minutes. Can be done during the trial | Carryover in the alpha | [Carryover review](reviews/2026-11-01-end-week-carryover.md); prototype walkthrough only in [UX-R23](reviews/2026-11-02-ux-r23-walkthrough.md) | Nov 1  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |
| G-06 | Assistant daily writes beyond the scenarios already tried (create, Apply/Undo, completion) | User, then Agent | **Partly tried Nov 11: not passed.** Six requests, four defects (A-01–A-05 below). The agent fixes A-01–A-05 with tests; the user then retries the [six requests](reviews/2026-11-11-assistant-user-testing.md#results) plus edit and finish, with Apply and Undo; about 20 minutes | Assistant writes in the alpha | [Actions review](reviews/2026-11-01-assistant-actions.md); [Nov 11 walkthrough](COMPLETED.md#november-11-2026--assistant-create--apply--undo-walkthrough); [Nov 11 user testing](reviews/2026-11-11-assistant-user-testing.md) | Nov 1  Deferred to integrated evaluation; unverified, Dec 18, 2026. See [decision](#december-18-build-only-deferral) |


### Study S1 owner acceptance

Deferred and unverified until the integrated owner review. This is separate
from the six earlier checks and does not pass or defer any automated release
requirement.

| ID | What must be checked | Owner | What to do, roughly how long | Original blocks at evaluation | Evidence | Opened | User decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-20 | Accept manual cards and spaced review | User | In a disposable review profile, confirm a pre-upgrade backup for any upgrade test. Create a card, reveal and rate it, archive and restore it, then restart and verify the saved review and unchanged existing tasks. About 15 minutes | Study acceptance for release; not the core trial | [S1 review](reviews/2026-12-18-study-s1-replay.md) | Dec 18 | Deferred to the integrated owner evaluation, unverified; no installation or release authorized |


## Gates that can wait

Not blocking the trial or the alpha, and not counted in the limit. **User decision,
November 15, 2026:** restyle-only Atelier screens (no API, schema or saved-data
change) add their acceptance check to G-12 here instead of opening their own
blocking gate; the user reviews them together at the end.

| ID | What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened | User decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-12 | Design and runtime acceptance of the rest of the UX redesign (UX-06–36: Plan, Week, history and secondary screens) | User and Agent | Review all restyle-only Atelier screens together at the end, on disposable data, light and dark, wide and narrow. Per-screen checks are listed below the table; hours in total | The finished redesign, not the alpha | [PROGRESS](PROGRESS.md) "Open follow-ups and gates" | Nov 2 | Moved here from "accepted as unverified" by the user, Nov 15: "Add each screen's acceptance check to G-12 in the \"can wait\" table, and I will review them together at the end" |
| G-19 | Accept the optional Hide rewards view and focus activity summary | User | On disposable data in the review build, save focus on two nonconsecutive days. In Settings → Appearance toggle Hide rewards, reload, then check Plan, Track, and Stats. Toggle it back and check the same shop balance and tree collection; about 10 minutes | Acceptance of this optional display slice, not the core trial or alpha | [Rewards display review](reviews/2026-12-18-rewards-display.md) | Dec 18 | Not yet reviewed |

### G-12 per-screen checks (restyle-only Atelier screens)

Added as each screen is built; each links its review. Check on disposable data,
light and dark, wide (1440) and narrow (640).

| Screen | Added | What to check, roughly how long | Review |
| --- | --- | --- | --- |
| A5 Done | Nov 15 | Projects → Done: completed work grouped by week, "This week: N done", Reopen a task and see it return to its project and Today; 5 minutes | [A5](reviews/2026-11-15-atelier-a5-done.md) |
| A6 Track | Nov 15 | Start a task from Today: the card shows Ready and its estimate as the big time; start, pause, resume, finish early; check the progress line and that the streak, shop and forest below still work; 10 minutes | [A6](reviews/2026-11-15-atelier-a6-track.md) |
| A7 Close week | Nov 15 | Week → End Week: Done/Unfinished tiles and rows; Close week; Carry unfinished work, change a date, Review carryover, Apply; 10 minutes | [A7](reviews/2026-11-15-atelier-a7-close-week.md) |
| A8 Stats + Forest | Nov 15 | Stats tiles, Focus per day (hover a bar), open each section; on Track, click a forest tree or press Enter/Space on it, read the details, close with Escape and see focus back on the tree; 10 minutes | [A8](reviews/2026-11-15-atelier-a8-stats.md) |
| A9 Settings | Nov 15 | Settings: title, Back to work, bCourses and Google cards and their buttons; 5 minutes | [A9](reviews/2026-11-15-atelier-a9-settings.md) |
| A10 Assistant | Nov 15 | Ask a question: your question shows as a bubble, then the answer, then the composer; open Saved records used; widen and narrow the window; 10 minutes | [A10](reviews/2026-11-15-atelier-a10-assistant.md) |
| Whole-app glass | Dec 9 | In the live app choose Dark in Settings. Drag the top lens across destinations, reverse direction and release. Open Week wrap-up, Forest and Assistant, then repeat in Light at a narrow width. Check reflection strength and text contrast together. About 5 minutes. | [Live UI review](reviews/2026-12-09-live-ui-refinement.md) |
| Feed earlier this week | Dec 7 | On disposable data, with unfinished leaves planned earlier this week: those rows are wood (light brown), distinct from the gilt buttons. Click one and land on Plan › Week for that day, with that day selected. Light and dark; about 5 minutes | [Feed](reviews/2026-12-05-feed-earlier-and-week-link.md); [combine](reviews/2026-12-07-combine-dec5-gilt.md) |
| Week overview | Dec 7 | From 800px, Week shows all seven days and hides the Selected-day chips. At 640px the chips stay and one day shows. The selected day stays ink, not gilt. About 5 minutes | [Week](reviews/2026-12-05-week-whole-overview.md); [combine](reviews/2026-12-07-combine-dec5-gilt.md) |
| Dark palette and gilt accent | Dec 7 | Appearance Dark: night canvas, gilt Run/Start/progress/links/radios/focus (`#f5c451`), dark ink on those buttons. Feed wood rows stay brown and distinct from gilt and from muted text. Selected nav and chips stay cream, not gilt. Light accent stays green `#2f6b4f`, and the Light radio is that green rather than the browser's blue. About 10 minutes | [Palette](reviews/2026-12-05-dark-palette-from-logo.md); [combine](reviews/2026-12-07-combine-dec5-gilt.md) |
| Atelier look (phases 1–5) | Dec 11 | Light and Dark on every destination: daylight canvas with a quiet sky and slow clouds (they stop under Reduce Motion), Inter, 40 px page titles (30 px at 640), lapis only on the forward action (Start, Next) with white text, lapis links, sepia wood rows, transparent gray panels in Dark whose glass controls stay dark. Forest pines stay green. The Assistant's chat search shows no blue disc; its Clear droplet appears only with text. Supersedes the gilt check above; 15 minutes | [Plan](plans/2026-12-11-atelier-live-app.md), [comparison](reviews/2026-12-11-prototype-comparison.md) |
| Prototype frame (slice 1) | Dec 11 | Every destination at 1280 and 390, light and dark: brand left, sections centred, gear right; on phones the sections sit at the bottom and nothing hides behind them. Start a session, go to Plan: the live bar shows the task and time; Pause and Resume work from it; Open Track opens Track, where the bar is hidden. Let a session end away from Track: the bar draws in, pops and celebrates (a fade with Reduce Motion); 10 minutes | [Plan](plans/2026-12-11-prototype-becomes-app.md) |
| Atelier accessibility | Dec 18 | In light and dark, turn on Reduce Transparency and check the app bar, More, Track, Forest and task entry. Enlarge text and use the keyboard to reach both ends of navigation. About 10 minutes. | [Scoped review](reviews/2026-12-18-atelier-accessibility.md) |
| Mac design: Today | Dec 22 | Plan opens on the date as its title, with Today/Week left and Add task right. Point at a task: Start, the "…" menu and the drag handle appear. Right-click a task, use Move later, drag one; repeat by keyboard and at phone width; 5 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Week | Dec 22 | Plan → Week: the range is the title with a slim progress bar. Open a task's "…" menu, choose Move or remove…, change its date and time; drag a task to another day; open a day's events; press End Week, then Cancel; 10 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Track | Dec 22 | Track with nothing running: timer left, Up next right. Press Start on a row: its name becomes the title; Pause, Resume, Finish early. Open Streak details and Tree shop beside the title; 10 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Projects | Dec 22 | Projects: point at a row to see Start, Edit and the "…" menu; plan a task and add a subtask from the menu; edit a task, close it and see the draft come back; 10 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Feed | Dec 22 | Feed: the count under the title matches the rows; open one; press Sync and read each service's own result; 5 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Study | Dec 22 | Study: switch between Review and Cards, make a card, reveal and rate it, archive one; leave the window and come back mid-answer; 5 minutes. This does not close G-20 | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Stats | Dec 22 | Stats: change time and project beside the title, read the chart scale, press Correct on a session, open Forest and a tree; 5 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Mac design: Assistant | Dec 22 | Assistant: ask something with Ollama running, scroll a long chat, open the records used, apply and undo a change, rename a chat; 5 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |
| Assistant: Track, Inbox and Study | Dec 22 | In the Assistant, start a countdown and ask “what am I tracking?”. Say “save call the library to my inbox”, Apply, then “what's in my inbox?”, “make 1 a task due Friday” and Apply. Say “make a card: 2+2 / 4”, Apply, then “quiz me”: reveal and rate it. Light and dark; 10 minutes. This does not close G-06 or G-20 | [Review](reviews/2026-12-22-chat-track-inbox-study.md) |
| Morning email | Dec 23 | Settings › Connections › Morning email, and Inbox with an email suggestion: read, connect, disconnect; light and dark, wide and narrow, and in the Mac window; 5 minutes. This does not close G-21 | [Build record](reviews/2026-12-23-morning-email.md) |
| Assistant: understanding and lists | Dec 23 | On disposable data, shorten or misspell a task (“start thanksgiving part 2”). Say “plan it Friday”, then “actually Sunday”. Say “finish TASK and move TASK to Friday”, untick one, Apply, then Undo. Say “take TASK off Sunday”. Ask “what's due this week?”; light and dark, wide and narrow; 10 minutes | [Build record](reviews/2026-12-23-smarter-assistant.md) |
| Finish a project | Dec 24 | On disposable data, Projects: finish a project with open tasks, read the confirmation, press Start another project, open History, press Reopen; then finish and Undo from the Assistant; light and dark, wide and narrow; 10 minutes | [Build record](reviews/2026-12-24-finish-project.md) |
| Mac design: Mac window | Dec 22 | Mac window, on a Mac: rebuild the desktop app, then drag the bar (also after scrolling Projects and Feed), double-click it to zoom, enter and leave full screen, click every tab and the gear, open a dialog and use its top edge, narrow the window to 640 px, and turn on Reduce Transparency; 5 minutes | [Plan](plans/2026-12-22-mac-design-into-app.md), [screenshots](reviews/evidence/2026-12-22-mac-design/) |

## Found in the same lists but not gates

Recorded so nothing is lost; they are tracked elsewhere.

- **Decisions** (Assistant defaults 2–6; UX row height, breakpoint, cross-month
  weeks, Earlier selection, Figma font fallback): refinement ticket RF-03.
- **Missing features**: applied-action history view; earlier unfinished,
  planned-week Done and within-day ordering. Product work, not checks.
- **Documentation map** (frontend/backend/shared-tests ownership): RF-07.
- **Housekeeping**: Codex's project registration still names the old nested
  folder; the user reopens `~/Desktop/Projects/Episteme_Bearplan`.

### December 25 swarm build (five features on local main, not installed)

Not yet decided by the user, so they wait here and are not counted in the limit. None has been done.

| ID | What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened |
| --- | --- | --- | --- | --- | --- | --- |
| G-24 | Notifications really appear | User | Rebuild the app (`npm run package` in `desktop/`), open Settings › Notifications, press "Send a test notification" and see it under Script Editor's name; if not, allow Script Editor in System Settings › Notifications. Next morning, wake or unlock the Mac after 5:00 and see one summary; set a task due tomorrow and see its reminder; about 10 minutes over two days | Acceptance of notifications | [PROGRESS](PROGRESS.md) December 25 | Dec 25 |
| G-25 | Mini timer window and start at login in the real app | User | In the rebuilt app: start a countdown, shrink Track to the small window and check it stays on top with the time and task name. Turn on "Open BearPlans when I log in", log out and in, and check it starts without a window; about 10 minutes | Acceptance of the mini timer and background running | [PROGRESS](PROGRESS.md) December 25 | Dec 25 |
| G-26 | Tree, Planner and Mindmap on real projects | User | On a copy of real data: move a task to another level and undo it, look at a month and a year in Planner, add two ideas in Mindmap, finish them in the side panel, and try Finish project while one idea remains; light and dark; about 20 minutes | Acceptance of the project views | [PROGRESS](PROGRESS.md) December 25; screenshots were taken only in headless Chromium | Dec 25 |
| G-27 | Idle cost of the app in the background | Agent | Run `tools/measure_idle.py` on the rebuilt app before and after, and record memory and idle CPU; about 15 minutes | The "light and efficient" claim, which has no numbers yet | [PROGRESS](PROGRESS.md) December 25 | Dec 25 |

## How to update this file

Every delivery that leaves a user check open adds a row here. When a gate
passes, delete its row and record the pass in [COMPLETED.md](COMPLETED.md) with
the evidence. When the user defers a gate or accepts it as unverified, move it
to the matching section with the date and the user's words. A gate that blocks
neither the trial nor the alpha and that the user has not yet decided goes in a
"can wait" section.
