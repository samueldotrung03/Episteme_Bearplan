# Atelier A6 — Track (S6)

November 15, 2026. Restyle-only slice; acceptance check added to G-12.

## What changed

- Track is an open page on the canvas (no outer box) with the Atelier title.
- **Ready**: one raised card with the task context, title, a "Ready" eyebrow, a
  large countdown preview of the chosen duration (e.g. 30:00 from the task
  estimate), an empty progress line, then the task / duration / tree fields and a
  centred Start countdown.
- **Running / Paused / Needs review**: the same card with a "Focusing" (accent),
  "Paused" or "Needs review" eyebrow, the large live countdown, and a progress
  line of elapsed time; controls centred. The visual preview and eyebrow are
  `aria-hidden`; the existing timer, labels and status text are unchanged.
- Streak, tree shop, forest and the saved-session card stay below (user asked
  Nov 14 for Track to use the width); the forest is simplified in A8.
- Files: `Countdown.tsx`, `styles.css`.

## Differences from Figma, and gaps (not built)

- Figma Track has only the timer card and a compact streak row; the full streak,
  shop and forest remain (removing or moving them would change where existing
  features live; browser tests and the user's Nov 14 request rely on them).
- Keyboard hints "Enter start · Space pause · Esc back to Today": new behaviour.
- "Finished · marked done" and "running · next task": completing a task from
  Track and suggesting the next task are new behaviour (Track's rule today:
  complete the task separately in Plan).
- "No weekly goal" and goal text: goals do not exist (new data).
- Duration as a "30 min" dropdown pill: kept as the number field.

## Checks

- Screenshots: ready, running, paused, saved at 1440 light, 800 light, 640 dark;
  no overflow. [Evidence](evidence/2026-11-15-atelier-a5-a10/).
- Full check: passed on the final run after A10 (typecheck; 229 frontend tests; build; 1186 backend/browser passed, 1 skipped; 318 s). Earlier runs: see COMPLETED.

## Not verified

User acceptance (G-12 item).
