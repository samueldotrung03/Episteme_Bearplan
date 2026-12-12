# Plan: bring the Atelier look into the live app (Dec 11, for approval)

**Decision being carried out.** On Dec 11 the user chose the Atelier look from `prototypes/liquid-glass-atelier/` (“I want the Atelier — the one that we have been working on since yesterday”) over BearPlans' warm-paper / pine / gilt / Geist palette. [Comparison](../reviews/2026-12-11-prototype-comparison.md).

**Status: a plan only.** Nothing in `frontend/` changes until the user approves it.

## Scope

**In: the look.** Palette, type, the scene behind the glass, dark mode, and how surfaces and glass take colour. This is restyle-only work: no API, schema or saved-data change. Under the Nov 15 rule in AGENTS.md, each phase adds its acceptance check to **G-12** and opens no blocking gate.

**Out unless approved separately (Phase 6):** the prototype's new behaviours. That means the live focus bar and its motions, the read receipt, and the Assistant ending a running session. They change behaviour, not just looks, and the Assistant parts go through the `bearplans-assistant-actions` pipeline.

**Unchanged:** every feature, label, layout and kit component the live app has now. The lotus logos are gold, ivory and near-black, and work over both looks, so they stay.

## Where it happens

A new branch from `main` (`6ac6c42`), for example `atelier-live`, with its own pull request. Pull request 1 stays the prototype. The user commits; I stage only my own files.

## Phases (one reviewable step each)

### 1. Records first (docs only)
- **AGENTS.md:** record the decision and its date. It supersedes the Nov 14 “Switch to Geist” rule: Inter for the UI and IM Fell English italic for short notes, both bundled locally (no network fonts).
- **`.claude/skills/bearplans-product-design`** (SKILL.md and `references/design-dna.md`): rewrite the DNA. The canvas, ink, lapis, sepia, the scene, the night look, and the rule that one accent marks the forward action.
- **`docs/PROGRESS.md`:** the work state.

### 2. Tokens and fonts
- In `frontend/src/styles.css`, change the values behind the existing names, in `:root`, `[data-theme="dark"]` and the `prefers-color-scheme` block. Screens use the token names, so most screens change with no edits.

  | Token | Now | Atelier light | Atelier dark |
  | --- | --- | --- | --- |
  | `--color-canvas` | `#f3efe9` | `#fbf8f1` | `#16140f` |
  | `--color-ink` | `#2a2420` | `#1b1a17` | `#efe9dc` |
  | `--color-ink-muted` | `#6e645b` | `#55524b` | `#b8b0a0` |
  | `--color-accent` (fill) | pine `#2f6b4f` / gilt | lapis `#1f4fb8` | `#3d68d6`, with white text |
  | accent as text and lines (new token) | — | `#1f4fb8` | `#93adf0` |
  | `--color-wood-*` | tan | sepia tints of `#8b6b4a` | sepia tints of `#c7a67f` |

- **Trees keep their own colours.** `--tree-pine` and `--tree-highlight` point at `--color-accent` today, so switching the accent would turn the pine trees blue. They get fixed pine values instead.
- **Fonts:** swap `@fontsource-variable/geist` for `@fontsource/inter` (400, 500, 600) and `@fontsource/im-fell-english` (italic), pinned exactly.
- **Hard-coded colours to update:**
  - The `color="#2f6b4f"` on the Settings motion switch.
  - About 370 literal colours across the 12 CSS files, about 206 of them in `styles.css`. Each one either moves onto a token or gets a dark variant.
- **Tests:** update `darkPalette.test.ts`, which pins the pine and gilt values. Add a contrast check: text 4.5:1 or more on canvas and on frosted panels, in both themes.

### 3. The scene behind the glass
- The body's ambient sage and ochre light becomes the prototype's sky: a pale gradient, slow drifting clouds, a warm light at the upper left, and faint grain.
- The sepia sketch layer, masked to the empty margin beside the content, as the prototype now does.
- Dark: the night sky with a dim lamp.
- Reduce Motion stops the clouds on a still frame. The “Always animate glass” switch keeps its current meaning: it covers only the glass.

### 4. Surfaces and glass in both themes
- Keep the frosted CSS panels the app already has (a BearPlans departure from the kit, kept). Retint them to the atelier's daylight in light, and to transparent gray glass in dark.
- **The kit-tint lesson from the prototype.** Kit glass takes its tint from the first painted `background-color` behind it, and treats a see-through one as solid. In dark, panels must paint their gray as a `background-image`, or the glass on them turns near-white. This applies to `glass.css` and each screen's `atelier-*.css`.
- Accent use stays as it is: full lapis only on the forward action (Next task, Start focus). Pale lapis goes on secondary tinted buttons, and the `TintedButton` tones stay.

### 5. Type
- Page headings at 40 px (30 px on phones), as in the prototype after the comparison.
- IM Fell English italic only for short notes: the streak line, last synced, and chart captions. Captions never end in a period.
- The other type sizes in the DNA stay: 15 px titles, 13 px context, 12 px meta.

### 6. Prototype behaviours (separate approval)
Each is its own slice, and some touch behaviour or Assistant actions:
- The live focus bar on every page but Track, with the flight, the squeeze-and-pop and the celebration.
- The read receipt.
- The Assistant understanding the running task (done ends the session, stop, Undo restores it).

## Checks for every phase
- From `frontend/`: `npx tsc --noEmit`, `npx vitest run` (all pass) and `npm run build`. From the repository root: `python3 tools/check.py`.
- Launch with a throwaway `BEARPLANS_DATA_DIR`, never the real data folder. Look at Feed, Plan (Today, Week), Track, Projects, Stats with Forest, the Assistant and Settings. Check light and dark, at about 640, 800 and 1280 px, and with Reduce Motion on.
- Kit unchanged: `diff` against `~/.claude/vendor/liquid-glass-design_clone` shows only `LICENSE`.
- Record each phase in `docs/PROGRESS.md` and `docs/COMPLETED.md`, and append its check to G-12. Say what was not seen with my own eyes.

## Rough size
Phases 1–5 are mostly CSS and token work across about 15 files, plus fonts, one test file and the docs: a few focused passes. Phase 2 is the biggest, because of the literal-colour sweep. Phase 6 is larger and decided slice by slice.

## Decisions for the user
1. **Approve phases 1–5** (the look) to start on a new branch from `main`.
2. **Phase 6:** later, slice by slice, or not at all.
3. **The lotus logos:** keep them as they are (my suggestion), or retint them toward lapis.
