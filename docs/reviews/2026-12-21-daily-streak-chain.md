# Daily streak chain and Sunday review script

## Scope

The owner asked on December 21, 2026 to fix the daily streak and add the Sunday review script. This is the first, read-only slice of W4-M1 in `docs/plans/second-brain/design/W4-motivation.md`, built on `review/dec18-atelier-rewards`.

- **Rule.** A day is active with at least 25 minutes of saved, confirmed focus (the same credit as the 60-minute streak) or at least one saved Study review. The streak counts active days back from today. Each Monday-Sunday week gives two free passes for quiet days, so one quiet day does not reset it. A pass only counts inside a streak, never past its first active day. Today is never counted against the streak while it is still open.
- **Backend.** New `backend/domain/chain.py` and `GET /api/chain` (route `backend/routes/chain.py`). It only reads `timer_intervals`, `timer_sessions`, `timer_interruptions` and `study_reviews`. `GET /api/streaks` and its 60-minute rule are unchanged, because Today's card, Stats, Corrections and their tests still read it.
- **Frontend.** Track's Streak details (the full `DailyStreak`) now reads `/api/chain`: streak length, free passes left, today's progress toward 25 minutes, each day as Counted, Free pass, Still open or Quiet day, and "active days so far", which never resets. When there is no activity it says "Start a streak today: 25 minutes of focus or one review." The "Below goal" and "Save 60 active minutes" text is gone from this view. Hide rewards still shows only the compact activity. The compact and card views are unchanged apart from sharing one read hook.
- **Docs.** `docs/plans/second-brain/sunday-review-script.md` (5 steps for Sundays from December 27) and status notes in the second-brain README, W4, W5 and the integration design.
- **No migration, no timer, coin or tree change, no new dependency.** Shared records (`docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md`, `AGENTS.md`) are not edited on this branch.

## Lanes

This one branch touches both the backend and the frontend lanes, because the new view needs the new route. Review them together or split the branch before merging.

## Verification

- `tests/test_chain.py`: pass rules (empty, consecutive, open today, one pass, a pass per week, a third quiet day ending the streak, passes not stretching past the start), the 25-minute and one-review rules against real tables, read-only check, unfinished sessions not counting, and a banned-word check on `DailyStreak.tsx`.
- `tests/test_chain_api.py`: exact `/api/chain` contract, repeat reads write nothing, `/api/streaks` still answers.
- `frontend/src/DailyStreak.test.tsx`: rewritten for the chain view (copy, 25-minute boundary, passes, retry, stale and hidden responses, midnight recheck); compact and hidden-rewards tests kept.
- `tests/test_streaks_browser.py`: Streak details now checks the chain view and the `/api/chain` failure path.
- `python3 tools/check.py --fast` on December 21, 2026 passed all 5 steps: frontend typecheck, frontend tests (479 passed, 1 skipped), frontend build, backend tests (1346 passed, 1 skipped, 108 real-browser tests deselected), extension unit tests.
- Not run: the full `python3 tools/check.py` with real-browser tests, including the updated `tests/test_streaks_browser.py`, because the build workspace could not download a test browser. Run the full check before merging, as `AGENTS.md` asks.

## Proposed gate row (for main, not added here)

| Gate | Owner check | Done when |
| --- | --- | --- |
| Daily streak chain (read-only) | Use Track's Streak details for one week with at least one quiet day | The streak survives one quiet day with a free pass, the text reads calmly, and the numbers match your saved focus and reviews |

## Still to do in W4-M1

- `streak_marks` migration and gate row for rest days, the 48-hour repair and exam or illness pauses.
- Today's card and Stats moved to the chain, then `/api/streaks` v2 with old fields kept one release.
- "Active days this term" once term dates exist; review sessions instead of single reviews once W3-M2 lands.
- `get_streak` registry entry when Phase 1 lands.
