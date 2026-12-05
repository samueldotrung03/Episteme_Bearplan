# Atelier A5 — Done (S5)

November 15, 2026. Restyle-only slice under the user's Nov 15 decision (no API,
schema or saved-data change); its acceptance check is added to G-12 ("can wait").

## What changed

- Projects has an **Active / Done** switch. Done lists completed work items from
  all projects (existing `GET /api/tasks`, using `completed_at`), grouped by the
  week they were completed, newest first; the first group is open. Each row shows
  a round ink check, the struck title, "Project · Parent", and **Reopen** (shown on
  hover/focus; always on touch), which uses the existing completion call through
  the app's shared `run` so Plan views refresh.
- Summary line "This week: N done"; empty, loading, load-error (Try again) and
  reopen-failed ("Your work is unchanged") states.
- Add task (button or Ctrl+N) switches Projects back to Active.
- Files: `frontend/src/Done.tsx` (new), `App.tsx`, `styles.css`,
  tests `Done.test.tsx` (new, 4 tests), `App.test.tsx` (one wait made specific:
  the new Done tab matched `findByText("Done")` before the task loaded).

## Differences from Figma, and gaps (not built)

- Figma shows Done in a Projects side panel over Today; the app's Projects is a
  full view (accepted in G-17), so Done is a tab there. No new behaviour.
- "· 45 min focused" in the summary: available from Stats days, not wired here
  (small follow-up; no new data).
- Keyboard hints "Enter reopen · P close": new behaviour, not built.
- Parent tasks are derived-complete and cannot be reopened directly, so Done lists
  work items (leaf tasks) only.

## Checks

- Screenshots at 1440 light, 800 light, 640 dark on a fresh seeded disposable
  instance; no horizontal overflow. Older-week groups could not be seeded (the
  service stamps `completed_at` itself); grouping across weeks is covered by
  `groupDone` unit tests. [Evidence](evidence/2026-11-15-atelier-a5-a10/).
- Full `python3 tools/check.py`: passed on the final run after A10 (typecheck; 229 frontend tests; build; 1186 backend/browser passed, 1 skipped; 318 s). Earlier runs: see COMPLETED.

## Not verified

User acceptance (G-12 item).
