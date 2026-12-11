# Liquid Glass setup

A design-only concept of BearPlans Feed and Plan › Today in the `design-liquid-glass-atelier` look. Sample data only; nothing is saved.

- **Date:** December 10, 2026 (rebuilt from scratch; the earlier copy was deleted).
- **Skills used:** `design-liquid-glass-setup`, and the updated `design-liquid-glass-atelier` (cloud version of 00:27 PST, Dec 10; local SKILL.md 9429 bytes, 01:26:50, description starting "Design or restyle an app (feature-first) or a landing page"). App mode (2a) applies: no hero or marketing sections.
- **Path:** React kit (React 19, Vite 8, Tailwind v4, `@` alias to `./src`).
- **Kit:** copied with `cp -R` from `~/.claude/vendor/liquid-glass-design_clone` at commit `476bd84`, not downloaded. `diff -r` against the clone shows only the added `LICENSE` (the kit's MIT license, copied from the clone's root).
- **Packages:** pinned exactly in `package.json` (npm). `@ui-sdk/core` and `@ui-sdk/react` are `0.1.0-beta.13`.
- **Tokens and fonts:** `src/styles.css` (`:root` tokens, `@theme` mapping, `@fontsource/inter` and `@fontsource/im-fell-english` italic in `src/main.tsx`). Daylight only: the kit's `dark:` classes apply only under a `.dark` class.
- **Scene:** `src/components/scene/Scene.tsx` (layers: scene, warm light, grain, optional scrim). The chosen scene is `src/components/scene/Sky.tsx`: a pale sky with slow clouds and a sepia sketch layer on the right edge. Clouds stop under reduced motion.
- **Preview:** `atelier-prototype` in `.claude/launch.json`, `http://127.0.0.1:5180`.

## Design notes

- Features: Feed (Sync; earlier this week, not done; needs review), Plan › Today (streak with the last seven days, events, tasks with Start and complete, earlier unfinished work with Move to today), Plan › Week (seven days, due dates kept apart from planned work, week navigation) and Track (a countdown from the task's estimate with Pause, Resume, Finish early and a finished state).
- Navigation: GlassTabs Feed / Plan / Track in the top bar; on phones the same tabs sit at the bottom. Plan has its own Today / Week tabs; Week shows a day picker at 900px or less.
- Projects (Active / Done, by project; Done by planned week, with Reopen) and one task editor in a GlassDialog (GlassInput, GlassSelect), with checks and a kept draft.
- Larger tasks made of steps: progress in Projects, done steps folded away, completion derived from the steps, Add step, and step and larger-task modes in the editor.
- Kit note: the editor's Save is the kit's solid Close with `!bg-lapis`, so the main action stays lapis rather than the kit's system blue.
- Kit note: the Sync GlassActionButton gets `!pl-4` so its label is centred before the droplet (the kit pads 20px left, ~15px right). No kit file is edited.
- Glass: the tabs, buttons, checkboxes, toasts and one focal GlassCard per screen (Sync card on Feed, streak card on Today). Lists sit on plain panels.
- States: the "Show state" strip in the footer switches Sample week, First use (empty), Loading and Error on both screens.
- Sync's promise is a sample service call (`sampleSync` in `src/data.ts`) that waits about 1.4 s, because a concept has no network. In the live app this is the real sync request.
