# Two prototypes side by side (Dec 11)

The open decision in [PROGRESS.md](../PROGRESS.md): keep BearPlans' own palette (warm paper, pine, gilt in dark, Geist), or adopt the atelier skill's look (daylight canvas, lapis, sepia, Inter). This puts the two design prototypes next to each other on the same screens.

- **Codex, Dec 8:** `~/.codex/visualizations/2026/12/09/01a2582e-…/bearplans-liquid-glass-refined/` (the latest of its four previews). Served locally on port 5190 to capture it.
- **Atelier, Dec 11:** `prototypes/liquid-glass-atelier/` at `90cf3b2` plus the dark-glass fix below.

All captures are 1280 × 800, sample data, taken in the browser pane. The Codex sample week is Dec 4; the atelier's is Dec 10, so the content differs.

## Feed

| Codex | Atelier |
| --- | --- |
| ![Codex Feed](2026-12-11-prototype-comparison/codex-feed-light.jpg) | ![Atelier Feed](2026-12-11-prototype-comparison/atelier-feed-light.jpg) |

## Plan › Today

| Codex | Atelier |
| --- | --- |
| ![Codex Today](2026-12-11-prototype-comparison/codex-plan-light.jpg) | ![Atelier Today](2026-12-11-prototype-comparison/atelier-plan-light.jpg) |

## Track (no session running)

| Codex | Atelier |
| --- | --- |
| ![Codex Track](2026-12-11-prototype-comparison/codex-track-light.jpg) | ![Atelier Track](2026-12-11-prototype-comparison/atelier-track-light.jpg) |

## Projects

| Codex | Atelier |
| --- | --- |
| ![Codex Projects](2026-12-11-prototype-comparison/codex-projects-light.jpg) | ![Atelier Projects](2026-12-11-prototype-comparison/atelier-projects-light.jpg) |

## Dark

| Codex | Atelier |
| --- | --- |
| ![Codex Feed, dark](2026-12-11-prototype-comparison/codex-feed-dark.jpg) | ![Atelier Feed, dark](2026-12-11-prototype-comparison/atelier-feed-dark.jpg) |
| ![Codex Today, dark](2026-12-11-prototype-comparison/codex-plan-dark.jpg) | ![Atelier Today, dark](2026-12-11-prototype-comparison/atelier-plan-dark.jpg) |

## How they differ

| | Codex, Dec 8 | Atelier, Dec 11 |
| --- | --- | --- |
| Page | Warm paper `#f5f0e9`, cream cards `#fffdf9`, no background scene | Daylight canvas `#fbf8f1` under a slow sky with clouds and a sepia sketch layer on the right |
| Accent | Pine `#2f6b4f` for links and streak days; a tan “wood” band `#f2e5d3` marks earlier unfinished work | Lapis `#1f4fb8`, full strength only on the main action; sepia for margin notes |
| Text | Geist; headings 43.5 px at weight 650, small-caps labels above them (“FRIDAY, DECEMBER 4”) | Inter; headings 26 px at weight 600; IM Fell English italic for short notes |
| Glass | Only the Plan switcher, Active / Done and Add task. The top nav is a solid dark pill; cards are opaque with a soft shadow | Top nav, every button, the focal cards (Sync, streak), frosted panels, the live focus bar |
| Dark | Near-black `#0d0b0a`, cream text `#fff5d4`, gold accent `#f5c451`: strong contrast, quite loud | Warm night `#16140f`, parchment text, transparent gray glass panels, lighter lapis: softer |
| Scope | Feed, Plan (Today, Week, Projects), a sample Track timer, a light / dark switch | Feed, Plan, Track, Projects, Stats with Forest, Assistant, Settings, four states per screen, the live bar and its motions |

**What the Codex one does better.** It reads faster: big headings, the date label above them, and opaque cards give a clear order on every screen. Nothing moves behind the content. Its palette is the live app's, logo included, so choosing it means no palette work in `frontend/`.

**What the atelier one does better.** It feels more like Liquid Glass, which was the brief: glass on the controls and focal cards, a calm scene behind them, and motion that explains what happened (the flight into the live bar, the pop when a session ends). It covers far more of the app, so more of the decision can be judged on real screens.

**Problems the side-by-side shows in the atelier one.**
- The sketch layer always sits behind the right column. On Plan › Today its mirror-writing note runs into the Today / Week switch, and the compass circle cuts through the streak card. It is quiet, but it competes with the content it is meant to lead to.
- Headings are small for a page title (26 px against Codex's 43.5 px), so the top of each screen is less clear.
- Found and fixed while capturing: in Dark, the kit tints glass with the first background colour behind it and treats a see-through one as solid. The 6% white panels made the Earlier / Later buttons and the chat search box nearly white. Panels now paint that gray as a background image (same look), so glass on them sees the dark page.

## Decision

The user chose the Atelier look (Dec 11): “I want the Atelier — the one that we have been working on since yesterday.” The recommendation below was not taken; its last paragraph (drop the sketch from behind content, larger headings) still applies to the atelier look.

## Recommendation (before the decision)

Keep BearPlans' palette and type (warm paper, pine, gilt in dark, Geist), and bring over the atelier's structure: glass on navigation, controls and one focal card per screen, the live focus bar and its motions, the read receipt, and the larger set of screens. Drop the sketch layer or keep it to empty space only, and use the Codex heading scale. The palette is the part most tied to the brand and the live app; the glass and motion are the part that makes the atelier one feel new, and they don't depend on lapis.

If the atelier's colour is what you like, the other way also works: keep lapis and Inter, but still drop the sketch from behind content and enlarge the headings.
