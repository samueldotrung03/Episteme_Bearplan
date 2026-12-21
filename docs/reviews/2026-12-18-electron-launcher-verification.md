# Electron launcher readiness verification — 2026-12-18

**Pass with follow-ups** for the regression slice only. Native macOS verification is still open.

## Fixed

The Electron launcher used arbitrary pipe chunks as complete lines and handled process exit before stdout/stderr finished draining. This could miss a split loopback URL or display a startup error while the launcher was handing off to an already-running instance. The shell now reads complete lines, recognizes only the two ready records on stdout, and handles child closure after pipe drainage. A spawn failure produces one actionable dialog. The independent review also added shutdown guards against late readiness reopening the app or a pending Retry starting a new process after quit. This changes no frontend, schema, provider, or saved data.

## Evidence

- Isolated cloud checkout (Linux, Node 24.24.0); no personal database was opened.
- `node --test desktop/main.test.cjs`: 9 passed. Electron main is exercised with mock Electron objects and real Node streams. The [independent lifecycle review](2026-12-18-independent-lifecycle-review.md) includes the two red-before/green-after shutdown cases and the boundary of this evidence.
- `node --check desktop/main.cjs` and `git diff --check`: passed.
- No BearPlans MCP server/client runtime or configured endpoint was found in the tracked repository. The build plan allows MCP only behind a controlled adapter; existing bCourses integration intentionally uses a direct read-only API. No connector registration or live credential test was run.
- Still open on the target Mac: rebuild the unsigned checkout-backed bundle, launch it from Finder on throwaway data, verify the interface opens and Cmd+Q stops only its own service, then confirm it can join an already-running instance without stopping it. Verified device/provider status and full gate acceptance are separate.

## Why the checks use these boundaries

- [Node child process events](https://nodejs.org/api/child_process.html#event-close): `exit` can arrive while the stdio pipes are still open; `close` follows stream drainage.
- [Node Readline interface](https://nodejs.org/api/readline.html#event-line): `line` handles complete records, independent of arbitrary stream chunk boundaries.
- [Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security): the patch does not introduce renderer privileges, new IPC, or remote navigation. Existing context isolation and sandbox settings stay unchanged; it is not a full Electron security audit.
