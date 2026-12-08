# Dark palette from the nocturne logo and design DNA

December 5, 2026. Worktree `episteme_bearplan-21` at `f51ea69`. This change is not committed. No push and no pull request.

User: “I don't really like the current color combination in the dark view. Can you refine it and inherit the color combination from our logo and our design DNA.”

Verdict: **Pass** for implementation and automated checks. User visual acceptance of the gilt night look remains open.

## What changed

Dark tokens now come from `lotus-16a-gilded-nocturne.svg` (night `#0D0B0A` / `#1A1613`, gilt `#FFF5D4` / `#CC9B3B` / `#EEC978` / `#966A1A` / `#3F2E16`) and the design DNA (warm never grey; wood / ink / one accent; selected is ink not accent; text on accent). Light `:root` is unchanged. `frontend/src/appearance.ts` is unchanged. Both dark selectors stay in sync: `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }` and `:root[data-theme="dark"]`.

| File | Change |
| --- | --- |
| `frontend/src/styles.css` | Mapped every dark Atelier token, tree/bark tokens, and dark-only scrims/shadows (task-capture, drag-indicator, connection dialog, forest moon fill) to nocturne/gilt. Light `:root` left as `#f3efe9` / `#2f6b4f`. |
| `frontend/src/atelier-stats.css` | Dark glass, edge, selected wash, wood-700, toast. Charts still use `var(--color-ink)`, `var(--color-wood-400)`, `var(--color-accent)`. |
| `frontend/src/atelier-track.css` | Dark glass/edge and toast shadow. |
| `frontend/src/atelier-projects-drawer.css` | Dark glass-strong, scrim, drawer shadow. Light scrim `rgba(42, 36, 32, 0.28)` kept. |
| `frontend/src/atelier-calendar.css` | Dark selected wash and backdrop. Light backdrop kept. |
| `frontend/src/atelier-assistant.css` | Dark rail shadow and scrim. |
| `frontend/src/atelier-settings.css` | Dark connection-dialog shadow and backdrop. |
| `frontend/src/Forest.tsx` | Moon gradient stops `#fff5d4` / `#f7e3aa` / `#eec978`. Moon is dark-only. |
| `frontend/src/darkPalette.test.ts` | New Vitest: light tokens frozen, both dark blocks identical, WCAG AA, leftover cool/grey hex gone, chart DNA, moon gilt. |
| `tests/test_dark_palette_browser.py` | New e2e: Appearance=Dark, System+`color_scheme=dark`, and Appearance=Light under dark OS all resolve the expected canvas/ink/accent/wood-400. |
| `docs/reviews/evidence/2026-12-05-dark-palette-from-logo/` | Playwright before/after plus live click-through screenshots. |

No layout, copy, behaviour, API, schema, or saved-data changes.

## Palette table

Logo source: `frontend/src/assets/logos/lotus-16a-gilded-nocturne.svg`. DNA: `/tmp/bp-briefs/design/designdna.md` (warm never grey; selected is dark not coloured; one accent; charts: ink series, wood comparison, accent highlight). Contrast is WCAG relative luminance, new colour vs its typical dark surface.

| Token | Old dark | New dark | Source | Contrast vs canvas `#0d0b0a` |
| --- | --- | --- | --- | --- |
| `--color-canvas` | `#171513` | `#0d0b0a` | Logo night mid | — |
| `--color-surface` | `#1f1c19` | `#1a1613` | Logo night center | — |
| `--color-surface-raised` | `#27231f` | `#241c14` | DNA wood, stepped from night | — |
| `--color-surface-sunken` | `#2f2a25` | `#2c2318` | DNA wood, stepped from night | — |
| `--color-ink` | `#f1ece6` | `#fff5d4` | Logo gilt highlight | **18.01** body |
| `--color-ink-muted` | `#ab9f94` | `#d4b878` | Logo gilt mid, DNA secondary | **10.22** body (8.03 on sunken) |
| `--color-ink-inverse` | `#1b1815` | `#0d0b0a` | Logo night (text on selected/accent) | **7.37** on accent; **18.01** on ink |
| `--color-line` | `rgba(241,236,230,0.12)` | `rgba(255,245,212,0.14)` | Logo gilt at low alpha | UI |
| `--color-line-strong` | `rgba(241,236,230,0.24)` | `rgba(255,245,212,0.24)` | Logo gilt at low alpha | UI |
| `--color-accent` | `#5fae86` | `#5fae86` | Existing single accent, kept | **7.37** UI/large |
| `--color-on-accent` | `#0e1a13` | `#0d0b0a` | DNA text-on-accent; logo night | **7.37** body on accent |
| `--color-wood-100` | `#3b3024` | `#3f2e16` | Logo wood stop | Ink on it **11.94** |
| `--color-wood-200` | `#6b5641` | `#966a1a` | Logo gold gradient stop | **4.09** large/UI (soil, not body) |
| `--color-wood-400` | `#c9a072` | `#cc9b3b` | Logo gilt | **7.78** large/UI |
| `--color-warning` | `#e0a64a` | `#eec978` | Logo gilt mid | **12.40** |
| `--color-glass` | `rgba(31,28,25,0.72)` | `rgba(26,22,19,0.72)` | Logo night center | — |
| `--border` | `#3a342e` | `#3f2e16` | Logo wood | — |
| `--error` | `#ff8a8f` | `#e8897a` | Warm coral on night | **7.75** |
| `--tree-ground` | `#3a342e` | `#3f2e16` | Logo wood | — |
| `--tree-pine-bark` / oak bark | `#c4a27a` | `#c79738` | Logo gilt bark | — |
| `--stats-wood-700` | `#d9b98f` | `#f0ce82` | Logo gilt | **12.96** |
| `--stats-state-selected` | `rgba(255,255,255,0.12)` | `rgba(255,245,212,0.12)` | Logo gilt wash | UI |
| Dark scrim / shadow | `rgba(0,0,0,…)` | `rgb(13 11 10 / 55%)` or `/ 45%` | Logo night | — |
| Forest moon fill / gradient | `#f7f1e4` / paper greys | `#fff5d4` / `#f7e3aa` / `#eec978` | Logo gilt | Dark-only |

