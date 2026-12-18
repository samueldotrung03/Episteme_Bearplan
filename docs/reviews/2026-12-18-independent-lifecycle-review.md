# Independent lifecycle and Assistant review — December 18, 2026

**Pass with follow-ups for the bounded code changes; not native-Mac or release acceptance.**

## Baseline and isolation

Reviewed the initial six-file patch against `c966eb6c4f9e907308ddecc2846e995a00784c5a`
(`origin/design-rules`), then the coordinator's Assistant specialist-scope fix.
Used a separate detached worktree and its own Python virtual environment. Linux,
Node 24.24.0, Python 3.12.16. No personal database, account credentials, model
installation, commit, push, or user-owned gate change.

## Findings reproduced and fixed

The initial readiness repair correctly handles split stdout, final unterminated
lines, late stdout after process exit, and a single failed-spawn dialog. I also
reproduced two older shutdown races, both on the patch and on unchanged `c966eb6`:

1. A pending failure dialog settling with **Try Again** after quitting begins
   starts another launcher (`desktop/main.cjs`, `failed`).
2. Readiness arriving after quitting begins and the window has closed creates
   another window (`desktop/main.cjs`, `showApp`).

The bounded fix adds a quitting guard to `showApp`, `startService`, and immediately
after the awaited dialog. It neither force-kills a service nor changes ownership,
retry semantics before shutdown, frontend behavior, APIs, schemas, or saved data.
Each guard is a constant-time state check. No speed or token-savings benchmark is
claimed.

Durable tests in `desktop/main.test.cjs` execute the actual main-process source
with mock Electron objects and real Node streams. They now cover the original
three scenarios, owned-service shutdown, joined-service non-ownership, the graceful
shutdown timeout, both races, and normal retry before quitting. The two regression
tests fail without the guards (2 failed), then pass with them. The entire durable
suite is **9 passed**.

An additional independent disposable simulation matrix passed **8 cases**:
every readiness-string split boundary and an unterminated final line; byte-split
UTF-8 join-path output arriving around exit; an actual Node spawn of a nonexistent
executable; graceful owned shutdown; joined service not killed; timeout without
force-kill; and the two fixed shutdown races. This is not a native Electron run.

## Why this event ordering is appropriate

- Node distinguishes process exit from closure of inherited stdio. Handle the
  final outcome on `close`, after output can be read, rather than assuming `exit`
  means the pipes are finished. [Node child-process events](https://nodejs.org/api/child_process.html#event-close).
- Readline emits complete lines and also the final unterminated line at stream
  end. This avoids interpreting arbitrary byte chunks as readiness records.
  [Node readline line event](https://nodejs.org/api/readline.html#event-line).
- Electron emits `before-quit` before closing windows and permits preventing
  termination. Async callbacks can therefore outlive the start of shutdown, which
  is why both retry and readiness must check the shutdown state.
  [Electron before-quit](https://www.electronjs.org/docs/latest/api/app#event-before-quit).

## Assistant review and independent results

The G-06 HTTP test uses a fake router but the real routes, domain code and SQLite
transactions. It correctly checks ambiguity, explicit exact-target choice,
all-table no-write snapshots before Apply, stale proposal rejection, receipt
replay across application recreation, and replay-safe Undo. Recreating FastAPI is
not a full process-crash test or live-model certification.

The specialist fix builds the dispatcher allowlist from the same schemas sent to
the model, rejects out-of-scope names before `read_tool`, charges rejected calls
against the existing bound, and does not append rejected results to sources.
Error guidance only advertises the current specialist's tools.

Independent rerun, after importing that fix:

```sh
.venv/bin/python -m pytest -q \
  tests/test_assistant_g06_journey.py tests/test_assistant_specialist_scope.py \
  tests/test_assistant_actions.py tests/test_assistant.py \
  tests/test_assistant_answers.py tests/test_assistant_carryover.py \
  tests/test_deadline_not_past.py
```

**115 passed in 11.83 seconds.** The earlier pre-scope-fix suite was independently
114 passed in 11.99 seconds. An additional disposable matrix of **29 cases**
checked every available lookup plus an unknown name against plan, task, time and
general readers, and scoped invalid-argument guidance. Only allowed tools were
dispatched; only those appeared in sources; all database table snapshots remained
unchanged. No additional Assistant defect was found.

Other checks: `node --check desktop/main.cjs` and `git diff --check` passed.
The coordinator owns combined frontend/browser/extension checks; this review does
not substitute for `tools/check.py` or claim that full wrapper passed.

## Remaining evidence

Native macOS Finder launch, packaging, actual Electron shutdown/dialog behavior,
local-provider evaluation and real connector checks remain open. Include dirty
Profile edits in the Mac quit/cancel check: `frontend/src/ProfileEditor.tsx`
registers `beforeunload`, while the main process stops its owned service before the
final window close. A renderer cancelling that last quit could leave a window
without its backend; that potential pre-existing interaction was identified by
source review, not reproduced natively or fixed here. Preserve unsaved data and
do not bypass the cancellation to make a test pass.

No feature, provider integration, mind-map implementation or gate override was
introduced. The mind-map artifact remains design only.
