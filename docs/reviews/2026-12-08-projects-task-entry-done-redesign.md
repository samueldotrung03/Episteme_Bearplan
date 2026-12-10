# December 8, 2026 — Projects, task entry and Done redesign

**Pass with follow-ups** for the standalone prototype. Sample state resets on
reload. Runtime behavior and user acceptance are outside this result.

[Open the clickable prototype](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-projects-redesign/index.html) ·
[Builder verification](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-projects-redesign/VERIFICATION.md)

## Design review

GPT-6.1 Terra (medium) extended a copy of the prior prototype. Codex tracked
the brief and inspected the Dec 7 baseline and rendered Projects, Done and
editor states. The prototype makes Projects a dedicated workspace, with project
controls beside tasks at larger widths and above them at 640 px. The editor
offers one Save for details and the optional planned day, with separate deadline
and planned-day labels. Simulated failures retain the draft. Completed children
are compact and accessible through the parent's Completed disclosure.

Done follows the project-scoped UX brief. The Dec 7 runtime supplies
planning-wide Done data to the Projects view. In the prototype, a leaf with
multiple dates in a week appears once there, a leaf in two weeks appears in
both, and the overall total counts that leaf once. The cross-month week is
filed under its Monday's month and unplanned completed tasks have their own
group. Reopening a leaf removes both planned-week appearances and updates
parent progress.

## Evidence and limits

- On macOS, the builder ran `verify.py` in installed Chrome through
  Playwright. All six width/theme combinations passed (640, 800 and 1440 px,
  light and dark). Checks included no document-level overflow, project
  hierarchy, Done, add/edit, validation, save failure and draft recovery.
- `keyboard.py` passed at 640 px with reduced motion, including validation
  focus, Escape/Discard and focus return. It also covered derived parent
  completion, retaining an unchanged overdue deadline and finding a newly
  planned task on Today. `regression.py` passed the prior Feed-to-Track
  route at all three widths.
- Review prompted readable planned dates, a disclosure for completed
  subtasks, light native calendar icons in dark mode, and a 640 × 900
  viewport check that showed the Save and Cancel buttons in view.
- The 800 px Week board still wraps long task titles tightly. The sample
  editor changes one planned date at a time and retains other planned dates.
  No tests of live persistence, closed-week snapshots, replay or conflicts,
  or screen-reader operation were run. No application code changed.

The next proposed design ticket is Week wrap-up, frozen history and carryover.
