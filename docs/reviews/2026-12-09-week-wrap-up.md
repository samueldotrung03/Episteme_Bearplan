# Week wrap-up design review

**Pass for the standalone conflict walkthrough.** [Open the interactive sample](2026-12-09-week-wrap-up.html).

An independent source review found that [refreshing carryover choices](../../frontend/src/WeekActions.tsx) reconstructs the selection from every eligible task's suggested date. This discards unchecked tasks and date edits precisely when the alert directs the user to refresh.

The prototype starts at closure preview. Frozen history stays available through selection, review and the simulated result. First load selects each eligible task on its original weekday the following week. After a definitive conflict the prototype keeps surviving choices, identifies the newly completed task beside its title and requires another preview. Native checkboxes and date fields follow the app's existing carryover controls. All records and operations in this sample are in memory.

## Reproduce the decision

1. Close the sample week. Uncheck the history reading and move the field report to Friday, December 18.
2. Review carryover. Open **Try a conflict**, simulate task completion and apply.
3. Refresh choices. The history reading stays unchecked, the field report keeps Friday and the studio sketches show **Completed since closure**.
4. Review and apply the field report alone. Expand closed history to see all three originally unfinished tasks.

## Verification and implementation handoff

On macOS, ran a disposable Playwright script with the repository Python and installed Chrome (`.venv/bin/python /private/tmp/bp-wrap-check-1209.py`). All six combinations of 390, 800 and 1440 px with light and dark appearance passed with reduced motion enabled. Checks covered keyboard activation, retained choices and date, disabled completed task, a single reviewed placement, frozen history, and horizontal overflow at the recovery step. Visually inspected the 800 px light recovery screen. No running service was used.

For app implementation, reconcile the new candidate list against the previous draft by stable task ID. Drop ineligible tasks from the submission while displaying the service reason. First-load defaults and fresh-preview validation still apply. An ambiguous network failure needs the existing retry with the same operation ID and reviewed payload. This prototype exercises a definite rejection only. Product acceptance and live persistence remain unverified.
