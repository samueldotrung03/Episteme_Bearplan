# Liquid Glass setup

- **Path:** React kit (React 19, Tailwind v4.3.3, `@/` alias in `frontend/`).
- **Kit:** `frontend/src/components/liquid-glass/`, identical to the local kit at
  `~/.claude/vendor/liquid-glass-design_clone` commit `476bd84` (2026-12-09), plus
  the kit's MIT `LICENSE`. Synced on 2026-12-09 from the earlier
  bilalgursen/liquid-glass `54339a38` copy (5 files changed: `glass-lens.tsx`,
  `glass-tabs.tsx`, `glass-layer.tsx`, `dom-snapshot.ts`, `controls/RangeSlider.tsx`).
  Never edit these files; customise with props, `className` and CSS.
- **Packages:** `@ui-sdk/core` and `@ui-sdk/react` pinned exactly at
  `0.1.0-beta.13`. `@hugeicons/*` is not installed: no kit component imports it and
  BearPlans uses its own icons.
- **Tokens and fonts:** the Atelier tokens (from the 5180 prototype, merged to `main`
  on 2026-12-15) live in `frontend/src/styles.css` (`:root`): daylight canvas
  `#fbf8f1`, ink `#1b1a17`, lapis accent `#1f4fb8` with `--color-accent-pale`, sepia
  `#8b6b4a`, Inter (`@fontsource-variable/inter`) and IM Fell English for notes
  (`--font-note`). Shared glass rules are in `frontend/src/glass.css`. Product design
  rules: `.claude/skills/bearplans-product-design`.
- **Scene:** `frontend/src/AtelierScene.tsx` with `frontend/src/atelier-scene.css`.
- **Design rules checklist:** `DESIGN_RULES.md` (added 2026-12-15).
- **Set up:** 2026-12-09.
