---
name: bearplans-product-design
description: BearPlans product design DNA for the live React app. It covers the Atelier look (daylight canvas, lapis accent, sepia, Inter, a quiet sky scene, warm night in dark), the spacing scale, Liquid Glass controls, frosted panels and the ambient backdrop. Use when designing, restyling, refining or reviewing any BearPlans screen or control in code, when the user annotates the running app and asks to refine it, or when adding a new control. It works together with the liquid-glass skill, which says which kit component to use and how to install it. Not for backend work, Figma-only tickets (use bearplans-design) or assistant write actions.
---

# BearPlans product design

BearPlans is a calm, local-first planner for one student, in the Atelier look the
user chose on Dec 11, 2026: a daylight canvas under a quiet sky, dark ink text, one
lapis action at a time, sepia notes, and real glass on the things you touch. This skill is the design
DNA for the live app (`frontend/`). Pair it with the **liquid-glass** skill. That
skill picks the kit component; this one says how it looks and behaves in BearPlans.

Before changing files, read `AGENTS.md`, `docs/PROGRESS.md` (latest pass notes) and
the files you will touch. The user owns commits: stage only your own files and
leave Codex's uncommitted work alone.

## The DNA in one screen

- **Canvas:** daylight (`--color-canvas #fbf8f1`) under the Atelier scene
  (`AtelierScene.tsx`, `atelier-scene.css`): a pale sky with slow clouds, one warm
  light from the upper left and faint grain; a night sky with a dim lamp in dark.
  Clouds stop under Reduce Motion. A sepia sketch exists but is masked to empty
  margin beside the page column, so on the full-width live pages it shows only on
  very wide displays. Glass needs something behind it to bend.
- **Ink:** text and the primary dark actions use `--color-ink #1b1a17`; secondary
  text uses `--color-ink-muted #55524b`. Never pure black or grey.
- **One accent:** lapis. `--color-accent` (`#1f4fb8` light, `#3d68d6` dark, white
  text on it) fills the one action that moves work forward (Next task, Start
  focused task). Lapis used as text or lines is `--color-accent-ink` (`#1f4fb8` /
  `#93adf0`); `--color-accent-pale` is the pale tint. It never decorates.
- **Sepia and wood:** `--color-sepia` and `--color-wood-100/200/400` (sepia tints)
  for calendar events, history and warmth. Forest trees keep their own pine
  (`--tree-pine`), never the accent.
- **Type:** Inter Variable, bundled locally. Page titles 40 px (30 px under
  640 px); 15 px task titles, 13 px context and controls, 12 px meta. IM Fell
  English italic (`--font-note`, bundled) only for short notes and captions, which
  never end with a period.
- **Space:** 4, 8, 12, 16, 24, 32 and 48 px (`--space-*`). Separate glass buttons
  sit 8 px apart.
- **Radius:** 8 px for small cards and rows, 16 px for panels and day tiles, and a
  full pill for every control.
- **Control heights:** 32 px (`sm`), 40 px (default) and 48 px (`lg`). A row that
  holds a GlassSelect or GlassSearch is 48 px, and its buttons take `lg`.
- **Motion:** restrained. The kit's glass springs are the motion. By default the
  app follows the Mac's Reduce Motion setting. "Always animate glass" in Settings →
  Appearance (`src/motionPreference.ts`) lets the user opt in anyway.
- **Dark is the atelier at night:** warm canvas `#16140f`, parchment ink, and
  panels as transparent gray glass. Paint a see-through panel fill as a
  `background-image`, never a `background-color`: kit glass tints itself with the
  first background-color behind it and ignores alpha, so a translucent white fill
  turns the glass on it near-white.
- **Light first, then dark.** Every rule you add needs a
  `:root[data-theme="dark"]` variant and a `prefers-color-scheme` variant. The saved
  choice and the resolved theme live in `src/appearance.ts`.
- **Copy:** short and plain. Drop lines that only restate what the screen already
  shows. The user removed the Assistant's context line, privacy line, "runs on this
  laptop" and footnote for this reason.

Full token values and the per-screen control map are in
`references/design-dna.md`.

## Glass: what gets which material

