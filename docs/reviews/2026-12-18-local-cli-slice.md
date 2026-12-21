# Local terminal view: staged read-only slice

**Verified against disposable fixtures.** This is a deliberately small first
CLI slice, not the full Assistant tool registry or a release approval.
The baseline is commit `bf1efa1f6f404daf1840b1df0ffd514d58108c31`,
tree `0254290bb38bd57160b4165492321c44f32dbf38`.

## What is available

Run from the repository root with its supported Python. The CLI itself only
requires the standard library. It does not start BearPlans.

- `python3 -m bearplans_cli tools` lists commands and needs no connection.
- `python3 -m bearplans_cli --port PORT status` checks a trusted, already-running
  instance on the explicit numeric port and reports its schema version.
- `python3 -m bearplans_cli --port PORT tasks --limit 10` reports task IDs,
  titles, completion and deadlines. The default is 20, max 50, in the existing
  service order. The output indicates how many tasks exist and whether the
  visible list was truncated. Notes and unknown fields are never printed.

Successful commands print one JSON object. Exit codes: **0** success; **2**
invalid or refused input; **3** unavailable or timed out; **4** incompatible
or oversized response. Errors are short, on stderr, with no response body or
terminal control characters copied to the diagnostic. No partial JSON is
printed on error.

## Boundaries

- Explicit port only: no environment default, profile discovery, port scan,
  browser, DNS hostname, proxy or redirects. Requests target literal
  `127.0.0.1`, use only GET and allow only `/api/health` and `/api/tasks`.
  Each request has a two-second I/O deadline and a one-MiB response body cap.
- `tasks` checks the existing health endpoint first. Health validates a
  recognizable response, not service identity. Loopback is not
  authentication or isolation from other local processes. Use only the port
  of a trusted BearPlans instance; this is not an integration for untrusted
  agents.
- The existing task-list endpoint uses the service's task domain read. Its
  response contains notes and is not server-paginated. The client receives it
  only over loopback, neither prints nor persists notes, and rejects
  oversized responses instead of fetching more. The displayed limit does
  not reduce the size of the existing service response.
- No change to existing API routes, schema, database ownership, dependencies,
  launch behavior, permissions or provider integration. The CLI cannot write,
  apply, undo, run a shell, use account tokens or invoke a model. Planning
  includes cached calendar data; other GET views may settle an expired timer.
  Those views are deliberately excluded pending a genuinely read-only
  contract.
- The local command allowlist does **not** replace existing canonical Assistant
  tool definitions or establish full CLI/Assistant parity. Future scopes
  such as browser/agent actors, new endpoints, permissions, proposals and
  model runs need separate acceptance. No gate is closed by this slice.

## Evidence

Linux cloud scratch checkout; repository-pinned dependencies, disposable
SQLite, empty credential location and a fresh network namespace. The CLI
transport is mocked, and the route contract test uses in-process ASGI,
without app lifespan or a listening socket. No personal database, live
service, installed app, provider or account was contacted.

- `tests/test_local_cli.py`: **38 passed**; checked exact dispatch, opt-in,
  malformed input, offline/timeout, redirects, response limits, minimum
  response shape, redacted/escaped JSON and unchanged logical database.
- With prior CLI readiness and assistant/G-06 fixtures: **195 passed**,
  zero skips.
- The full six-stage `tools/check.py` integration gate and macOS packaging
  were not rerun in this test lane. Real transport and the local installed
  build remain unverified. For later manual acceptance, use a trusted
  disposable service instance, pass its known port to the three commands
  above, and confirm exit 3 for `status` after that disposable service stops.
