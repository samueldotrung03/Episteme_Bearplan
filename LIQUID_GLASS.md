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
- **Tokens and fonts:** BearPlans keeps its own token system in
  `frontend/src/styles.css` (`:root`, Atelier warm paper, ink, pine accent, gilt dark
  accent, Geist Variable) and shared glass rules in `frontend/src/glass.css`. The
  setup skill's lapis/sepia palette and Inter/IM Fell fonts were not added, because
  BearPlans already defines its canvas, ink, accent and type. Design rules:
  `.claude/skills/bearplans-product-design`.
- **Set up:** 2026-12-09.
