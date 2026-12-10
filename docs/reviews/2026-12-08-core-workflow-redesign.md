# December 8, 2026 — Core workflow redesign

**Pass with follow-ups** for the standalone prototype. The user chose
“Keep this design-only for now.” App behavior and user acceptance are outside
this result.

[Open the clickable prototype](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-redesign/index.html) ·
[Builder verification and screenshots](/Users/hiberkeley/.codex/visualizations/2026/12/09/01a2582e-7d01-7050-92a7-43fa6c090788/bearplans-redesign/VERIFICATION.md)

## Design review

The visual reference was the Dec 7 app baseline at `ce78bde`, including
the Feed, Week and theme update in `09488bd`. Local main was `f51ea69`.
The prototype retains the Feed entry route, the wood highlight for earlier work
and the current light and dark themes. It adds a task preview on Feed, a prominent
streak summary, a complete cross-month week heading and a clearer progression
from a task's estimate to its simulated session result.

The builder used GPT-6.1 Terra at medium reasoning. Codex planned the work,
examined the baseline and prototype screenshots, and tracked the review. The
review prompted a shorter Feed card, visible keyboard focus after state changes,
and a finished timer that shows elapsed time with one Back to Today action.

## Evidence and limits

- The builder ran `./.venv/bin/python <artifact>/verify.py` and
  `./.venv/bin/python <artifact>/keyboard.py` on macOS with installed Chrome
  through Playwright. Both passed. The matching Playwright Chromium executable
  was unavailable. The builder reran the three-width flow after the Track fix.
- At 640, 800 and 1440 px, an earlier Feed item opened the correct day in
  Week, Today opened Track with the selected task's estimate, completion and
  reopening worked, and the timer could start, pause, resume and finish early.
  There was no document-level horizontal overflow. Keyboard and reduced-motion
  checks exercised navigation, day selection and timer controls.
- At 640 px, one week column is shown with a day selector and the full date
  range. At 800 and 1440 px, the seven-column board stays in view. The long
  sample title wraps to many lines at 800 px. Review task density before
  carrying that layout into the product.
- The prototype uses a fixed sample week and in-memory state. It does not test
  app persistence, timer recovery, schedule changes, provider sync, assistive
  technology or release acceptance. No application suite ran for this
  documentation and prototype delivery.

The next proposed design ticket covers Projects, task entry and Done.
