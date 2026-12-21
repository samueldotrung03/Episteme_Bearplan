# December 18 audit fixes

Base: `design-rules` at `c966eb6`, plus the overnight review patch. This follow-up fixes two existing defects; it does not close the release gates or add features.

## Countdown exit honors system Reduce Motion

The "Always animate glass" preference still lets the glass kit animate. The countdown bar now reads an original, live operating-system motion query instead of the overridden glass query. On Reduce Motion, it requests only a short opacity fade. It also uses the current system setting if changed after the app opens, rather than a startup snapshot.

- `frontend/src/motionPreference.ts`, `frontend/src/LiveBar.tsx`
- `frontend/src/LiveBar.test.tsx` covers all four OS and glass choices, plus OS changes in both directions without reloading.
- Sources: [CSSOM View's MediaQueryList](https://drafts.csswg.org/cssom-view/#the-mediaquerylist-interface) and the repository's [design rules](../../DESIGN_RULES.md).

## Local job drafts reject incomplete model responses

A non-streaming Ollama chat response must indicate completion and must not have exhausted its output limit. The draft API returns `502 ai_incomplete` if the response is unfinished or cut off. The extension explains how to retry without telling the user to start an already running service. Partial text is not presented as a complete draft. No automatic retry or additional model calls were added.

- `backend/platform/ollama.py`, `backend/domain/job_draft.py`, `extension/src/errors.ts`
- `tests/test_job_draft.py` exercises the draft API with mocked Ollama responses. `extension/tests/unit/plan.test.ts` checks the browser extension's recovery message.
- Source: [Ollama chat API completion fields](https://docs.ollama.com/api/chat).

## Verified checks

- Motion: independent exact-code simulation reproduced both affected cases before the fix; all six passed after it. All six component regressions passed, and the six-case built UI smoke test passed in cloud Chromium with disposable data, including live preference toggles.
- Drafts: all three cases reproduced as false HTTP successes before the fix. Afterward, all 72 focused Python tests and 17 extension tests passed.
- Combined working tree: TypeScript and production build passed; full frontend suite 426 passed, 1 skipped; Electron launcher 9 passed. See the handoff for the broader Python and browser check status.

## What remains

The two-model-call plan and the current runtime's maximum of six calls still differ. The mind map is a design, not a feature; MCP is not configured. The current design still needs a visual/accessibility sign-off. Live Ollama and native Mac acceptance were not run. The [gate register](../GATES.md) remains open; a code-level regression result does not close a hands-on gate.
