# Stats and Forest · saved session walkthrough

**Pass for the standalone walkthrough.** [Open the prototype](2026-12-09-stats-forest.html).

An independent source review traced the [tree detail panel](../../frontend/src/Forest.tsx) and the [Stats dashboard](../../frontend/src/Statistics.tsx). The tree carries its session ID, but the detail panel offers only Close. To inspect a correction, the user must navigate to dashboard history and identify the session again.

## Design decision for review

Open the exact saved session from the tree. Keep the task, service-local date and start time visible through preview and correction. Returning restores focus to that tree. The two sample sessions share a task title, so matching on title would be observable. The artwork is rendered from BearPlans’ [Pine figures](../../frontend/src/trees/pine.tsx). The plot and native form controls are standalone prototype elements.

Select the afternoon Pine and correct 30 minutes to 20. The morning’s 35 minutes stay saved. The day moves from 65 to 55 minutes, just below the daily goal. Yesterday’s two-day streak remains active. The afternoon Pine becomes an unfinished sapling and its captured one-coin-per-minute rate yields a ten-coin reduction. Review these effects before applying. Preparing a reversal opens another draft and preserves the first audit entry.

## Evidence and limits

On macOS, ran the disposable Playwright check with installed Chrome (`.venv/bin/python /private/tmp/bp-stats-forest-check.py`). All six combinations of 390, 800 and 1440 px with light and dark appearance passed with reduced motion enabled. Verified keyboard activation, the original interval ceiling, retained draft on returning from preview, daily total and streak, apply and reviewed reversal, focus return, independent same-title session history, and preview width. Visually inspected the 800 px light Forest view.

The sample uses two single-interval sessions on one service date, whole minutes, no purchases and two preceding qualified days. Reload resets it. A live implementation should reuse the [existing correction surface](../../frontend/src/Corrections.tsx), service preview and replay mechanism. Multi-interval and fractional credit, negative balances, concurrent writes and restart recovery belong to that existing service flow. Live integration and user acceptance remain open.

## Hour label contrast repair

Set both hour labels to the theme ink on their existing pill surfaces. On macOS, ran `.venv/bin/python /private/tmp/bp-hour-contrast.py` in Chrome at 800 × 900. Both labels measured 14.95:1 in light appearance and 12.37:1 in dark appearance before selection and with each tree selected.
