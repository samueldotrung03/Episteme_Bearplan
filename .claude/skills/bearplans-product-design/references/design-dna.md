# BearPlans design DNA: tokens and control map

The source of truth is the code: `frontend/src/styles.css` (Atelier tokens),
`frontend/src/glass.css` (glass and backdrop) and `frontend/src/glassTheme.ts`. This
file records the values and the decisions behind them as of Dec 8, 2026. If the code
disagrees, the code wins; update this file.

## Colour tokens

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--color-canvas` | `#f3efe9` | `#171513` | page |
| `--color-surface` | `#fbf9f6` | `#1f1c19` | panels |
| `--color-surface-raised` | `#ffffff` | `#27231f` | cards, surface glass tint |
| `--color-surface-sunken` | `#eae4db` | `#2f2a25` | wells, progress tracks |
| `--color-ink` | `#2a2420` | `#f1ece6` | text, ink actions, selected day |
| `--color-ink-muted` | `#6e645b` | `#ab9f94` | secondary text |
| `--color-ink-inverse` | `#fbf9f6` | `#1b1815` | text on ink |
| `--color-line` / `-strong` | ink 10 % / 18 % | ivory 12 % / 24 % | hairlines |
| `--color-accent` | `#2f6b4f` pine | `#5fae86` | the one forward action |
| `--color-wood-100/200/400` | `#f1e6d6` `#e3cfb3` `#b98f63` | `#3b3024` `#6b5641` `#c9a072` | events, history |
| `--color-warning` | `#c98a1b` | `#e0a64a` | caution |
| `--glass-pill` | `rgba(255,255,255,.62)` | `rgba(255,255,255,.13)` | resting tab pill and lens colour |

## Scale

- Space: `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-6` 24, `-8` 32, `-12` 48 px.
- Radius: `--radius-sm` 8, `--radius-md` 16, `--radius-pill` 999 px.
- Controls: `--size-control` 40, `--size-control-sm` 32; kit `lg` 48 px.
- Stroke: `--stroke-control` 1.5 px.

## Material recipes (in `glass.css`)

- **Ambient backdrop:** four soft radial gradients (sage, ochre, clay, sage) with
  `background-attachment: fixed`, kept faint so text contrast is unchanged.
- **Frosted card:** `backdrop-filter: blur(24px) saturate(170%)`, a translucent
  surface wash, a white inner rim and a soft lifted shadow. Dark mode swaps in an
  ivory rim and a black shadow.
- **Frosted native field:** blur 12 px with saturation 160 %, a 62 % surface wash,
  a 1 px ink hairline, a white top highlight and a small lift.
- **Glass tab pill:** a translucent `--glass-pill`, a top-to-bottom white gradient,
  blur 10 px with saturation 180 %, a bright top rim and a faint lower edge. Tab
  tracks get a faint inset groove.
- **Day tile:** a 16 px rounded frosted tile showing the weekday (11 px, uppercase,
  muted), the date (20 px, 600), the month, a count badge and a Today accent dot.
  The selected tile is the ink pill the lens travels with.

## Control map by screen

- **Header:** a nav `tablist` of links with `GlassLens` that can be dragged between
  pages. Settings is a glass icon button.
- **Feed:** tinted Run and Start buttons.
- **Plan:**
  - Today/Week `GlassTabs`.
  - Projects (surface) and Add task (ink) buttons.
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

- Glass goes on the live app, not only in a design file.
- Everything should look like glass, including the resting tab pills, which must not
  be solid white.
- On a wide window, Week shows the whole week rather than one day.
- Controls in one row line up on the same baseline.
- The nav pill slides and can be dragged between pages, like the tabs.
- Copy that repeats what the screen shows gets removed.
- Their own data is used for previews only on request, after a backup.
