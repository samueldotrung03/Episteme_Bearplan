# 2026-12-07 — Combine the Dec 5 slices and switch the dark accent to gilt

Verdict: **Pass with the known flake reported.** Three verified frontend slices are on `ao/dev/task-combine-three/root` (base `f51ea69`), and the dark accent is gilt. Staged, not committed. macOS.

Independent verification of the three slices before this colour change: **PASS WITH NOTES**, `/Users/hiberkeley/.ao/dev/data/artifacts/episteme_bearplan-25/verification-2026-12-05.md`. That note said the dark accent was still green `#5fae86`. The user then chose gilt from the nocturne logo.

## What changed

Applied, in order, with `git apply --3way --index` (clean, no conflicts; 82 files):

1. Feed: unfinished leaves planned earlier this week are wood-highlighted. Clicking a row opens Plan › Week on that day. [Review](2026-12-05-feed-earlier-and-week-link.md).
2. Week: from 800px all seven days stay on screen. At `max-width: 47.5rem` (640px) the Selected-day chips and one column remain. [Review](2026-12-05-week-whole-overview.md).
3. Dark palette from `lotus-16a-gilded-nocturne` and the design DNA. [Review](2026-12-05-dark-palette-from-logo.md).

Then the gilt follow-up, in both dark blocks of `frontend/src/styles.css` (`@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]`). The two blocks stay identical. Light `:root` accent stays `#2f6b4f`.

The logo stops were not used as the accent:

| Logo stop | Why it is not the accent |
| --- | --- |
| `#cc9b3b` | Already `--color-wood-400`. A Feed wood row and a gilt button would be the same colour. |
| `#966a1a` | Already `--color-wood-200`. Text contrast on the night canvas `#0d0b0a` is **4.09:1**, under 4.5. |
| `#eec978` | Already `--color-warning`. CIE76 distance to muted text `#d4b878` is too small for a second job. |

`--color-accent` is `#f5c451`: the same gilt hue as `#eec978` (about 42°), lifted in saturation and a step brighter so it clears muted `#d4b878` (ΔE 27.1) and stays lighter than wood-400 `#cc9b3b` (ΔE 16.5). Hover is a small lift (`#f6ca61`). Pressed is a shallow mix toward the canvas (`#ecbd4e`). A deeper press collapses into wood-400; a lighter hover lands on the warning colour (hover vs `#eec978` is already ΔE 12.1). On-accent text stays `#0d0b0a`. Selected nav, chips, and the selected day stay ink (cream on dark), not gilt. `--focus` is the gilt accent only inside the dark blocks, so light focus stays ink.

`--tree-pine` was already `var(--color-accent)`, so dark pine foliage follows gilt. `--tree-pine-deep` had been the leftover green `#3d8a66` and now uses `--color-accent-pressed`. Birch, oak, and cherry greens are species colours and were left alone.

Native controls: `input[type="radio"]`, `input[type="range"]`, and `progress` use `accent-color: var(--accent)`, next to the existing checkbox rule. Light radios compute `rgb(47, 107, 79)`. Dark radios compute `rgb(245, 196, 81)`.

`#5fae86` and `#3d8a66` are gone from `frontend/src` except the test that forbids them. Keyboard outlines that were hard-coded ink now use `var(--focus)`. The Track "today" streak mark stays ink. The assistant's selected-row focus stays inverse ink so the ring shows on a cream row.

## Contrast (WCAG relative luminance, CIE76 ΔE)

On-accent `#0d0b0a` on the accent:

| Token | Hex | Contrast |
| --- | --- | --- |
| `--color-accent` | `#f5c451` | 12.06:1 |
| `--color-accent-hover` | `#f6ca61` | 12.66:1 |
| `--color-accent-pressed` | `#ecbd4e` | 11.18:1 |

Accent `#f5c451` as text or a link:

| Surface | Hex | Contrast |
| --- | --- | --- |
| Canvas | `#0d0b0a` | 12.06:1 |
| Surface | `#1a1613` | 11.04:1 |
| Raised | `#241c14` | 10.31:1 |
| Sunken | `#2c2318` | 9.48:1 |

