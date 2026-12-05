# Atelier A9 — Settings (S10)

November 15, 2026. Restyle-only slice; acceptance check added to G-12.

## What changed

- Settings is an open page (880 px) with the Atelier title and a quiet
  "‹ Back to work" button.
- bCourses and Google are cards with a wood icon tile (book, calendar), title and
  status line; their existing actions, messages and course panel are unchanged.
- New icons: `assets/atelier/calendar.svg`, `book.svg`.
- Files: `App.tsx`, `ConnectionPanels.tsx`, `styles.css`, the two icons.

## Differences from Figma, and gaps (not built)

- Left navigation (Connections, Assistant, Data): only Connections exists today.
- S10d Assistant settings (model running / not installed / changed) and S10e Data
  (export, data-folder path, delete): new behaviour.
- Connection rows that drill into separate Google / bCourses pages with
  calendar and course lists: the app shows controls inline; separate pages are a
  navigation change, not built.
- S12 Disconnect flows and S13 "New from bCourses": new behaviour/data.

## Checks

- Screenshots at 1440 light, 800 light, 640 dark; no overflow.
  [Evidence](evidence/2026-11-15-atelier-a5-a10/).
- Full check: passed on the final run after A10 (typecheck; 229 frontend tests; build; 1186 backend/browser passed, 1 skipped; 318 s). Earlier runs: see COMPLETED.

## Not verified

User acceptance (G-12 item). Real Google/bCourses accounts (G-08/G-09 stay
accepted as unverified).
