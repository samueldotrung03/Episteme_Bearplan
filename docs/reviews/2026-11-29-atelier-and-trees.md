# Atelier interface and tree art

November 29, 2026. Worktree `episteme-30`, started at commit `0a0f136`. This change is not committed. No push and no pull request.

## Authorization

On 2026-11-29 the user was told six user-owned gates are still open (G-14, G-16, G-18, G-04, G-05, G-06), above the limit of three. They said "ok go ahead" to putting the already-built Atelier interface and the new trees into one app and opening it. That covers this integration only. All six gates stay open. None were closed or deferred.

## What was combined

The three source worktrees were read and copied. They were not edited.

| Source | What landed here |
| --- | --- |
| episteme-13 | Atelier shell, Today, and the November 27 Track rebuild, including `frontend/src/Countdown.tsx` and `frontend/src/atelier-track.css`. Also the frontend and tests that worktree had changed, plus `backend/domain/backups.py`, `planning.py`, and `google_reading.py`. |
| episteme-14 | The newer Stats screen: `Statistics.tsx`, `Statistics.test.tsx`, `atelier-stats.css`, `statsModel.ts`, `clock.svg`, `pencil.svg`, `Corrections.tsx`, `Corrections.test.tsx`, `DailyStreak.tsx`, `tests/test_statistics_browser.py`, and `tests/test_corrections_browser.py`. |
| episteme-29 | `frontend/src/trees/` and `frontend/src/Tree.tsx`. Tree paint rules were merged into the Atelier `styles.css`. |

`App.tsx` stays on episteme-13. The only difference from episteme-14 was Track's `onTaskChanged` and `onBackToToday` callbacks, which this app keeps. Stats is still `<Statistics visible={screen === "stats"} />`. The old Track form was not restored.

Track is one timer card. Streak details, Tree shop, and Forest are the three sections under "More on Track". `TreeArtwork` still takes `tree` and an optional `decorative`. Accessible names stay like "Pine sapling" and "Pine mature", with no variant suffix. Shop drawings stay decorative.

Species, prices, rewards, timer rules, and schema were not changed. The disposable database is still schema 26. Birch is 30 coins, oak 60, cherry 120, and pine is free.

`backend/domain/backups.py` is episteme-13's copy. It already opens the staged snapshot with `"r+b"` before `os.fsync`, which is the same Windows flush as episteme-29. The episteme-13 comment was kept.

## Tree paint

The Atelier stylesheet kept episteme-13's brand-mark rules. The old class rules that set `fill: none` and a thick stroke on `.tree-trunk`, `.tree-highlight`, and `.tree-bark`, and the flat leaf colors, were removed. Trunks, limbs, leaves, needles, and blossoms take their fill from the tree-art rules (`path.tree-trunk`, `path.tree-limbs`, `path.tree-leaves`, `path.tree-needles`, `path.tree-blossoms`). Bark grooves stay strokes, which is how the new drawings are built (`path.tree-bark { fill: none; stroke: var(--tree-stroke) }`).

`atelier-track.css` still sizes `.tree-art`. That layout was left alone. Inside Track, the timer art, the shop, and the forest cards use those sizes. The filled drawings show in all three.

## Checks

Commands used this worktree's `frontend/node_modules`. The launcher created this worktree's `.venv` while starting the app.

- `npm --prefix frontend run typecheck`: passed (`tsc --noEmit`, exit 0).
- Focused Vitest, run from `frontend` so it loaded `vite.config.ts`: 7 files, 104 tests, all passed, in 12.12s. Today 17, Countdown 45, Statistics 9, Forest 6, Shop 11, tree artwork 2, tree variant 14.
- One Today test printed a React `act(...)` warning (`Alt+ArrowDown on a focused today card reorders like Later`) and still passed.
- An earlier Vitest invocation from the repo root failed before any test ran (`test is not defined`) because it did not load the frontend Vitest config. The run above is the one that executed the tests.

The production build inside `py launch.py` also completed. Vite reported the script at about 716 kB before gzip (about 215 kB gzipped). That is the Atelier bundle plus the inlined tree geometry.

In the running app, Track's saved-session card shows a filled pine sapling labeled "Pine sapling". Tree shop shows filled pine, birch, and oak. Forest shows four saved pines, including a mature pine and unfinished pines, with green foliage and brown trunks. Stats shows the November 27 screen: the "Stats" heading, the week range, Recent sessions, Focus per day, By project, and Estimates vs actual.

## Disposable app

Left running. The process that was already listening on port 8770 was not stopped. Nothing was listening on port 8765.

- URL: http://127.0.0.1:8771/
- Port: 8771
- Data directory: `C:\Users\trung\AppData\Local\Temp\bearplans-atelier-trees-episteme-30`
- Copied from `C:\Users\trung\AppData\Local\Temp\bearplans-forest-art-episteme-29` before launch. The copy was not locked (5 files, including `bearplans.sqlite3`).
- Schema 26. Started with `py launch.py --no-browser --port 8771`.
- Health: `GET /api/health` returned `{"status":"ok","schema_version":26}`.

The real BearPlans data folder was not used.
