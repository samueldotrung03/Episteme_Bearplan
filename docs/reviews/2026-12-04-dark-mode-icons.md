# Dark-mode logos and icons

December 4, 2026. Worktree `episteme_bearplan-12`. This change is not committed. No push and no pull request.

## What changed

Brand logos and the tab favicon follow the **effective** theme: an in-app Light or Dark choice wins; System follows `prefers-color-scheme`. The choice updates live when Appearance changes or the device theme changes, without a reload.

| File | Change |
| --- | --- |
| `frontend/src/appearance.ts` | `resolvedAppearance()`, `systemPrefersDark()`, `brandLogoUrl()`, `syncFavicon()`, `useResolvedAppearance()` (one store). `applyAppearance` / `installAppearance` always watch `matchMedia` so System swaps live. |
| `frontend/src/App.tsx` | Header mark is a `BrandMark` child that picks `PRIMARY_BRAND_LOGOS[theme]`. Keep-draft focus uses `queueMicrotask` (see decision below). |
| `frontend/index.html` | Early script still sets `data-theme`. For a saved Light/Dark choice it keeps the matching favicon link and drops the media query so the first paint is not the OS theme. |
| `frontend/src/styles.css` | `.icon` uses `mask-mode: alpha` so Atelier strokes (`#2A2420`) stay opaque masks. `.app-brand-logo` is `display: block` on the `<img>`. |
| `frontend/src/atelier-track.css` | Excluded-time hatch is a `currentColor` alpha mask instead of a light-only `#2A2420` bitmap plus `filter: invert(1)` in dark. |
| `frontend/src/atelier-done-badges.css` | `mask-mode: alpha` on chevron and alert masks. |
| `frontend/src/test-setup.ts` | `matchMedia` polyfill when jsdom has none. |
| `frontend/src/appearance.test.tsx` | New: explicit vs system, Dark on light / Light on dark, live system swap, live Appearance without reload, favicon create/collapse. |
| `frontend/src/BrandLogos.test.tsx` | Asserts an `<img>` (no `<picture>`) and a live Dark swap. |

No new artwork. Existing primary marks: `lotus-16a-gilded-nocturne` (dark), `lotus-16b-ivory-gilded` (light).

## Decisions

- Favicon cannot use CSS media queries for an in-app Light/Dark choice, so JS keeps a single `link[rel=icon]`. System still uses the two media links until `installAppearance` runs.
- `BrandMark` owns `useResolvedAppearance` so App does not re-render on every system theme event.
- Keep-draft used `requestAnimationFrame` to restore focus. Replacing `<picture><source media>` with a plain `<img>` made the Projects drawer Vitest race: the assertion ran before the frame. `queueMicrotask` runs after the dialog `useLayoutEffect` close and before that assertion. Same keep-draft behavior in the browser.

## Icon audit (dark Appearance)

Line icons are CSS masks + `currentColor` / theme tokens. Checked in the running app at http://127.0.0.1:8782/ with disposable data (`/tmp/bearplans-dark-icons.qiCMX0`), Appearance = Dark, project “Dark mode check”, task “Review dark logos”.

| Surface | Icons / marks | Dark result | Evidence |
| --- | --- | --- | --- |
| Header (all screens) | Brand lotus, Settings gear | Dark lotus visible; gear visible | `today-dark.png`, every other dark shot |
| Today | Folder, plus, play, streak dots | Visible | `today-dark.png`, `today-dark-1440.png` |
| Week | Folder, plus, chevrons, drag grip, compact timer | Visible | `week-dark.png`, `week-dark-ao.png` |
| Projects drawer | Folder, plus | Visible | `projects-dark.png` |
| Track idle | Play, tree select, duration chevron | Visible | `track-dark.png` |
| Track running | Pause, pine seedling | Visible | `track-running-dark.png` |
| Stats Dashboard | Clock-adjacent chrome, streak, filters | Visible | `stats-dashboard-dark.png` |
| Stats Forest (empty) | Brand, settings, view switch | Visible. Empty forest has no isometric plot, so no sun/moon | `stats-forest-dark.png` |
| Assistant | Plus, search, check, send arrow | Visible | `assistant-dark.png` |
| Settings Appearance | Link, sparkle, folder, sliders, check | Visible | `settings-appearance-dark.png` |
| Favicon / logo vs OS | System dark; live system→light; Dark on light OS; Light on dark OS | Hashed nocturne vs ivory | `playwright-system-dark.png`, `playwright-system-to-light.png`, `playwright-dark-on-light.png`, `playwright-light-on-dark.png` |

Unused leftover files, not wired, left unchanged: `frontend/src/assets/navigation-settings.svg`, `navigation-tree.svg`, `streak.svg`, and atelier `dot-focused.svg` / `dot-missed.svg` / `dot-today.svg`.

Forest sun/moon already follow `data-theme` and `prefers-color-scheme` in `styles.css`. They only render when the isometric plot is shown (saved trees). Empty “ready to grow” has no sky.

Excluded-time hatch was converted to a theme-token mask. This disposable run had no excluded interval, so the hatch was not on screen.

## Checks

Disposable data only. App launch: `BEARPLANS_DATA_DIR=$(mktemp -d /tmp/bearplans-dark-icons.XXXXXX) BEARPLANS_SECRETS_FILE=$DATA/missing.secrets.env python3 launch.py --port 8782 --no-browser`. Schema 26. macOS.

Playwright (venv, Chrome channel) against that instance after the frontend rebuild:

- Appearance=Dark on light `color_scheme`: logo and favicon `lotus-16a-gilded-nocturne-DZT6vGxg.svg`, `data-theme=dark`.
- Appearance=Light: ivory gilded mark and favicon.
- Settings → Appearance → Dark without reload: logo swapped to nocturne.

`npm --prefix frontend test -- src/App.test.tsx src/appearance.test.tsx src/BrandLogos.test.tsx src/Settings.test.tsx`: 71 passed.

```
python3 tools/check.py
PASS            frontend typecheck       0.4s
PASS            frontend tests          13.1s — 339 passed | 1 skipped (340)
PASS            frontend build           0.8s
FAIL (exit 1)   backend tests          412.0s — 8 failed, 1204 passed, 1 skipped
```

The eight failures are existing e2e locators, not this slice. Playwright launched. Examples: Track “More on Track” no longer has Forest (Forest lives under Stats); Statistics has no `h2` “Stats”; “Recent sessions” was removed. Out of scope here.

```
python3 tools/check.py --fast
PASS            frontend typecheck       0.4s
PASS            frontend tests          13.2s — 339 passed | 1 skipped (340)
PASS            frontend build           0.8s
PASS            backend tests (fast)    93.6s — 1132 passed, 1 skipped, 80 deselected
check: all 4 steps passed in 108.0s
```

## Open

- Empty Forest still has no sun/moon (no plot until a tree exists).
- Excluded-time hatch not screenshot in this run.
- Stale e2e locators above still fail a full `tools/check.py`.

## Suggested commit message

```
fix(frontend): pick brand logos and favicon from the effective theme

Header mark and tab icon follow Appearance (System/Light/Dark), including
live system theme changes. Line icons use alpha masks so dark strokes stay
visible.
```
