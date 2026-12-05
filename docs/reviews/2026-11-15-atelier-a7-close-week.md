# Atelier A7 — Close week (S7)

November 15, 2026. Restyle-only slice; acceptance check added to G-12.

## What changed

- End-week preview, carryover choices and carryover preview are raised cards
  (880 px column, centred even inside the wide Week view).
- End-week preview: title with the week range, **Done / Unfinished** number tiles
  (from the existing preview snapshot), rows with the task on the left and a
  status pill on the right ("Planned … · Unfinished/Complete").
- Carryover choices: checkbox + title, date field on the right (stacks at narrow
  widths). Buttons by role: Close week and Review carryover in ink, Apply
  carryover in accent, Cancel as secondary.
- Files: `WeekActions.tsx`, `styles.css`.

## Differences from Figma, and gaps (not built)

- Figma merges ending the week and carryover into one dialog plus one page
  ("Close the week" with per-row day pickers and "Confirm carryover"). The app
  closes the week first and carries over from the closed week; merging the steps
  changes behaviour and the order of saved records. Not built.
- Per-row day dropdown with "Not carried": the app uses checkbox + date field.
- "Focused 6h 30m of 7h goal" tile and Edit goal: goals are new data.
- Keyboard: D (pick a day), Ctrl+Enter (confirm), Esc (back): new behaviour.

## Checks

- Screenshots of the three steps at 1440 light, 800 light, 640 dark (fresh
  instance per width); no overflow. [Evidence](evidence/2026-11-15-atelier-a5-a10/).
- Full check: passed on the final run after A10 (typecheck; 229 frontend tests; build; 1186 backend/browser passed, 1 skipped; 318 s). Earlier runs: see COMPLETED.

## Not verified

User acceptance (G-12 item).
