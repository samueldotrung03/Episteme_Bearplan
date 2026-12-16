# BearPlans design DNA: tokens and control map

The source of truth is the code: `frontend/src/styles.css` (Atelier tokens),
`frontend/src/glass.css` (glass and backdrop), `frontend/src/glassTheme.ts`,
`appearance.ts` (theme choice) and `motionPreference.ts` (glass motion). This file
records the values and the decisions behind them as of Dec 11, 2026 (Atelier look). If the code
disagrees, the code wins; update this file.

## Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-canvas` | `#fbf8f1` | `#16140f` | page, under the sky scene |
| `--color-surface` | `#fdfbf6` | `#1f1c16` | panels |
| `--color-surface-raised` | `#ffffff` | `#27231c` | cards, surface glass tint |
| `--color-surface-sunken` | `#efeae0` | `#2d2921` | wells, progress tracks |
| `--color-ink` | `#1b1a17` | `#efe9dc` | text, ink actions, selected day |
| `--color-ink-muted` | `#55524b` | `#b8b0a0` | secondary text |
| `--color-ink-inverse` | `#fbf8f1` | `#16140f` | text on ink |
| `--color-line` / `-strong` | ink 10 % / 18 % | parchment 12 % / 22 % | hairlines |
| `--color-accent` | `#1f4fb8` lapis | `#3d68d6` | fill of the one forward action |
| `--color-on-accent` | `#ffffff` | `#ffffff` | text on accent |
| `--color-accent-ink` | `#1f4fb8` | `#93adf0` | lapis as text, links, lines |
| `--color-accent-pale` | `#e6ecf8` | `#222b45` | pale lapis tint |
| `--color-accent-hover` / `-pressed` | not set | `#3862cc` / `#345cc4` | accent button states |
| `--color-accent-soft` | not set | lapis 28 % | text selection |
| `--color-accent-focus` / `-progress` | not set | `#93adf0` | focus ring, progress bars |
| `--color-sepia` | `#8b6b4a` | `#c7a67f` | sketch, notes |
| `--color-wood-100/200/400` | `#f3ebe0` `#e2d2bd` `#8b6b4a` | `#2e261c` `#6b5540` `#c7a67f` | events, history |
| `--color-warning` | `#c98a1b` | `#eec978` | caution |
| `--tree-pine` | `#2f6b4f` | `#6fa184` | forest pines (not the accent) |
| `--glass-pill` | `rgba(255,255,255,.62)` | `rgba(255,255,255,.13)` | resting tab pill and lens colour |

## Scale

- Space: `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-6` 24, `-8` 32, `-12` 48 px.
- Radius: `--radius-sm` 8, `--radius-md` 16, `--radius-pill` 999 px.
- Controls: `--size-control` 40, `--size-control-sm` 32; kit `lg` 48 px.
- Stroke: `--stroke-control` 1.5 px.

## Material recipes (in `glass.css`)

- **Scene:** `AtelierScene` (fixed, behind the page): sky gradient, haze, four slow
  clouds, a sepia sketch masked to empty margin, warm light upper left, grain.
  `body` paints only the canvas.
- **Frosted card:** `backdrop-filter: blur(24px) saturate(155%)`, a translucent
  wash, a thin white rim and a soft lifted shadow; `light-dark()` dims the wash and
  rim in dark.
- **Frosted app bar:** blur 20 px with saturation 170 % over a 62 % surface wash.
- **Frosted native field:** blur 12 px with saturation 160 %, a 62 % surface wash,
  a 1 px ink hairline, a white top highlight and a small lift.
- **Glass tab pill:** a translucent `--glass-pill`, a top-to-bottom white gradient,
  blur 10 px with saturation 180 %, a bright top rim and a faint lower edge. Tab
  tracks get a faint inset groove.
- **Day tile:** a 16 px rounded frosted tile showing the weekday (11 px, uppercase,
  muted), the date (20 px, 600), the month, a count badge and a Today accent dot.
  The selected tile is the ink pill the lens travels with.

## Control map by screen

- **Header:** `<nav aria-label="Main navigation">` with real links in
  `NavigationTrack` (`aria-current="page"`). A glass lens span slides to the current
  link and can be dragged; arrows, Home and End move between pages. Settings is a
  separate glass icon link with a gear.
- **Feed:** Run is an accent `GlassActionButton`; task rows are plain buttons.
- **Plan:**
  - Today/Week `GlassTabs`.
  - Projects (surface) and Add task (ink) buttons.
  - Add and edit forms use `GlassTextField` for titles and project names.
  - Today rows: a hover-revealed Start button and an Earlier/Later `GlassButtonGroup`.
  - Week: seven columns (container ≥ 52 rem) or day tiles.
  - Closed-week history is a `GlassSelect`.
  - Card start time is a `GlassDateReel` (time).
  - The planned-day date fields stay native.
  - End Week and Carry are surface buttons.
- **Track:**
  - `GlassSelect` for "Task to track", with Refresh at `lg` on the same line.
  - Tinted Start, Pause and Next buttons.
  - Duration and species stay native frosted pills.
- **Stats:**
  - Dashboard/Forest and Day range use `GlassTabs` (Day range at `sm`).
  - Projects is a small surface glass button with a chevron.
  - The filter row wraps.
  - Frosted stat cards; the forest frame has a sky wash.
  - History correction buttons are tinted.
- **Assistant:**
  - New chat (surface) and suggestion pills.
  - Search chats is a `GlassInput`.
  - Ask is an ink icon button; Stop is a surface icon button.
  - The model picker is a frosted native pill with a chevron.
  - No context or privacy lines and no footnote.
- **Settings:**
  - Appearance uses `GlassTabs` and an "Always animate glass" `Switch`.
  - Action buttons are tinted.
  - The course and calendar choices stay checkbox rows, because a Save button saves
    them.

## Decisions the user made (keep unless they change them)

- Dec 11, 2026: the Atelier look replaces warm paper, pine, gilt and Geist ("I want
  the Atelier — the one that we have been working on since yesterday").

- Glass goes on the live app, not only in a design file.
- Everything should look like glass, including the resting tab pills, which must not
  be solid white.
- On a wide window, Week shows the whole week rather than one day.
- Controls in one row line up on the same baseline.
- The nav pill slides and can be dragged between pages, like the tabs.
- Copy that repeats what the screen shows gets removed.
- Their own data is used for previews only on request, after a backup.