Distance from the accent (CIE76). The unit test requires ΔE ≥ 15 against muted, wood-100, wood-200, wood-400, ink, and warning.

| Neighbour | Hex | ΔE |
| --- | --- | --- |
| Muted text | `#d4b878` | 27.1 |
| Wood-100 (Feed row fill) | `#3f2e16` | 75.4 |
| Wood-200 (Feed row border) | `#966a1a` | 36.6 |
| Wood-400 | `#cc9b3b` | 16.5 |
| Ink | `#fff5d4` | 48.2 |
| Warning | `#eec978` | 17.5 |

## Files

The three patches (already staged): Feed, Week, palette, their tests, and their Dec 5 reviews and screenshots. 82 files.

Gilt edits on top:

| File | Change |
| --- | --- |
| `frontend/src/styles.css` | Both dark accent ramps, `--focus`, pine-deep, radio/range/progress `accent-color`, primary hover/pressed, progress fills |
| `frontend/src/atelier-settings.css` | Focus and button hover/pressed use the tokens |
| `frontend/src/atelier-stats.css` | Today bar, primary hover/pressed, bar focus |
| `frontend/src/atelier-track.css` | Focus rings and progress; today streak outline stays ink |
| `frontend/src/atelier-plan-order.css`, `atelier-projects-drawer.css`, `atelier-done-badges.css`, `atelier-assistant.css` | Focus rings use `--focus`. The selected assistant row stays inverse ink |
| `frontend/src/darkPalette.test.ts` | Gilt map, 4.5:1 on every dark surface, ΔE ≥ 15, no leftover green, radios use the accent, selected day/chip stay ink |
| `tests/test_dark_palette_browser.py` | Dark accent `#f5c451`, light `#2f6b4f`; radios checked on `#settings/appearance` with computed `accent-color` |

Shared records updated on this branch because it is the one that merges: `docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md` (three G-12 rows). `AGENTS.md` was not edited.

## How to try it

Disposable data only. Do not point this at `~/Library/Application Support/BearPlans/`.

```sh
D=$(mktemp -d)
BEARPLANS_DATA_DIR="$D" BEARPLANS_SECRETS_FILE="$D/missing.secrets.env" \
  python3 launch.py --port 8831 --no-browser
```

Settings › Appearance › Dark. Feed Run stays gilt and, with no secrets, says Not connected. Earlier-this-week rows are brown; Run, Start, the week progress fill, links, radios, and the keyboard focus ring are gilt. Selected Feed/Plan chips and the selected day stay cream. Light is the same green accent as before; the Light radio is that green.

On a Monday, "Earlier this week" is empty because no day of the current week is past. The click-through pinned the service with `PYTHONPATH` `sitecustomize` replacing `backend.domain.calendar.application_today` with Saturday 12 December 2026, 20:00 UTC, `BEARPLANS_TIMEZONE=America/Los_Angeles`, and seeded Monday lab, Lab and essay, Today seminar, and Sunday review. Plan then read Saturday, December 12, week Dec 7–13.

## Click-through

Disposable folder `/tmp/bearplans-gilt.4V8S`, port 8831, secrets file absent. Screenshots in `docs/reviews/evidence/2026-12-07-combine-dec5-gilt/`. The Orchestrator panel is 2560×1440, so this pass shows the expanded week, not the 640px title.

Dark:

