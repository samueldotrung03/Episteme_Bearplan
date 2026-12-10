# Continuous glass navigation

[Open Week wrap-up](2026-12-09-week-wrap-up.html). All four walkthrough entry points now share one persistent transparent track. The latest revision uses the kit’s clear GlassLayer as a persistent selection lens. Click a label, or press one and drag across the bar. Releasing selects the destination. Arrow keys, Home and End move focus and selection. Each walkthrough retains its current step and sample data while the user moves between pages.

The [navigation component](walkthrough-glass/controls.jsx) switches content in place. [The offline build](walkthrough-glass/pages-build.mjs) packages the existing HTML walkthroughs so their links still open from disk. Browser Back and Forward follow the selected page. Under reduced motion or without WebGL2, drag release still selects the destination.

**Pass for prototype navigation.** On macOS, rebuilt with `node docs/reviews/walkthrough-glass/build.mjs`. Ran `.venv/bin/python /private/tmp/bp-nav-check.py` in installed Chrome with pointer motion at 390 px light, 800 px dark and 1440 px light. Verified click, dragging from Forest to Settings, the active lens during movement, the same track and canvas after switching, arrow/Home/End, Back/Forward, an unsaved profile draft and no horizontal overflow. Also verified drag selection at 390 px dark with reduced motion and 800 px light with WebGL2 disabled. Visually inspected the dark bar. The desktop shell and production navigation were outside this prototype change.

## Pointer tracking and initial glass

The lens appears over the selected tab on first paint. A pointer drag positions the same glass body continuously along the track, bounded by its ends. Release selects the destination. The CSS material supports direct manipulation when WebGL2 is unavailable.

Ran `.venv/bin/python /private/tmp/bp-follow-check.py` in macOS Chrome. Verified initial alignment, a ready glass canvas with WebGL2, and lens-center tracking within 1.2 CSS pixels at three intermediate pointer positions per run. The active page stayed selected until release. All five width, theme, motion and renderer configurations listed above passed, including keyboard navigation, draft retention, history and viewport width.

## Reflections and transparency

Excluded navigation labels from the clear lens’s backdrop sample, reduced refraction and rim lighting, and lowered the opacity of the moving glass independently of the foreground text. Compared resting and mid-drag Chrome captures at 800 px in light and dark appearance. The stray lettering and bright flecks visible in the previous rim were absent in the revised captures. Rebuilt the shared bundle, ran `bp-optics.py` before and after, and reran all five `bp-follow-check.py` configurations on macOS. Initial alignment, intermediate pointer tracking, release selection and the renderer fallback passed.

## Off-center grabs

The initial edge-grab check found a 23.5 px tracking error on a 4 px pointer move. The lens now remembers the horizontal point grabbed, including when caught during a settling transition. On macOS, rebuilt the bundle and ran `bp-edge-grab.py` in Chrome at 390 px light with reduced motion and 800 px dark with motion enabled. Both edges, direction reversal and release outside the bar passed. All five configurations in `bp-follow-check.py` passed again.

## Touch navigation

Increased the tab height from 38 to 44 CSS pixels for coarse primary pointers. On macOS, ran `.venv/bin/python /private/tmp/bp-nav-touch.py` before and after the change in Chrome touch emulation at 320 px light, 390 px dark and 800 px light. Verified tap, horizontal tracking at three intermediate positions, selection on release, touch cancellation, vertical scrolling with the current page retained, and document width. Reran `bp-edge-grab.py` for mouse behavior. Physical touchscreen behavior was not tested.
