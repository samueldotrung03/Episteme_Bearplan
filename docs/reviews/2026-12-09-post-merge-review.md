# Post-merge review of the live UI refinement

On December 9 the user asked Claude to check the live UI redesign (`6a247eb`) while the
checkout was mid-merge with `origin/main` (`ce78bde` job helper, `09488bd` gilt dark
accent). Conflict markers had been removed from the 13 unmerged files before this
review; the merge itself is still the user's to finish and commit.

## Review findings

Checked on the merged tree with a disposable seeded service in the browser pane, in
Light and Dark, at about 1024 and 375 CSS pixels.

1. **Profile tabs showed the wrong selection (merge regression).** In Settings →
   Profile the unselected tabs were filled with the accent (pine in Light, gilt in
   Dark) while the selected tab was ink. The redesign's `:not([data-slot])` on the
   generic settings button rule in `atelier-settings.css` raised its specificity to
   tie with the Profile tab rule in `atelier-profile.css`, and the later file won.
2. **Plan header at phone width.** The date truncated to “Wednesday, Dece…” and an
   empty gap of about 100 px sat above Projects / Add task.
3. **Feed.** The header action “Run” synced connected services but did not say so,
   and it used the pine accent reserved for the forward action. Feed sat in a narrow
   centred column while the other pages start at the left gutter.
4. **Design skill drift.** `.claude/skills/bearplans-product-design` still named pine
   `#5fae86` as the dark accent and described the nav as a tablist.

## Liquid Glass setup

The user asked for the `design-liquid-glass-setup` and `design-liquid-glass-atelier`
skills. The local kit folder `~/.claude/vendor/liquid-glass-design_clone` was missing
and was cloned once (commit `476bd84`). Five vendored kit files in
`frontend/src/components/liquid-glass/` differed from it and were copied byte for byte:
`glass-lens.tsx` (adds an `orientation` prop), `glass-tabs.tsx`, `glass-layer.tsx`,
`dom-snapshot.ts` and `controls/RangeSlider.tsx`. The navigation lens was checked in the
running app after the sync. `LIQUID_GLASS.md` at the repository root records the setup.
BearPlans keeps its own tokens and fonts; the skills' lapis, sepia, Inter and IM Fell
English were not added. Whether to adopt that look is an open user decision.

## Fixes (four parallel sessions in the shared checkout)

- **Profile screens.** The tabs show the correct selected state in both themes. The
  three Profile panes (`JobProfile.tsx`, `ProfileEditor.tsx`, `SavedAnswers.tsx`,
  `ExtensionPairing.tsx`, `atelier-profile.css`) use the shared glass buttons, frosted
  cards and frosted fields. `tests/test_job_profile_browser.py` updated.
- **Plan header.** CSS-only change to the plan-header rules in `styles.css`: the full
  date shows at phone width and the gap above Projects / Add task is 12 px. New
  phone-width assertions in `tests/test_plan_header_browser.py`.
- **Feed.** The header action reads Sync, then Syncing and Synced, in the raised
  surface tone (`GLASS_SURFACE`). The label was approved by the user in that session.
  Feed now starts at the page gutter like the other pages. `Feed.tsx`,
  `atelier-feed.css`, `Feed.test.tsx` and `tests/test_feed_browser.py` updated.
- **Design skill.** `SKILL.md` and `references/design-dna.md` now record the gilt dark
  accent, the link-based navigation with `aria-current`, kit commit `476bd84`, the new
  shared files and the specificity pitfall from finding 1.

## Verification

On Darwin arm64, after all four sessions finished, `python3 tools/check.py` passed all
six steps in 906.3 s: frontend typecheck, frontend tests (408 passed, one skipped),
production build, backend and browser tests (1,263 passed, one skipped), extension
unit tests and extension end-to-end tests (9 passed).

Not seen by Claude: the Profile, Plan and Feed fixes were inspected visually by their
own sessions, not re-screenshotted here after the final build. Nothing was staged or
committed.
