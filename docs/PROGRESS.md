# BearPlans — current progress

Updated December 9, 2026. Read [AGENTS.md](../AGENTS.md) before resuming.
Finished work and evidence are in [COMPLETED.md](COMPLETED.md); this file is the
single current handoff.

## Second prototype: Liquid Glass atelier look (Dec 10, Claude, on `atelier-prototype`, pull request 1)

**Decision (Dec 11, the user, after the side-by-side comparison):** “I want the Atelier — the one that we have been working on since yesterday.” BearPlans adopts the atelier look from this prototype: daylight canvas, lapis accent, sepia notes, Inter (with IM Fell English for short notes), the sky scene, and its dark “atelier at night”, over BearPlans' warm-paper / pine / gilt / Geist palette. Not yet applied to `frontend/`: carrying it into the live app is separate, not-yet-authorized work. The two fixes the comparison found are done in the prototype (Dec 11, committed, “Yes, fix both”): the sketch layer is masked to the empty margin beside the 1080px content column and fades out before it, so nothing sits behind cards, controls or text (at 1280px only its edge shows; on wide windows the whole drawing sits in the margin; narrow windows have none). Page headings are 40px (30px on phones), up from 26px / 22px. Checked at 1280, 1680, 768 and 375. Found while checking: at tablet width the top bar was 849px on a 768px window (six tabs, the concept tag and the gear); the tag now hides below 900px, as it already did on phones, since the footer says the same.

A separate, design-only React project at `prototypes/liquid-glass-atelier/`, made for the palette decision (now decided, above). It is compared with the Dec 8 Codex/Terra prototype in BearPlans' Atelier look (`~/.codex/visualizations/2026/12/09/01a2582e-…/`). Nothing in `frontend/` changed.

The first version was built from an older copy of the `design-liquid-glass-atelier` skill. The user updated the skill on claude.ai (cloud 00:27 PST, Dec 10). Once the new copy reached this computer (SKILL.md 9429 bytes, 01:26:50, “Design or restyle an app (feature-first) or a landing page”), the old folder was deleted and the prototype was rebuilt from scratch with `design-liquid-glass-setup` and the updated skill in app mode. [Setup record](../prototypes/liquid-glass-atelier/LIQUID_GLASS.md).

- **Setup:** the kit was copied from the local clone at `476bd84` (`diff -r` shows only the added MIT `LICENSE`). Packages are pinned exactly, with the same versions as before. Preview: `atelier-prototype` (port 5180).
- **Shared:** a pale sky with slow clouds and a sepia sketch layer on the right. GlassTabs Feed / Plan sit in the top bar, and at the bottom on phones. The label “Concept · nothing is saved” is shown. A footer strip switches each screen between Sample week, First use, Loading and Error.
- **Feed:** plain lists for “Earlier this week, not done” and “Needs review” (Due today, Due Friday, Was due Wednesday; unplanned items say “Not planned yet”). A planned item opens Plan › Today with focus on that task. The focal GlassCard holds Sync (a lapis GlassActionButton). Sync adds one sample item and lists results per source. In the Error state, Sync fails and says so.
- **Plan › Today:** the streak card (the focal GlassCard) shows the streak, minutes against a 60 min goal, and the last seven days. Below it: events, then tasks with a kit Checkbox and Start/Stop. A timer runs, and Stop adds the time to the streak minutes and shows a toast. Then “Earlier this week, not done” with Move to today. Complete and Move show a toast with Undo.

Checks: `npm run build` passed (`tsc --noEmit && vite build`). In the browser pane at 1440×900 and 390×844 there was no sideways scroll on either screen. These worked: Sync (success and failure), Retry, Feed item → Today, Start → Stop, complete, Move to today, Undo, and all four states. Keyboard: the lapis focus ring showed on tabs, buttons and checkboxes. Focus stayed on the button when Start became Stop, on the checkbox after complete, and on the tabs when arrowing between them. It followed the task after Move to today, and returned to the row after an Undo from a toast (F6 → Tab → Enter). There were no console or server errors. Reduced motion: the pane runs with reduced motion on. Clouds and the screen fade were still, and the meter had no transition, as the CSS intends. The cloud drift and screen fade with reduced motion off were **not** observed. Not checked: the no-WebGL fallback and other browsers. Left out on purpose: reordering, Week and Track. The visible text is waiting for the user's review.

**Dec 10, second pass (Claude).** The user said the rebuild “actually looks good”. They asked to fix their annotations and keep going with the next step. The notes on the brand caption (“an atelier concept”) and the Feed subtitle (“What to look at this week.”) said “no need”, so both lines were removed. The Sync label sat off-centre because the kit pads the label 20px on the left but only ~15px before the droplet. The kit file stays untouched; `className="!pl-4"` on the Feed's GlassActionButton evens it out.

Next step built: Week and Track, the old prototype's remaining core screens (Dec 8 brief).

- **Navigation:** Feed / Plan / Track. Plan has a Today / Week GlassTabs switch in its screen head.
- **Week** (`src/screens/Week.tsx`): the heading shows the full date range (“December 7 – 13, 2026”), with a cross-month format in `weekRange`. A GlassButtonGroup has previous week, This week and next week. Seven plain day columns show “Due” deadlines (sepia) apart from the planned tasks (Checkbox). Today is marked, and a day where everything is done says “all done”. At 900px or less, a GlassTabs day picker shows one day at a time. A Feed item planned on another day opens that weekday in Week with focus on the task.
- **Track** (`src/screens/Track.tsx`): Start in Today opens Track. It counts down from the task's estimate (new `estimateMin` sample field) and shows the time as text plus a lapis ring. It has Pause / Resume and Finish early, and ends by itself at zero (“Time is up”). The finished state shows the focused time with Mark complete and Back to Today. The time counts toward the streak minutes. Today's row for the running task shows the time left and “Open timer”. With no session, Track says how to start one.
- **Sample data:** five more tasks across the week, including one long title.