Measured ratios used in `frontend/src/darkPalette.test.ts` (ink and muted ≥ 4.5:1 on every surface; accent and wood-400 ≥ 3:1; on-accent on accent ≥ 4.5:1).

Selected nav/day pills use `--color-ink` fill and `--color-ink-inverse` text. In dark that is ivory gilt on night, not the green accent. That is the DNA rule “selected is dark not coloured” applied to a night canvas.

Charts: `.atelier-stats-bar` is `--color-ink`; `.is-today` is `--color-accent`; `.is-goal` is `--color-wood-400`. Those roles now read as gilt / wood / one accent on the nocturne canvas.

## Decisions

- Keep the existing dark accent `#5fae86`. The task asked to keep the one highlight; DNA forbids a second accent.
- Keep the duplicated dark selector blocks. `appearance.ts` is not part of this slice.
- Lift `--color-wood-200` to logo `#966a1a` so forest soil meets 3:1 (measured 4.09:1). It is not body text.
- Moon SVG stops live in `Forest.tsx` because that gradient is not a CSS token. Light screenshots stayed byte-identical.

## Verification

macOS. Disposable data `/tmp/bearplans-dark-palette.GEMonu`. Launch: `BEARPLANS_DATA_DIR=… BEARPLANS_SECRETS_FILE=…/missing.secrets.env python3 launch.py --port 8803 --no-browser`. Schema from a fresh data folder. Seeded project Studio and three leaf tasks.

### Live click-through (port 8803)

Settings → Appearance = Dark, then Feed, Today, Week, Projects drawer, Track, Stats Dashboard, Forest, Assistant. Then Appearance = Light, Feed and Week.

Dark is nocturne canvas, gilt titles, wood cards, ivory selected pills, green only on Start/Run. Light is the original paper / dark-ink / wood look.

Click-through PNGs: `clickthrough-*-dark.png` and `clickthrough-*-light.png` in the evidence folder.

### Before / after (Playwright, 1440×900)

`TAG=before` then `TAG=after` via `/tmp/bp-dark-palette-shots.py` against the same disposable instance.

`cmp` on light Feed, Week, Stats, Assistant: **byte-identical** before vs after.

Every dark PNG changed: Feed (Appearance=Dark and System dark), Today, Week, Projects, Track, Stats, Forest, Assistant, Settings.

### Contrast

See the table. Body copy (ink, muted) ≥ 4.5:1 on canvas/surface/raised/sunken. Large/UI (accent, wood-400, warning, error) ≥ 3:1. Text on accent 7.37:1.

### Automated tests

`frontend/src/darkPalette.test.ts` — six Vitest cases.

`tests/test_dark_palette_browser.py` — Appearance=Dark tokens `#0d0b0a` / `#fff5d4` / `#5fae86` / `#cc9b3b`; System dark the same; Appearance=Light under `color_scheme=dark` stays `#f3efe9` / `#2a2420` / `#2f6b4f` / `#b98f63`.

No existing test was deleted, skipped, or weakened.

### `python3 tools/check.py`

Worktree `.venv` needed `pytest` from `requirements-dev.lock` (frontend-only venv had been created earlier). First full run failed immediately: `No module named pytest`. After `pip install -r requirements-dev.lock`:

```
python3 tools/check.py
BearPlans checks (full); disposable data: /var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-check-pt30iu99/data
PASS            frontend typecheck       0.5s
PASS            frontend tests          15.9s — 368 passed | 1 skipped (369)
PASS            frontend build           0.8s
PASS            backend tests          388.9s — 1214 passed, 1 skipped in 388.11s (0:06:28)
check: all 4 steps passed in 406.1s
```

The known flake `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry` did not fail. The new e2e is in the 1214.

## Evidence

Directory: `docs/reviews/evidence/2026-12-05-dark-palette-from-logo/`

Before/after (required): `feed-dark-before.png` / `feed-dark-after.png`, `week-dark-before.png` / `week-dark-after.png`, `stats-dark-before.png` / `stats-dark-after.png`, `assistant-dark-before.png` / `assistant-dark-after.png`. Light counterparts are byte-identical.

Also: `today-dark-*`, `track-dark-*`, `projects-dark-*`, `settings-dark-*`, `stats-forest-dark-*`, `feed-system-dark-*`, plus live `clickthrough-*` shots.

## Open

- User visual acceptance of gilt night vs the previous cooler brown. Restyle-only; the consolidating step should append this check to G-12 rather than a new blocking gate.
- Empty Forest has no isometric plot, so the gilt moon is not on screen until a tree exists (existing behaviour).
- `--color-wood-200` at 4.09:1 is for soil/secondary marks, not body copy.

## Suggested commit message

```
style(frontend): retune dark palette from nocturne logo and DNA

Map existing dark tokens to lotus-16a night and gilt (canvas #0d0b0a,
ink #fff5d4, wood #cc9b3b). Keep the single accent, both dark selectors
in sync, and the light theme unchanged.
```
