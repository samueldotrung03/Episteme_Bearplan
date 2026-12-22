# Mac design in the app: independent review — 2026-12-22

Plan: [Mac design into the app](../plans/2026-12-22-mac-design-into-app.md). Reviewed range:
`7dc29ff..4bf1258`. Four agents who had not built the work each read one part: (1) row menu, Today,
Week and Track; (2) Projects, Feed and Study; (3) Stats, Forest and Assistant; (4) the Mac window,
shared styles, records and tests. They read code and did not run browsers. The same agents then fixed
their findings in `3a32a68`. The builder read all of those fixes; no second independent review was done.

**Critical: none.** Verdict of all four: ready with fixes.

| Finding (Important) | Fix in `3a32a68` |
| --- | --- |
| Keyboard focus lost after Move earlier or later | The "…" button stays focusable while its row saves |
| Alt+Arrow reordered a task under its open menu | Keys from inside a menu are ignored |
| Close in the Move and Plan forms dropped focus | The form takes focus on opening; Close returns it to the "…" button |
| Study said "Refresh" after a refused save, with nothing to press | "Refresh cards"; a rejected recovered save loads its list; the draft stays |
| Stats' project menu ran off a phone screen | It starts at the page's edge at 640 px and below |
| The offline message squeezed the Assistant's conversation away in a short window | The conversation keeps 10rem and the panel scrolls |
| The Mac bar ignored Reduce Transparency | Solid bar, no blur |
| Page controls scrolled under the Mac bar could stop it moving the window | Only the bar's own controls and what opens over it are excluded. Needs a Mac to confirm |
| Records left out the 30 s test waits, the missing `tools/check.py` runs and the full-run result | Added to PROGRESS |

Minor findings fixed: focus ring on disabled menu items; Track's Retry keeps focus; forms no longer
reopen after a task is completed; a dead shortcut handler removed; Study's exact review time, its
"Manual cards, saved in this app…" line and wrapping buttons; a stuck Assistant chat search; answers no
longer pull the transcript while reading further up; the Forest popup and the Mac bar; app links opened
in a normal browser lose the Mac layout; more room above a focused control under the live bar; two
weakened test checks restored; a race in `test_timer_browser.py`.

Left open, all older than this work or unconfirmed:

- Changing Stats' time or project while a correction is open can hide the editor and leave the other
  Correct buttons disabled until the filter is set back.
- If a task is completed elsewhere while its "…" menu is open, the menu might reopen with the task.
- At 200% text on a phone the bottom bar scrolls sideways and does not start at the current section.

No change to the vendored glass kit, the backend, the API or saved data.