| Thing | Treatment | How |
| --- | --- | --- |
| Primary action (Add task, Ask) | Tinted glass in ink | `<TintedButton tone="ink">` |
| The forward action (Next, Start focus) | Tinted glass in the accent | `<TintedButton tone="accent">` |
| Secondary actions (Refresh, Cancel, End Week) | Tinted glass on a raised surface | `<TintedButton tone="surface">` |
| 2–5 choices in a view (Today/Week, Day range, Appearance) | `GlassTabs`, `highlightClassName={GLASS_HIGHLIGHT}` | resting pill is frosted (`--glass-pill`) |
| Page navigation | `<nav>` of real links in `NavigationTrack`, with its own glass lens span | `aria-current="page"`; links need `draggable={false}`; Settings is a separate link |
| Week day picker | Own `role="tablist"` + `GlassLens` + `data-glass-highlight` span | tabs with `aria-selected` |
| A value from a list (Task to track, Closed-week history) | `GlassSelect` | one per screen where possible |
| Task titles and project names | `GlassTextField` (`src/GlassTextField.tsx`) | keep `<label htmlFor>` and `id` |
| Token and chat search | kit `GlassInput` | needs a `clearLabel` |
| Related actions on one thing (Earlier / Later) | `GlassButtonGroup` with `GLASS_SURFACE` | disabled items use `aria-disabled` |
| A near time (event start) | `GlassDateReel mode="time" minuteStep={5}` | far or any-week dates stay native |
| On/off that applies at once | kit `Switch` | saved-with-a-button choices stay checkboxes |
| Panels, cards, tiles, composer | **Frosted CSS, not kit glass**: blur 24 px with saturation 155 %, a white rim and a soft lift | shared rule in `glass.css` |
| Native fields kept native | Frosted pill (blur 12 px, 62 % surface wash) | e.g. Stats project search, Track duration and species, Assistant model |

Wrappers live in `src/TintedButton.tsx` and `src/glassTheme.ts`. Use them rather
than writing `bg-*` classes by hand.

### BearPlans' deliberate departures from the kit's own rules

- **Panels are frosted.** The kit says to keep panels plain. BearPlans asks for
  frosted cards (Stats, Forest, Today, week cards, Track timer, composer, Settings
  rows) over the ambient backdrop. Do this with CSS `backdrop-filter`. Never wrap a
  layout box in `GlassCard`.
- **Nav slides a lens.** The kit says tabs are not for page navigation. The user
  wants the pill to slide and drag between pages, so the nav keeps real links (no
  tab roles) and `NavigationTrack` draws one `GlassLayer` lens behind them.
- **Motion override.** The kit says to add no motion guard. BearPlans answers the
  kit's reduced-motion query only when the user turns on "Always animate glass".

## How to build it in this codebase

1. **Never edit `src/components/liquid-glass/`.** Customise through props,
   `className` and CSS only. Import non-index components from their own file
   (`@/components/liquid-glass/glass-select`, `controls/Switch`, and so on). The
   vendored copy matches `~/.claude/vendor/liquid-glass-design_clone` at `476bd84`
   (see `LIQUID_GLASS.md`); `GlassLens` takes an `orientation` prop.
2. **Old CSS must skip kit elements.** Unlayered app CSS beats the kit's layered
   Tailwind. Any app rule that styles `button`, `input` or a reused class must use
   `:not([data-slot])`, or it will flatten the glass's padding, background or
   box-sizing. `:not([data-slot])` also raises the rule's specificity, so it can
   override an equal-weight screen rule that loads earlier (it broke the Profile
   tabs).
3. **Where styles go.** Put shared glass and DNA rules in `src/glass.css` (loaded
   last; Tailwind scans all of `src`). Put screen-specific rules in that screen's
   `atelier-*.css`. If a rule loses on specificity, check for an older rule in
   `styles.css` first (for example, Refresh was pinned by an old
   `align-self: flex-start`).
4. **Keep the roles honest.**
   - `GlassTabs` are `radiogroup`/`radio` with `aria-checked`. Hand-built tablists
     (day picker, Profile sections) are `tablist`/`tab` with `aria-selected`. Page
     navigation is links with `aria-current="page"`.
   - A GlassSelect is a `combobox` whose options sit in a listbox popup. jsdom tests
     query those options with `{ hidden: true }`.
   - Keep keyboard shortcuts away from open pickers: `isField()` in Countdown skips
     `[role=combobox]` and `[role=listbox]`.
5. **Let layout follow its container.** Week shows all seven columns when the
   planner itself is at least 52 rem wide (container query), and frosted day tiles
   below that. Rows wrap rather than clip: the Stats filters wrap instead of cutting
   off Day range.
6. **jsdom stubs** for ResizeObserver, Web Animations and matchMedia live in
   `src/test-setup.ts`. Add any new browser API stub there, not in single tests.

## Checking your work

- From `frontend/`, run `npx tsc --noEmit`, `npx vitest run` (all must pass) and
  `npm run build`.
- Launch with a throwaway `BEARPLANS_DATA_DIR`. Use the real data folder only when
  the user asks, and only after a SQLite backup-API copy. `launch.py` serves
  `frontend/dist`, so restart it after every build and wait for the old process to
  exit.
- Reload the browser pane after a restart. It keeps serving the old hashed CSS
  until then, and its screenshots go stale while the pane is hidden. Confirm with
  DOM checks such as computed style, bounding boxes and roles.
- Look at light and dark, and at about 640 px, 800 px and 1200 px or wider.
- Record each pass in `docs/PROGRESS.md` and `docs/COMPLETED.md`. Say what you did
  not see with your own eyes.