Checks: `npm run build` passed (the only warning is the >500 kB bundle). `diff -r` against the kit clone still shows only `LICENSE`. In the browser pane at 1440×900 and 390×844 there was no sideways scroll. These flows worked:
- Feed → Week on the right day, with focus on the task.
- Start → Pause (the time holds) → Resume (it ticks) → Finish early → Mark complete → Back to Today, with focus on the task.
- First use, Loading and Error on Week and Track.

Focus followed each Track step; a one-frame delay was needed after Mark complete. There were no console errors. The pane's reduced motion was **off** this time, so the countdown ring and clouds were seen moving. The reduced-motion rules for the ring were added but not watched. Not checked: the no-WebGL fallback and other browsers. Still left out: reordering, Stats and Assistant.

The user approved the Week and Track text on Dec 10 (“Text is fine”). It was committed and pushed as `6aae8ba` on `atelier-prototype` ([pull request 1](https://github.com/samueldotrung03/Episteme_Bearplan/pull/1)).

**Dec 10, third pass (Claude, committed on `atelier-prototype`).** The user said “continue”, so I built the next part of the old prototype: Projects, the task editor and Done.

- **Projects** (`src/screens/Projects.tsx`): a fourth main tab. It has Active / Done GlassTabs and a lapis “Add task” button.
  - Active lists open tasks by project. Each row has a Checkbox to complete it and an Edit button. Rows show the planned day, the deadline and the estimate.
  - Done shows finished tasks by project, then by planned week, newest week first (“This week · December 7 – 13, 2026”). Each has a Reopen button, with an Undo toast.
- **Task editor** (`src/screens/TaskEditor.tsx`): one kit GlassDialog for adding and editing. It saves the title, project, estimate, planned day and deadline together.
  - Checks:
    - A title is required.
    - A project must be chosen.
    - The estimate must be 5–240 min, in steps of 5.
    - The planned day can't be after the deadline: “Plan it earlier, or move the deadline.”
  - Closing with changes keeps them as a draft, with a toast. Opening the task again brings the draft back, with “Start over”.
  - Save is lapis, set through `className="!bg-lapis"` on the kit's solid Close.
- **Sample data:** three tasks finished last week, for Done.
- **First use:** a task added in First use now shows there.
- **Add task:** off while Loading or Error.

Checks: `tsc` is clean and `npm run build` passed. `diff -r` with the kit clone still shows only `LICENSE`. In the browser pane at 1440 and 390 px there was no sideways scroll; the four bottom tabs fit, and the editor fits a phone.
- These worked: every check, Save then Add with focus on the new row, the edit draft after Cancel and after Escape, Start over, Reopen, and the First use, Loading and Error states.
- Focus goes back to Edit after Cancel.
- After a fresh load there were no console errors. The “Invalid hook call” errors listed are from the load where Vite first bundled the dialog packages.
- Not checked: keyboard-only use of the selects, no-WebGL and other browsers.

The user approved the Projects and editor text on Dec 10 (“Text is fine”).

**Dec 10, Feed fix (Claude, committed on `atelier-prototype`).** The user found that unplanned Needs review items (“Not planned yet”) did nothing when clicked. They were plain text, because they had no day to open. At the user's choice (“Yes, open editor”), they now open the task editor to pick a planned day. After Save, focus returns to the Feed item, which now opens its day in Plan. Checked in the browser pane with Reading response 4: Feed → editor → Tuesday 8 → Save, then Feed → Plan › Week with focus on the task. `tsc` and the build pass.

**Dec 10, steps (Claude, committed on `atelier-prototype`).** The user said “continue”. The Dec 8 prototype's last piece missing here was larger tasks made of steps (“derived parent completion/reopening”). The atelier skill keeps daylight as the default and allows a dark scene only when the user asks, so dark mode was not built.

- **Sample:** “Final project plan” (Intro Psychology, due Fri Dec 18) has four steps; the long-title task is now one of them.
- **Projects › Active:**
  - A larger task shows “1 of 4 steps done” with a thin lapis progress bar, and its open steps indented under it.
  - Finished steps fold into “1 done step”.
  - It has “Add step” and “Edit” buttons. On a phone, the buttons sit under the title.
- **Completion:** a larger task is done exactly when every step is (`withParents` in `data.ts`). Completing the last step shows “Final project plan is complete · All 4 steps are done.” Undo, or reopening any step, reopens it.
- **Projects › Done:** lists steps with “Step of Final project plan”. The open/done counts are steps and single tasks, not larger tasks.
- **Editor:**
  - New/Edit Step: the project is locked to the larger task's.
  - A larger task hides the estimate and planned day.
  - A date outside this week (Dec 18) is kept and shown as “Friday, December 18” instead of being lost.

Checks: `tsc` and `npm run build` passed. `diff -r` still shows only `LICENSE`. Browser pane at 1440 and 390 px, with no sideways scroll:
- These worked: completing the last step completes the larger task, Undo and reopening a step reopen it, Add step (focus on the new step), and the larger-task editor.
- Focus goes back to Edit after Cancel, and the two buttons are 8 px apart.
- No console errors.
- Not checked: keyboard-only use of the selects, no-WebGL and other browsers.

**Toast motion (Dec 10).** The user first asked for a toast half the size and shown about 4 s. After seeing it, they asked to keep the toast's size and make only the motion smaller.
- **Size:** the toast is the kit's default again, 360×71 px.
- **Timing:** every toast in `App.tsx` keeps `duration: 4000`. Measured: gone about 4.3 s after the click.
- **Motion** (`src/toast-motion.ts`): it sets the kit's own exported tuning objects once, so no kit file changes. Only the toaster uses `GATHER` in this app; `glass-sweep` is not used.
  - `ARRIVE`: grows from 0.9 instead of 0.8, haze 20 instead of 40.
  - `GATHER`: reach 0.8, pull 0.08, haze 8, crest 11, trough 4, wake 7, split 1. That is about half of each.
  - Measured: it grows from 324px to 363px, then settles at 360px.

**Closing a larger task by hand (Dec 10).** At the user's request, a larger task in Projects has a checkbox.
- **Asking first:** checking it, while any step is still open, opens a kit alert dialog: “Complete Final project plan?” · “Its 3 open steps will be completed too:” with the open steps listed, then Cancel and Complete All. The main action is lapis, and focus starts on Cancel.
- **Cancel or Escape:** the box unticks, nothing changes, and focus goes back to the box. The box shows ticked while the question is open, which also resets the kit Checkbox: it only resyncs when its prop changes.
- **Complete All:** completes exactly those steps, and so the larger task, and ends a running timer on one of them. It shows the toast “Final project plan is complete · Its 3 open steps were completed too.” with Undo, and focus moves to the project's heading.
- **Undo:** reopens exactly those steps and focuses the box.
- Checked in the browser pane at 1440 and 390px: Cancel, Escape, Complete All and Undo; counts went 11 open → 8 → 11. No sideways scroll. Build passes; kit unchanged.

**Stats (Dec 10, Claude, committed on `atelier-prototype`).** The user approved everything so far and said “continue”. Everything the Dec 8 prototype had is covered, so this builds the live app's next core screen, in a simpler form. The tabs are now Feed / Plan / Track / Projects / Stats; all five fit on a phone (341px).

- **Stats** (`src/screens/Stats.tsx`): This week / Last week GlassTabs, with the date range under the heading.
- **Summary card** (the focal GlassCard): “Focused this week 4 h 25 min” · Goal met “3 of 4 days” · Tasks done “5 of 14 planned” · Streak “4 days”. Last week has no streak.
- **Focus per day:** seven lapis bars, with today's bar full lapis. Each bar shows its minutes as text, and a dashed sepia line marks the 60 min goal, measured exactly at 60 min. The caption reads “the line marks the 60 min daily goal”. Bars rise once on entry, and stay still under reduced motion.
- **Sessions:** saved sessions by day, newest first.
- **Sample data:** `SAMPLE_SESSIONS` covers Nov 30 – Dec 13. The daily totals match the existing streak and Today's 38 min.
- **Live sessions:** a session finished or ended in Track is added to the sessions and to today's bar. A running timer counts toward today.
- **States:**
  - First use: “No focus saved yet. Start a timer on Today, and each day’s minutes show here.” with Go to Today.
  - Loading: skeleton.
  - Error: “Stats can’t be read right now. Your saved focus is safe.” with Retry.

Checks: `tsc` and build pass; the kit is unchanged. Browser pane at 1440 and 390px: no sideways scroll, both ranges, Track → Stats (sessions 8 → 9), and all four states. Go to Today worked. No new console errors.

**Stats, second pass (same day).** The user asked for three changes:
- **Filters:** a filter area with Time and Project replaces the week tabs.
  - Time is a GlassSelect: This week, Last week, This month, This year, Manual. Manual shows From and To GlassDateReels (`mode="date"`, Jan 1 – today), side by side on a phone too.
  - A start after the end shows “The start date is after the end date. Move one of them.” and hides the stats until fixed.
  - Project is a GlassMenu with checkbox items: All projects, then each project; one or several can be ticked. Ticking every project is the same as All, and none shows “No project is chosen. Choose one or more projects, or All projects.” The streak shows only for All projects and a range that includes today.
- **Sessions:** each day is folded by default (`details`), and shows “Wednesday, Dec 9 · 2 sessions · 1 h 30 min”. Long ranges show 14 days, then “Show 14 more days” · “14 of 238 days shown”.
- **Bars:** they fade from solid lapis at the base to clear at the top, with a fine white top edge and a light blur. Today is the strongest, and days that met the goal are a little stronger.
- **Chart:** up to 31 days, one bar a day; numbers are shown up to 14 bars, and longer ranges label every 5th day. Longer than a month, “Average focus a day, by month”, with the same 60 min goal line.
- **Sample history:** made-up sessions from Jan 5 to Nov 29, with quieter breaks in March and the summer, generated the same way each time (`HISTORY_SESSIONS`). The exact week samples are unchanged.

Checked in the browser pane at 1440 and 390px, with no sideways scroll:
- All five Time options, Manual from the keyboard, and the error and its recovery.
- Project: one, two, All, none; focus goes into the menu and back to its button on Escape.
- Days fold and open, Show more works, and the First use, Loading and Error states.
- No new console errors. Build passes; kit unchanged.

**Stats, third pass (same day).** The user asked for three refinements:
- **Manual has an exit.** Choosing Manual opens a draft: From and To wheels with Cancel and Apply. Cancel goes back to the range you had (for example Last week), with focus on Time. Apply sets the range, and the wheels fold into one line, “December 1 – 10, 2026 · Change dates”. Apply is off while the start is after the end. Stats only change on Apply.
- **The Project button stays visible.** The kit's GlassMenu turns its button into the menu by design, so Project is now built the kit's documented “Your own popup” way. It uses UI SDK `Menu` parts with `GlassPopupAnchor`/`GlassPopupSurface` and the kit's `GlassMenuCheckboxItem`. The list stretches out 12px under the button, as the Time select's does, at the same width and look. The button keeps showing “All projects” (or “Linear Algebra”, “4 projects”), and focus goes into the list and back to the button on Escape.
- **Bars are ink black.** They fade the same way, from solid at the base to clear at the top. Today is the strongest; its label is now ink bold instead of lapis.

Checked in the browser pane at 1440 and 390px: Cancel, Apply, Change dates then Cancel, and project ticks (one, all, none). No sideways scroll. No new console errors. Build passes; kit unchanged.

**Stats, fourth pass (Dec 10).** The user asked for three additions:
- **Sessions folds as a whole.** The section starts as one 40px line, “Sessions · 360 on 238 days”. Opening it shows the days, still folded each.
- **Top projects.** A new panel between the chart and Sessions lists each project in the range and filter, most time first. Each row shows time spent, a thin ink bar for its share of all focus, and “23% of focus · 2 of 3 tasks done · 67% complete” (or “No tasks planned”).
- **Completion rate.** The summary card adds “Completion rate”, which is tasks done ÷ planned (for example 47% this year). It is hidden when nothing was planned.

Checked at 1440 and 390px: this week and this year, Spanish 2 alone (100% of focus), and the Sessions summary takes keyboard focus. No sideways scroll and no new console errors. Build passes; kit unchanged.

**Forest (Dec 10, Claude, committed on `atelier-prototype`).** Stats has Dashboard / Forest GlassTabs. The first sepia-sketch trees didn't look good to the user, who pointed to [Forest Focus](https://github.com/Sriram-Nambiar/forest-productivity) and asked to apply its forest model and growing system. The drawings and code are our own, written after studying theirs; the repo has no license file, though its README says MIT.
- **Growing system (`src/trees.tsx`).** A tree grows with the share of the planned time focused: seed under ⅓, sprout under ⅔, sapling until the end, then mature. This follows their seed/small/medium/full thresholds. Stopping early leaves the tree unfinished, bare and faded at the stage it reached; it is never mature. That matches the live app's saved outcomes, `mature` and `unfinished`, and uses the live app's calm word rather than their “died”.
- **Data.** Sessions now carry `planned`, `outcome` and `treeKey`. Three sample sessions this week and last, and about one in ten earlier ones, stopped early. Track's Finish early and a quiet settle save an unfinished tree; reaching the planned time saves a mature one.
- **Tree library.** Oak, Pine, Birch and Cherry, drawn in their layered style: a filled canopy, dark at the back to light at the front, with a soft highlight, a ground shadow and shade on the right. Saplings are the grown tree at 60%. Each species is picked steadily from its task.
- **Departure from the atelier palette.** Leaves are muted greens, and Cherry is a muted pink. The user asked for this look.
- **Forest layout (their canvas).** Trees stand in rows on a meadow; back rows are smaller and overlap, and the newest are in front. 24 trees or fewer are drawn large. The tally reads “6 mature · 2 unfinished · 1 growing now”.
- **Growing now.** The running session's tree shows in the forest with a gentle 4 s breathe, still under reduced motion. It also grows inside the Track dial above the time. When the session ends, the copy says “A mature oak joins your forest.” or “An unfinished cherry seed joins your forest.”

Checked at 1440 and 390px: This week (8), This year (360, one view without scrolling), selection details, Start → seed in the dial → growing now in Forest → Finish early → unfinished seed. No sideways scroll and no new console errors. Build passes; kit unchanged. Not watched: the dial tree reaching sprout, sapling and mature in real time (it uses the same drawings as the forest).

**Reordering (Dec 10, Claude, committed on `atelier-prototype`).** The user approved the Forest (“Looks good”, “everything looks good now, you can continue”). Reordering was the next piece the live app has and this prototype didn't. Each open task on Today has an Earlier / Later GlassButtonGroup (arrow icons that reveal their word), placed before Start. Alt + ↑ / ↓ on a task row does the same on Today and in Week. Order is shared: Week shows the day in Today's order. Only open tasks move; done tasks keep their place. The first open task gets the full-lapis Start, so the order decides what to start next. A hidden status line reads, for example, “Problem set 6, questions 1 to 4 moved later, now 2 of 4”. Focus stays on the button, or on the checkbox for Alt + arrows. On a phone the buttons sit under the task. A caption about the order and the shortcut was tried and removed at the user's note (“no need”): shortcuts will be listed in Settings, not under each feature. Files: `src/reorder.ts` (new), `App.tsx`, `screens/Today.tsx`, `screens/Week.tsx` and `styles.css`.

Checked at desktop and 375px: Later by click, then Alt+↓ twice to the end (Later is disabled there and keeps focus), and Alt+↑ in Week. No sideways scroll; at first the phone Start ran past the card edge because of an older `margin-left`, now fixed. No console errors; build passes; kit unchanged. Not checked: screen-reader output, and drag to reorder (not built).

**Session corrections (Dec 10, Claude, committed on `atelier-prototype`).** The user approved reordering after removing its caption (“you are solid to move on for next part”). Following the live app's rules in AGENTS.md, each session in Stats › Sessions has a Correct button that opens “Correct Session Time”. It requires a reason, and the time can only be lowered, or brought back up to what the timer saved, never above it. A live preview shows the session's change, the day's total and, when it changes, the tree (“Its tree changes from Cherry, mature to Cherry, unfinished sprout”). Saving updates every Stats total, Top projects and the Forest. A corrected row reads “Linear Algebra · corrected from 25 min”. Bringing the time back to the saved value removes the correction (toast “Session time restored”); there is no Undo, since the live app reverses one correction with another. Not modelled: the streak (its sample days are fixed), an audit list of past corrections, and coins. Files: `screens/CorrectSession.tsx` (new), `data.ts` (`Correction`, `corrected()`), `App.tsx`, `screens/Stats.tsx` and `styles.css`.

Checked at desktop and 375px: correct 25 → 15 min (day 38 → 28 min, Linear Algebra 1 h 08 → 58 min, tree unfinished sprout, tally 5 mature · 3 unfinished), an empty reason is blocked, 40 or 90 min shows “A correction can't add time…”, and restoring to 25 min is back to normal. Escape and Save return focus to the row's Correct button. No console errors; build passes; kit unchanged.

**Plan refinements (Dec 10, Claude, committed on `atelier-prototype`; the user's three notes).**
1. Focus ring: a page-wide `:focus-visible` rule drew the lapis ring on the bare input inside the kit's text fields, which is shorter and taller-looking than the pill. It now goes around the whole glass field (`:has(> input[data-slot="input"]:focus-visible)`). The kit is unchanged.
2. Task titles in Today and Week open the task editor, as Needs review does. Hovering underlines the title, and only the box checks the task. New `screens/TaskCheck.tsx`; the kit Checkbox keeps its label for screen readers, hidden on screen.
3. The Today / Week switch sits level with the date title in both views; in Week the week buttons (‹ This week ›) go under it. Wider than 640px only; the phone layout is unchanged.

Checked: the switch is in the same place in Today and Week; clicking “Study for the Spanish quiz” opens Edit Task and leaves its box unchecked; the ring fits the Estimate field. No console errors; build passes; kit unchanged.

Top projects now shows each project's rank (1, 2, 3…) in a column on the left, from a CSS counter on the ordered list (user's note, Dec 10).

**Closed weeks (Dec 10, Claude, committed on `atelier-prototype`).** The user approved the earlier notes (“these looks good, you can move on to next step”). This is a simpler form of the live app's End Week, closed-week history, carryover and Stats “By closed week” (`frontend/src/WeekActions.tsx`, `WeeklyPlanner.tsx`, `Statistics.tsx`).
- Sample data: every week from January 5 up to November 23 is already closed (generated). Last week (Nov 30 – Dec 6) has ended but is still open, with two new unfinished tasks: p4 “Reading response 3” and p5 “Conjugation drills, unit 4”. “Earlier this week, not done” in Today and Feed now counts only this week.
- Week: this week shows “Last week is still open.” with Review Last Week. An ended open week shows “This week has ended. Close it to save its plan and completion as history.” with End Week, which opens “Review Before Closing” (range, X of Y complete, each task with its day and state, a note, then Cancel / Close Week). A closed week shows its saved plan read-only (no checkboxes), headed “Closed · 3 of 5 complete”, with the badge “Closed week · read-only history”. While unfinished work is still planned there, it shows “2 unfinished tasks can move to next week.” with Carry Over.
- Carry Unfinished Work: each task, ticked by default, moves to the same weekday in the following week (“to Tue 8”). The button reads “Carry 2 Tasks”. The closed week keeps counting them as missed. There's no date choice (the live app has one).
- Stats: a folded “By closed week” table (Week, Focus, Done, Missed, and an “All closed weeks” total), filtered by the time and project filters, with the caption “missed counts planned work still unfinished when its week closed, even if it was carried over and finished later”.
- Files: `screens/WeekClose.tsx` (new), `data.ts` (`ClosedWeek`, `snapshotWeek`, `SAMPLE_CLOSED_WEEKS`, `LAST_WEEK_START`), `App.tsx`, `screens/Week.tsx`, `screens/Today.tsx`, `screens/Stats.tsx` and `styles.css`.

Checked: Review Last Week → End Week → review → Close Week (toast “Week closed”) → read-only week → Carry Over with one task unticked → “1 task carried over”. Reading response 3 now shows on Tue 8, and the closed week still lists it as Unfinished. Stats This year: 48 closed weeks, with Nov 30 – Dec 6 at 3 of 5 and 2 missed. At 375px there's no sideways scroll, and numbers no longer wrap. No console errors; build passes; kit unchanged. Not checked: focus order inside the two dialogs with a keyboard, and the First use state.

Committed and pushed as `2dd7fe2` (Forest, reordering, corrections, the Plan fixes, Top projects ranks and closed weeks).

**Drag to reorder (Dec 11, committed).** The user said “everything good now, you can keep going”. With a mouse, an open task in Today or Week can be dragged: a lapis line shows where it lands within its day. In Week (seven columns) it can be dropped on another day, which lights up with a dashed outline and plans the task there. A move to another day shows the toast “Moved to {weekday}” with Undo, which puts the task back on its day and in its place. Done tasks don't drag, and closed weeks take no drops. On touch screens, Earlier / Later remain the way to reorder (native drag needs a mouse). Files: `reorder.ts` (`dragSource`, `dropOnTask`, `dropOnDay`), `App.tsx` (`moveTask`), `screens/Today.tsx`, `screens/Week.tsx` and `styles.css`.

Checked with scripted drag events (the test tool's mouse drag doesn't start native drag): within Thursday, Email my lab partner moved to the top; Read the chapter 6 notes moved to Sunday; Draft the essay outline moved to Friday, then Undo put it back in its place with focus on it. No console errors; build passes; kit unchanged. Not checked by hand: a real mouse drag, which the user should try.

**Closed-week fixes (Dec 11, committed, the user's notes).**
1. The carryover checkboxes were clipped on the left. The list's scroll box cut off the glass boxes, which reach a little past their row. The list now has 8px of room on each side.
2. Stats for last week showed “3 of 3 planned” after carryover, since it counted the tasks as they are now and two had moved out. Stats now counts a closed week from its saved history and open weeks from the live tasks, in the summary and Top projects, so last week stays “3 of 5 planned · 60%”. The review list in End Week is also sorted by day now.

Checked: close last week → carry both → Stats › Last week shows 3 of 5 planned and a 60% completion rate; the checkboxes show in full. Build passes; kit unchanged.

**Missed deadline rate (Dec 11, committed, the user's request).** Each Top projects row ends with “· Missed deadline rate 20%”, or “No deadlines passed”. It counts deadlines in the chosen days that have passed (before today) while the task was not done: closed weeks as saved at closing (snapshots now keep each task's deadline; about half the sample history has one), and open weeks from the live tasks. There's no completion date yet, so a task that's done now counts as on time. New caption: “the missed deadline rate counts deadlines in these days that passed while the task was still not done”. Checked: This year gives 16 / 25 / 14 / 20 / 20%; This week shows Intro Psychology at 100% (Reading response 4, due Wednesday). Build passes; kit unchanged.

**Deadline-only rate and manual dates pop-up (Dec 11, committed, the user's notes).**
- The user pointed out that missing a planned day is not missing a deadline. The rate (`deadlineWork` in `Stats.tsx`) now looks only at deadlines. Each task whose deadline fell in the chosen days and has passed counts once. It's missed if still open, or checked off after its deadline. Tasks now record `doneOn` when checked off; sample tasks have none and count as on time. Closed-week history counts only for items with no live task left, and only when the deadline fell inside that week, so the state saved at closing comes after the deadline. The planned day plays no part. A caption explaining it was removed at the user's note (“no need”).
- Manual dates now open in a small pop-up (UI SDK Popover anchored to the Time box, with a GlassCard inside) instead of expanding the filters panel. The panel stays 109px tall. The pop-up starts on the range you were viewing. Escape, Cancel and Apply close it and return focus to the Time box. Once applied, the one-line “December 1 – 10, 2026 · Change dates” stays under the filters.

Checked: Manual → pop-up over the page → Apply → summary; Change dates → Escape → focus on Time. Checking off Reading response 4 (due Wednesday) today keeps Intro Psychology at 100% missed. Build passes; kit unchanged; no console errors on a fresh load.

**Assistant (Dec 11, committed).** A sixth tab, Assistant, modelled on the live app's local assistant but answered by a sample model (`src/assistant.ts`) that reads the prototype's own plan; no network, no model.
- It understands: what's due this week, what to do next (offers to start a focus session), focus time this week, moving a task to a day, and marking a task done. Anything else gets a short note on what it can do.
- Changes come as proposal cards with Dismiss / Apply; nothing changes until Apply. Applied moves and completions have Undo; a started timer points to Track instead. A card whose task changed since (done or gone) refuses: “This task changed since the suggestion, so nothing was applied. Ask again.”
- A missing detail becomes a question with choices (for example which day, or which task). Stop (or Esc) ends an answer with “Stopped. Nothing was changed.” Every reply ends with “Read only” or “Changes wait for Apply”.
- The chat lives in App, so it survives switching tabs; New Chat clears it. Loading and Error states have their own lines; the question box is disabled in both.
- Files: `src/assistant.ts`, `src/screens/Assistant.tsx`, App wiring, `.ask-*` styles.

Checked in the browser: the empty state with four examples; move to Friday → Apply → the task is on Friday in Week → Undo; “Move the lab report figures” → Which day? → Saturday → proposal; Stop; focus, due and fallback answers; What should I do next → Apply → the timer runs in Track; mark done → Apply, then the older Saturday card refuses; phone width (six tabs fit, no sideways scroll); Loading and Error. tsc and build pass; kit unchanged.

**Chat history (Dec 11, committed).** The user approved the frontier sources and effort (“these looks good now, we can continue to next part”). The Assistant now has the live app's chat list: a 240px list beside the chat with New Chat, “Search chats” (GlassInput) and chats grouped Today / Previous 7 days / Previous 30 days / by month. Three sample chats come with the week (“What's due before the weekend?” today, “Spanish quiz week” two days ago, “What should I do next?” 19 days ago).
- The first question in a new chat starts it at the top of Today; New Chat is disabled while a new chat is still empty. The open chat is highlighted and has a heading with Rename (Enter saves, Escape cancels, an empty name goes back to the first question).
- Search looks at titles, questions and answers, shows “N results” with a snippet, or “No chats match “…”.”; Escape clears it.
- Proposals in earlier chats show how they ended (“Applied on Tuesday.”, “Dismissed. Nothing was changed.”) with no buttons, and their line reads “Suggested a change”. Each answer now keeps the model that gave it, so switching models in Settings doesn't relabel old answers.
- At 900px or less the list folds behind a Chats / Hide Chats button above the chat.
- Not in the prototype: deleting chats (the live app has none either) and renaming from the list itself (only from the heading here).

Checked: open a past chat; ask in it; New Chat → ask → it appears under Today with the question as its name; search with results, none and Escape; rename with Enter and Escape; phone width. tsc and build pass; kit unchanged.

**Settings (Dec 11, committed).** The user said “ok next”; Settings was the one live-app screen left. A gear button (aria-label “Settings”) at the right of the top bar opens it; GlassTabs pick Connections / Assistant / Data / Shortcuts. Profile and Appearance are left out: the display name is still an open decision, and the prototype has no dark look.
- Connections: bCourses (“Connected · following 5 courses”) and Google Calendar (“Connected · 2 calendars”), each with Connect / Disconnect through an Apple-style dialog (Cancel / verb). The connect text says the app would sign in or take a token there, and the concept connects a sample account. Toasts: “{Service} connected / disconnected”. Focus returns to the service's button.
- It is wired: with Google Calendar off, Plan › Today's Events says “Google Calendar isn’t connected. Connect it in Settings to see your events here.”, and Feed's Sync says “Not connected. You can connect it in Settings.” (links open Connections). With bCourses off, Sync brings in nothing. Google now starts connected, which fixes the old mismatch where Today showed events while Sync said it wasn't connected.
- Assistant: GlassSelect “Local model” (qwen3:8b, qwen3:4b); each Assistant reply now ends with the model, for example “qwen3:4b · Read only”.
- Data: the sample folder path with Copy Path (“Path copied”).
- Shortcuts: the list kept below, grouped Plan / Assistant / Stats › Forest / Everywhere, with keycaps.

Checked: Sync → Settings link; disconnect and reconnect Google (dialog, focus, Today's line); model change shows in replies; Copy Path; the Shortcuts list; phone width (no sideways scroll). tsc and build pass; kit unchanged. Files: `screens/Settings.tsx` (new), `App.tsx`, `screens/Feed.tsx`, `screens/Today.tsx`, `screens/Assistant.tsx`, `styles.css`.

**Prototype comparison (Dec 11, committed).** [Side by side with the Dec 8 Codex prototype](reviews/2026-12-11-prototype-comparison.md): Feed, Plan › Today, Track, Projects, and Dark, at 1280 × 800, with a table of differences and a recommendation (keep BearPlans' palette and Geist, bring over the atelier's glass, motion and screens, drop the sketch from behind content, larger headings). The palette decision is still the user's. The Codex prototype is served by a local `codex-dec8-prototype` entry in `.claude/launch.json` (port 5190; not committed).
- Fixed while capturing: in Dark, kit glass on the transparent gray panels turned near-white (Earlier / Later, the chat search box), because the kit tints glass with the first background-color behind it and treats a translucent one as solid. Dark panels, the Ask box, the live bar, proposal cards and the correction preview now paint their fill as a background-image. Checked on Plan and the Assistant in Dark.

**Read receipt in the Assistant (Dec 11, committed, the user's request).** Under the question waiting for its answer, a small right-aligned line reads “Sent”, then “Seen” after 250 ms (when the model picks it up), and disappears when the reply arrives, as in a messaging app (`Receipt` in `screens/Assistant.tsx`, `.ask-receipt`). Stop also removes it, since Stop writes a reply. Hidden from screen readers; “Reading your plan…” stays the spoken status. Checked by sampling every 100 ms: Sent → Seen (300 ms) → reply (700 ms).

**Profile and Appearance (Dec 11, committed, the user's choice after the commit).** Settings now has six sections: Connections, Profile, Assistant, Appearance, Data, Shortcuts. On phones (≤760px) a “Section” GlassSelect replaces the tab row.
- **Profile** follows the live app's JobProfile (`frontend/src/JobProfile.tsx`): “Used to fill job applications from the BearPlans browser extension. It stays on this laptop.” Small GlassTabs: Your details / Saved answers / Extension. Sample person “Maya Chen” (example.edu), fictional.
  - Your details: Basics (Full name required, Preferred name, Pronouns), Contact and links (Email required and checked, Phone, LinkedIn / GitHub / Portfolio as https links), Work (Work authorization select, Earliest start date). Save Profile (lapis, enabled only with changes) and Discard Changes. The draft lives in App, so it survives switching sections and leaving Settings; other sections show “Your details have unsaved changes.” Toasts “Profile saved” / “Changes discarded”.
  - Saved answers: three samples, Add Answer / Edit (dialog with Question and Answer; Save Answer / Save Changes), Delete with “Delete this saved answer?” (Cancel / Delete Answer). Focus returns to the row's Edit or to Add Answer.
  - Extension: Not paired → Pair Extension shows a new token with Copy Token, Cancel / Done → “Paired · token saved on this laptop” with Replace Token and Unpair, each confirmed. A new token each time.
- **Appearance**: GlassTabs System / Light / Dark (state only, like everything else here). Dark is `.dark` on `<html>`; System follows `prefers-color-scheme` live. The night look is “the atelier at night”: canvas #16140f, parchment ink #efe9dc, ink-soft #b8b0a0, lapis text #93adf0 (`.text-lapis` #a9bff5), main-action lapis #3d68d6 with white text, lapis-pale #222b45, sepia #c7a67f, a dim lamp upper left, darker sky, faint clouds, quieter sketch. Every hard-coded light colour in `styles.css` has a dark override (charts, forest, live bar, chats, week table, bottom nav fade). The kit's glass already follows `.dark`; the Today order group gets its own tint (kit groups default to white).
- Phone fix found while checking: with six main sections the bottom tab bar was 448px wide on a 375px phone (since the Assistant tab). It now uses the small tab size with tighter padding (342px); under 420px the “Concept · nothing is saved” tag hides (the footer says the same).
- Follow-up notes from the user: in Dark, panels, the Ask box, the live bar and your own chat bubbles are now transparent gray glass (white 6–10% with an 18px blur), not warm brown or blue. Stats got a 12px gap between the filters and “Focused this week” (the summary is a GlassCard, so the `.panel + .panel` spacing missed it).
- Files: `screens/Profile.tsx` (new), `screens/Settings.tsx`, `App.tsx`, `screens/Today.tsx`, `screens/Stats.tsx`, `styles.css`.
- Not built: the live app's “Always animate glass” switch; saving the appearance across reloads (the concept saves nothing).

Checked: profile edit → unsaved note → leave Settings and back (draft kept) → bad email blocked → Save toast → Discard; answers add (empty blocked) / edit / delete; pairing, replace, unpair with focus back on Pair Extension; Dark on Settings, Plan, Stats, Assistant with the live bar; System following light and dark; phone width 375 with no sideways scroll on Settings and Profile in Dark. tsc and build pass; kit unchanged.

**Live focus bar (Dec 11, committed, the user's request).** While a focus session runs, a slim frosted bar sits under the top bar on every page except Track. It reads “Focusing” (or “Paused”), the task and its course, and the time left, with Pause / Resume and Open Track, and it stays pinned at the top while you scroll. On a phone it shows the task, the time and the two buttons. If the time runs out while you're on another page, the bar goes and a notice says “Focus session complete” with Open Track. The page grid gained a row for it (`grid-template-rows: auto auto minmax(0, 1fr) auto auto`), empty when no session runs.
- From the Assistant, Apply on “Start a … focus session” lifts the card off and flies it up into the bar's place, as a pale lapis pill that turns into the bar's shape while its words fade (720 ms, Web Animations). Then the bar fades in. With reduced motion there is no flight; the bar just appears. The card then reads “Applied. Your focus session is running in the bar at the top.”
- Exit (the user's request): when the session ends while the bar shows (done or stopped from the Assistant, or time up), its words fade, both sides draw in toward the centre down to a 52px round pill (380 ms), then it pops: a quick swell to about 1.45× as it fades (220 ms). About 0.7 s in all. App keeps the bar's last look (`leavingBar`) so it can play this after the session is gone. Opening Track only hides the bar (the session is still running). Reduced motion: a 160 ms fade.
- Celebration (the user's request): as the pill pops, a soft lapis ring spreads out and 22 confetti pieces (dots and short strips in lapis, pale lapis and sepia) fly out and drift down as they fade, about 1 s (`celebrate(x, y)` in `LiveBar.tsx`, `.celebrate*` styles). The layer sits on the page, so it outlasts the bar, and removes itself. It plays on every ending, stopping early included. None with reduced motion.
- Files: `screens/LiveBar.tsx` (new: LiveSlot, LiveBar, Flight), `App.tsx`, `screens/Assistant.tsx`, `styles.css`.

Checked: Apply from the Assistant (mid-flight and landed screenshots); the bar pinned at 8px when scrolling Stats; hidden on Track; Pause freezes the time, Resume continues; Open Track; time up on Feed (clock moved forward) → notice, bar gone; Today's Start → Track → Feed shows the bar; phone width. tsc and build pass; kit unchanged.

**Assistant and running sessions, bug fix (Dec 11, committed, the user's report).** In the user's “What should I do next?” chat, “ok I finish it early than I thought” asked which task, and marking it done left the timer running. Then “stop the track of that task now” offered to start another task, because “now” matched the “what next” words. Fixes in `assistant.ts` and `App.tsx`:
- The Assistant knows the running session's task: “it” / “this” in a done request means that task. The proposal reads “Mark “…” as done and end its focus session”. Apply ends the session early, as Track's Finish early does (time saved, unfinished tree), then marks the task done. Undo reopens the task: “Undone. The task is open again; its focus session stays saved.”
- New “stop” intent, checked first: stop / end / cancel / quit, or finish with session / timer / track / focus. With a session running it proposes “End the focus session for “…” early” (no Undo; it refuses if that session already ended). With none it says “No focus session is running right now, so there's nothing to stop.” “Pause” points to the bar's pause button.
- Applied text for both: “Applied. The focus session ended early, and its time is saved in Stats.”

- Undo brings the session back (the user's request): when Apply ended a session (done, or stop, which now has Undo too), the proposal keeps `resume` (task, planned length, seconds, paused, saved record id). Undo takes the saved record and its time back out and starts the timer again where it stopped, paused if it was paused; the bar returns. Texts: “Undone. The task is open again, and its focus session is running again in the bar at the top.” / “Undone. Your focus session is running again in the bar at the top.” If a newer session is running, it keeps running: done Undo reopens the task only (“Undone. The task is open again. A newer focus session is running, so this one stays saved.”); stop Undo shows “A newer focus session is running now, so this one can't start again.” Undo during the exit motion drops the exit. Checked in the browser: time carries on (49:57 → 49:55 → ticking), paused stays paused, both newer-session cases. Not checked: the Stats total going back down.

Checked by replaying the user's chat: done → bar gone, Track shows Finished early; whats next → start → stop → bar gone; stop with nothing running; Undo. Build passes; kit unchanged.

**Frontier assistant sources (Dec 11, committed, the user's request, prototype only).** The user asked for Claude, ChatGPT and Gemini command-line tools as options for the Assistant. Settings › Assistant is now “Where answers come from”, with four rows: On this laptop (Ollama, with the Local model choice), Claude through Claude Code, ChatGPT through Codex CLI, and Gemini through Gemini CLI. The one in use has an “In use” badge.
- Sample states: Claude Code “is installed and signed in” (Use); Codex CLI “is installed but not signed in. Run “codex login” in Terminal, then check again.” (Check Again signs it in); Gemini CLI “isn’t installed on this laptop. Install it, then check again.” (stays missing).
- Choosing a frontier model asks first: “Use Claude for the Assistant?” “Your questions, and the parts of your plan they need, will go to Anthropic through Claude Code, using your own account. Changes still wait for you to apply them, and you can switch back to this laptop at any time.” Cancel / Use Claude. Switching back to the laptop needs no confirm. Toasts: “The Assistant now uses Claude” / “The Assistant uses this laptop again”.
- The footer says where questions go. The Assistant's subtitle becomes “Claude, through Claude Code, answers from your plan. Changes wait for you to apply them.” and replies end with “Claude Code · …”.
- Each source has its own model choice, shown under the row in use and remembered when you switch away and back: Local model (qwen3:8b, qwen3:4b); Claude model (Default (Claude Code picks), Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5); ChatGPT model (Default (Codex CLI picks), GPT-5.5, GPT-5.4, GPT-5.4 mini); Gemini model (Auto (Gemini CLI picks), Gemini 2.5 Pro, Gemini 2.5 Flash). Replies name it, for example “Claude Code · Claude Opus 5.5 · Read only”; a default shows the tool alone. After Use, focus moves to the new model box. The ChatGPT and Gemini names come from their official docs (Dec 11 search), which disagree across pages; the app should read each list from the installed tool, since what you can use depends on your account and the tool's version.
- Each frontier source also has a “Reasoning effort” box beside its model, remembered per source: Claude (Default, Low, Medium, High, Extra high, Max), ChatGPT (Default, Low, Medium, High), Gemini (Default, Low, High, its thinking level). Under them: “More effort gives more careful answers, but they take longer and use more of your account’s usage limits. Default leaves it to {tool}.” Replies add it when chosen, for example “Claude Code · High effort · Read only”. The levels follow each tool's own setting and should also be read from the installed tool in the app. The laptop model has no effort setting.
- **Decision for the user (live app):** AGENTS.md puts cloud models out of the current scope (“No hosting, public accounts, cloud models…”). This is a design only; building it in the live app needs the user to change that rule and to record it as a new build.

Checked: Use Claude → confirm → badge, footer, subtitle and reply line; Cancel keeps the laptop; Codex Check Again; Gemini stays missing; focus returns to a sensible button each time. tsc and build pass; kit unchanged.

**Settings › Shortcuts (user, Dec 10; built Dec 11):** list keyboard shortcuts there, never as captions under features. So far: Alt + ↑ / ↓ moves a task earlier or later (Today, Week); arrow keys, Home and End move between trees (Forest); F6 reaches the notifications (kit toaster); Assistant: Enter asks, Shift + Enter adds a line, Esc stops an answer. Add new shortcuts to `SHORTCUTS` in `screens/Settings.tsx`.

The user approved the steps text (“looks good”).

Next: the palette is decided (Atelier, see the top of this section). Every core live-app screen now has a prototype form (Settings without Profile and Appearance).

## Live whole-app UI refinement (Dec 9)

Six user-owned gates block the trial or alpha. The user authorized this single coordinated live UI pass on December 9: “Override the gate limite for the whole-app UI refinemetn”. Scope: the shared app bar, appearance and reading surfaces across Feed, Plan, Track, Stats, Assistant and Settings. The shared navigation and appearance changes are implemented. [Live UI review and verification](reviews/2026-12-09-live-ui-refinement.md). Combined visual acceptance is listed under G-12.

### Resume here

The checkout is mid-merge with `origin/main` (job helper `ce78bde`, gilt accent `09488bd`). Conflict markers are gone, but 13 files are still unmerged and nothing from the post-merge pass is staged. The user finishes the merge and commits; leave `.claude/launch.json` (a local preview config) out of the commit.

The post-merge review fixed the Profile tab selection, the Plan header at phone width, Feed's Sync action and alignment, and the design skill notes. It also synced the vendored kit to `476bd84` (`LIQUID_GLASS.md`). On the merged tree `python3 tools/check.py` passed all six steps: 408 frontend tests and 1,263 Python and browser tests passed, one skipped each. [Post-merge review](reviews/2026-12-09-post-merge-review.md) · [Earlier verification](reviews/2026-12-09-live-ui-refinement.md).

Next: the user commits the merge, then the combined visual review under G-12. Palette decided Dec 11: the atelier look (lapis, sepia, Inter) replaces BearPlans' own palette; the live app keeps its current palette until that change is authorized and built.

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
