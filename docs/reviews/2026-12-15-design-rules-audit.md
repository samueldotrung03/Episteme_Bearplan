# Design rules audit (Dec 15, 2026)

The live app on `main` (`7298f8e`, plus the Stats streak fix) checked against
[DESIGN_RULES.md](../../DESIGN_RULES.md). Read-only, with disposable sample data, at 390 px (touch) and 1280 px, light and dark.

## Blocking rules

| Rule | Result | Findings |
| --- | --- | --- |
| Touch targets 44 x 44 | **Fail** | At 390 px, 222 of 267 controls are under 44 px with no larger hit area. Bottom-bar tabs are 28 px tall and the gear is 46x32. Segmented controls (Today/Week, Active/Done, Dashboard/Forest, theme, Settings panes) are 32 px. Checkboxes are 22 px (18 px in Week), Week day tabs 48x32. Row pills (Start tracking, Edit, Add subtask) are 28 px and "Move or remove" 22–24 px. 40 px glass buttons are 4 px short. |
| Contrast 4.5:1 / 3:1 | **Fail** | Inactive nav and segment labels (#737373 on glass): 3.7–3.97 light, 4.0–4.33 dark, about 40 labels. Stats weekday labels `.ins-day`: 2.56 light, 2.8–3.1 dark. Appearance caption: 3.07 dark. "Open week": 4.08. `.track-caption`: 4.19. Glass checkbox edge: about 1.9 (needs 3). Frosted input edges about 1–1.4 (not verifiable on canvas glass). |
| Visible keyboard focus | **Fail** | Kit glass action buttons show no focus ring: the gear, Add task, Start, Edit, Rename, Sync, End Week, and the Stats selects (36 of 63 tab stops on Projects). Plan › Week has 8 backward jumps in tab order. |
| Text at 200% | Partly | Sizes are in px, so the user's text size is ignored. Browser zoom to 200% shows no clipping; CSS `zoom:2` at 1280 breaks Week columns mid-word. |
| Control names and alt text | Pass | 0 unnamed controls, no `<img>` elements. Minor: "Sync Sync" name. |
| Reduced motion | Pass | The sky's clouds stop and stay still. |

## Other rules

- **Body text 16 px:** 599 of 615 text nodes at 390 px are 12–15 px; 7 are 11 px (`.ins-day`).
- **Tab bar 3–5 tabs:** 6 tabs; Settings is a separate gear.
- **8 px between glass buttons:** Projects row actions are 6 px apart.
- **No glass on glass:** Sync button inside its glass host on Feed and Connections.
- **Safe areas:** `index.html` lacks `viewport-fit=cover`, so `env(safe-area-inset-*)` in `atelier-frame.css` stays 0 on iPhone.
- **Dialogs:** order and verbs are right; Escape does not close the New task dialog. Disconnect and Delete ask first (read in code).
- **Colour-only meaning:** pass (streak checks and labels, chart values).

## Fix groups

- **Invisible:** larger hit areas via `::before`, one `[data-glass-host]:focus-visible` ring rule (no kit edit), `viewport-fit=cover`, Escape on New task, the "Sync Sync" name, Week tab order, 8 px row-action gap.
- **Visible changes to the 5180 look:** 44 px pills, segmented controls, checkboxes and bottom bar; 16 px body text and rem sizing; a 5-tab bar; darker inactive labels, `.ins-day` and sepia captions.

Not measured: contrast over the moving sky, screen-reader reading order, real-device safe areas, error and progress states.
