# December 8, 2026 — React and Liquid Glass UI prototype

**Pass with follow-ups** for the design-only preview. The user chose
“Replace the earlier prototype with a React + Liquid Glass UI prototype.”

[Open the current prototype](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-liquid-glass/index.html) ·
[Builder verification](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-liquid-glass/VERIFICATION.md)

## Design and source

GPT-6.1 Terra (medium) built the preview. React renders the actual upstream
GlassTabs for the Plan and Projects view selectors and the tinted GlassButton
for Add task. The controls reuse the earlier prototype's sample workflows and
in-memory state. Task lists and editor surfaces keep their opaque backgrounds.
The dark theme uses ink labels on cream selected tabs and gilt for Add task.
The upstream MIT-licensed source is pinned to
[`54339a38f2c8df4fd52243ece1e813cc4eeeaa86`](https://github.com/bilalgursen/liquid-glass/tree/54339a38f2c8df4fd52243ece1e813cc4eeeaa86).

## Checks

- The standalone bundle built with Vite. Local assets open with the HTML file.
  The prototype bundle and its development dependencies are outside the app.
- On macOS Chrome with Playwright, `verify_full.py` verified the Projects
  route, Active/Done and Add task. At 1440 px the held lens drew 8,658
  nontransparent pixels on its 202 × 120 canvas. Keyboard arrow selection
  passed. The 640 px check passed with normal motion, reduced motion,
  and WebGL disabled in separate browser contexts.
- `regression.py` passed the earlier Feed-to-Track click-through at
  640, 800 and 1440 px. The orchestrator reviewed light and dark screenshots,
  then opened the local file in desktop Firefox and navigated to Projects.
  Both project radios and Add task were visible there. The measured WebGL
  check was performed in Chrome.

Labels soften briefly through the moving lens, and the seven-column Week
board remains dense at 800 px with a long task title. The app and its saved
data were untouched. Production integration and user acceptance remain open.