- Feed: wood rows for Lab and essay and Monday lab; Run is gilt. Run reports bCourses and Google Calendar "Not connected" and does not call those services.
- Keyboard Tab draws a gilt ring on Plan while the selected Feed chip stays cream (`03-feed-run-focus-dark.png`). A programmatic focus on the Dark radio did not paint `:focus-visible` (`13b`).
- Monday lab opens Week, heading `Dec 7 – 13`, Monday column selected (dark border, not gilt). Seven columns. Today (Sat 12) is a cream pill.
- Completing Sunday review fills the week progress bar gilt at 1 of 4 (25%) and checks that box in gilt.
- Projects: Studio selected chip is cream. Add task is the dark ink button (`button-ink`), cream in dark mode and a light pill in light mode, not gilt. The task-form submit is the gilt primary button in dark mode.
- Track: Start is gilt; after start, "FOCUSING" is gilt. Pause leaves the session paused.
- Stats: Resume is gilt. Forest says "No data recorded" / "Finish a focus session to grow your first tree." No moon.
- Assistant opens. Settings Dark radio is gilt.

Light: Run, Resume, Start, the progress fill, and the checked box are green `#2f6b4f`. The Light radio is that green. Selected Plan/Week/Sat 12 stay dark ink. Seven days at this width. Feed earlier rows stay pale wood.

Browser console during navigation recorded `net::ERR_ABORTED` on in-flight `/api/planning`, `/api/timer`, `/api/streaks`, and `/api/google/changes` requests. Those are cancelled loads while changing screens, not failed saves.

## `python3 tools/check.py`

First full run, before the radio route fix (375.0s):

```
PASS            frontend typecheck       0.4s
PASS            frontend tests          11.1s — 379 passed | 1 skipped (380)
PASS            frontend build           0.7s
FAIL (exit 1)   backend tests          362.8s — 1 failed, 1219 passed, 1 skipped in 362.23s (0:06:02)
FAILED tests/test_dark_palette_browser.py::test_appearance_dark_and_system_dark_use_nocturne_tokens
```

The Dark radio was not in the tree because `#settings` is Connections. The test now opens `#settings/appearance`. It still requires the radio to be checked and `accent-color` to be `rgb(245, 196, 81)` in dark and `rgb(47, 107, 79)` in light. Isolated rerun: **1 passed in 1.52s**.

Second full run, after that fix (356.3s):

```
BearPlans checks (full); disposable data: /var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-check-_6jfx9f4/data
PASS            frontend typecheck       0.4s
PASS            frontend tests          10.5s — 379 passed | 1 skipped (380)
PASS            frontend build           0.7s
FAIL (exit 1)   backend tests          344.7s — 1 failed, 1219 passed, 1 skipped in 344.25s (0:05:44)

FAILED tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry[640-light]
AssertionError: Locator expected to be focused
Actual value: inactive
```

The checkbox stayed checked and the "Could not reopen" alert had already been required. This is the known focus flake. Rerun alone: **1 passed in 2.10s**.

Frontend skip: `ConnectionPanels.test.tsx` `it.skip` (pre-existing). Backend skip: `tests/test_timer_clock.py` (Windows-only). No test was deleted, skipped, or weakened.

## Open / handoff

- At 640px the week title truncates to "Nov 30 – De…" because the heading shares the row with "Back to this week". Noted by the Dec 5 verifier. Not changed here. This panel could not be resized to 640px, so there is no new screenshot of that truncation. The week overview tests still cover one column plus chips at 640 and seven days at 800 and 1440.
- Empty Forest has no isometric plot or gilt moon until a finished countdown grows a tree. Confirmed on this pass: "No data recorded".
- A Feed row that has only a deadline, and no placement this week, still has no week card to highlight (left open by the Feed review).
- `--color-wood-200` at 4.09:1 remains a soil colour, not body copy.
- The demo clock pin replaces `application_today` only. Plan read Saturday 12 December while the Track streak strip, using the browser's Monday 7 December, marked that Monday as today. Not a gilt defect. A future pin should cover the streak date if a demo needs them to agree.
- User acceptance of the wood rows, the seven-day board, and the gilt night is on G-12 (can wait), not a new blocking gate.

## Suggested commit message

```
feat(theme): gilt dark accent, seven-day week, and earlier-week feed

Combine the Dec 5 Feed, Week, and nocturne palette slices, then set the
dark accent to #f5c451 so it stays clear of wood rows and muted gilt text.
Light accent stays #2f6b4f. Selected states stay ink. Radios follow the accent.
```
