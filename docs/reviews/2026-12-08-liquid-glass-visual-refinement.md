# December 8, 2026 — Liquid Glass Projects visual refinement

**Pass with follow-ups** for the standalone preview. The user approved
refinement against the official demos and requested that glass motion stay
enabled regardless of their Mac's reduced-motion setting.

[Open the refined preview](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-liquid-glass-refined/index.html) ·
[Builder verification](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-liquid-glass-refined/VERIFICATION.md)

## Design

GPT-6.1 Terra (medium) built a separate copy using the pinned React kit.
Add task uses the clear material with native pull over a warm grid.
The React selectors stay mounted while sample content switches, and the
450 ms bridge delay is gone. Labels sit above the moving lens to remain
legible. Only this preview patches its local copies of upstream
`glass-lens.tsx` and `engine.ts` to keep the glass effects active when the
system requests reduced motion. No system setting or live app was changed.

The official [Tabs](https://liquidglass.onemorethink.dev/docs/tabs),
[Button](https://liquidglass.onemorethink.dev/docs/button) and
[layout guidance](https://liquidglass.onemorethink.dev/docs/layout) informed
the motion, backdrop and material choices.

## Verification

- On macOS Chrome with Playwright, `verify_refined.py` verified the mounted
  selector, rapid selection, keyboard arrows and sample Add → Save at
  640 × 900. Normal and reduced-motion contexts both drew WebGL lens
  pixels. The no-WebGL context still supported click and keyboard.
- `drag_test.py` verified direct entry via `#projects`, dragged Active to
  Done and exercised the clear button's native pull. Review inspected
  wide light and dark screenshots and a compact held state, including
  a dark held and settled comparison.
- Desktop Firefox was active on a different page. The attempted open
  could not be confirmed, so this version has Chrome rendering evidence
  only. The broader Projects editor and Done matrix was not rerun in full.
