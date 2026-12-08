# Job helper Chrome extension — 2026-12-07

Worker J3. The user authorized this feature on 2026-12-07. This slice is the Manifest V3 extension only. J1 owns the BearPlans routes and J2 owns the profile and pairing screens. No `backend/` or `frontend/` files were edited.

Verdict: **Pass with follow-ups.** The unpacked extension scans, drafts, and fills the Greenhouse, embedded-Greenhouse, Lever, and generic fixtures against a mock of the contract on `127.0.0.1:8823`. It does not submit. The real BearPlans routes and the in-app pairing screen are not in this tree, so pairing against the running app is still J1 and J2.

Environment: macOS 26.6.2, Node v24.21.0, Python 3.13.15 (repo `.venv`). Extension end-to-end used Playwright's Chromium for Testing 159.0.8154.6 with `--headless=new` (system Chrome was not used). Workspace base is `f51ea69` (`Fix tests after merging Feed branch`).

## What was built

A side panel the person opens from the toolbar. They pair it with a port and a token. **Scan this page** reads visible fields, including frames, and asks BearPlans for a fill plan. Each row shows the proposed value, a source badge, and a checkbox. Open questions can be drafted and revised in a small per-field chat. **Fill selected** writes the checked values into the page with the native value setter plus `input`, `change`, and `blur`, then outlines them briefly. File inputs are skipped. Submit, Next, and Apply are never clicked.

Load the built folder `extension/dist` (after `npm --prefix extension run build`), not the source folder.

## Files changed

- `extension/` — manifest, service worker, content script, side panel, options page, icons, unit tests, fixtures, mock, Playwright runner, README. Sources are listed below. `extension/node_modules/` and `extension/dist/` are gitignored.
- `tools/check.py` — after the existing steps, always runs extension unit tests; the full check also runs the extension Playwright test. `--fast` skips that Playwright step the same way it skips backend `e2e`.
- `.gitignore` — ignores `extension/node_modules/` and `extension/dist/`.
- `docs/reviews/2026-12-07-job-helper-extension.md` and `docs/reviews/evidence/2026-12-07-job-helper-extension/` — this note, screenshots, and `e2e-log.txt`.

Not edited, on purpose: `docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md`, `AGENTS.md`, `backend/`, `frontend/`.

Extension sources:

- `extension/manifest.json`, `extension/package.json`, `extension/package-lock.json`, `extension/tsconfig.json`, `extension/vitest.config.ts`, `extension/README.md`, `extension/scripts/build.mjs`
- `extension/src/` — `api.ts`, `background.ts`, `content.ts`, `errors.ts`, `extract.ts`, `fill.ts`, `merge.ts`, `options.ts`, `plan-ui.ts`, `settings.ts`, `sidepanel.ts`, `types.ts`
- `extension/pages/` — `options.html`, `sidepanel.html`, `ui.css`
- `extension/icons/icon16.png`, `icon32.png`, `icon48.png`, `icon128.png` (from `frontend/src/assets/logos/lotus-16b-ivory-gilded.svg`)
- `extension/tests/fixtures/` — `greenhouse.html`, `greenhouse-embed.html`, `greenhouse-frame.html`, `lever.html`, `generic.html`, `page.css`
- `extension/tests/unit/` — `extract.test.ts`, `fill.test.ts`, `plan.test.ts`, `jsdom.d.ts`
- `extension/tests/e2e/` — `mock-server.mjs`, `run.mjs`

## How to try it

The extension's default port is 8771, which is the port BearPlans uses. This worker's mock uses **8823**. Do not point a test at a real data folder.

```sh
npm --prefix extension ci
npm --prefix extension run build
npx --prefix extension playwright install chromium   # once, for the Playwright check
```

In Chrome: `chrome://extensions` → Developer mode → Load unpacked → `extension/dist`. Open the options page, set the port to the running BearPlans app, paste the token J2 shows, and choose **Test connection**. Then open a Greenhouse or Lever application (or `extension/tests/fixtures/` via the mock) and use **Scan this page** and **Fill selected**.

Automated check, from the repo root, with a disposable data folder (the script sets `BEARPLANS_DATA_DIR` and a missing `BEARPLANS_SECRETS_FILE` itself):

```sh
python3 tools/check.py
```

Extension only:

```sh
npm --prefix extension run test:unit
npm --prefix extension run test:e2e
```

The Playwright run starts the mock on `127.0.0.1:8823`, loads the unpacked extension, pairs it, and clicks scan → draft → fill on each fixture. Screenshots are written to `docs/reviews/evidence/2026-12-07-job-helper-extension/`.

## Checks

Extension unit tests: `tsc --noEmit` and vitest, **15 passed**.

Extension end-to-end: **9 passed** (`app not running`, `unpaired`, `paired`, `ai unavailable`, `draft and save`, `greenhouse fill`, `greenhouse iframe`, `lever fill`, `generic fill`). Browser mode that worked: headed Chromium with `--headless=new`. Plain headless did not expose a service worker; the runner falls through. Log: `docs/reviews/evidence/2026-12-07-job-helper-extension/e2e-log.txt`.

Clicked through in that Chromium, light and dark:

- Options: bad port says BearPlans is not running; wrong token says not paired; the test token says connected, profile saved, local AI ready (`qwen3:8b`).
- Greenhouse: profile badges for name, email, phone, work authorization, and sponsorship **No**; gender stays **Answer yourself** and is not filled; résumé is **Attach manually** and is not uploaded; a forced draft failure says local AI is unavailable; "mention my robotics project" then "make it shorter" rewrites the answer; **Save answer for reuse** succeeds; **Fill selected** writes the checked values. Submit was not clicked (`dataset.submitted` and `dataset.submitClicks` stayed unset).
- Embedded Greenhouse iframe: the panel reports Greenhouse, and first name plus email are filled inside the frame.
- Lever: full name, email, LinkedIn, city, and relocate **Yes** are filled. The unanswered "why" textarea stays empty.
- Generic: the React-style email control updates both the input and `#react-mirror`; city, GitHub, and relocate **Yes** are filled. Hidden inputs are not listed.

Screenshots (light and dark, panel and page, plus options):

- `options-light.png`, `options-dark.png`
- `greenhouse-panel-light.png`, `greenhouse-panel-dark.png`, `greenhouse-page-light.png`, `greenhouse-page-dark.png`
- `greenhouse-iframe-panel-light.png`, `greenhouse-iframe-panel-dark.png`, `greenhouse-iframe-page-light.png`, `greenhouse-iframe-page-dark.png`
- `lever-panel-light.png`, `lever-panel-dark.png`, `lever-page-light.png`, `lever-page-dark.png`
- `generic-panel-light.png`, `generic-panel-dark.png`, `generic-page-light.png`, `generic-page-dark.png`

`python3 tools/check.py` (second run, the one that passed):

```
BearPlans checks (full); disposable data: /var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-check-cduopja_/data
PASS            frontend typecheck       0.4s
PASS            frontend tests          10.7s — 362 passed | 1 skipped (363)
PASS            frontend build           0.6s
PASS            backend tests          336.0s — 1213 passed, 1 skipped in 335.46s (0:05:35)
PASS            extension unit           1.5s — 15 passed (15)
PASS            extension e2e           11.1s — 9 passed
check: all 6 steps passed in 360.3s
```

The first full run failed in backend browser tests only, before the extension steps:

- `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry[375-dark]` — checkbox expected to be focused (the known flake).
- `tests/test_drag_browser.py::test_within_day_reorder_keeps_time_conflict_retries_and_closed_week_is_read_only` — after the retry click, position stayed `0` instead of `1`.

Rerun alone, both passed (`4 passed in 7.28s`; the compact-week test is parametrized). The second full check then passed. Those tests do not import the extension. No test was deleted, skipped, or weakened.

## Contract changes needed

Implemented as specified, with these notes for J1:

1. The extension always sends `options` (an empty array when there are none) and sends `name`, `autocomplete`, and `placeholder` as strings (`""` when the page has none). `max_length` is omitted when the control has no usable maxlength. Labels are capped at 1 000 characters, each option at 500, and at most 80 options and 200 fields.
2. A page script cannot set the `Origin` header; Chromium sets it. The mock rejects any `Origin` that does not start with `chrome-extension://`, and it allows a **missing** `Origin` when the token matches, so a loopback service-worker fetch is not refused if Chromium omits the header. The contract text says the header must start with `chrome-extension://`. Please accept the origin Chromium actually sends on `fetch` from the extension service worker to `127.0.0.1`. If that fetch sometimes has no `Origin`, a missing origin on loopback plus a valid token should still succeed. Any `http` or `https` origin must stay 403 even with a token.
3. Draft requests use a 95 second client timeout and surface `ai_timeout` if the client aborts. The server timeout in the contract is 90 seconds.

## Handoff

- **J1.** Implement the extension routes in the contract below. No CORS headers. Loopback `Host` check stays. `/api/extension/status`, `/profile`, `/fill-plan`, `/draft`, and `/answers` require `X-BearPlans-Token` and an extension origin (see the note above). `/api/extension/pairing` stays same-origin UI only. Extension routes may only read the profile and saved answers, and create a saved answer. Errors stay `{"error":{"code","message"}}` with `extension_unpaired` (401), `cross_origin` (403), `ai_unavailable` (503), and `ai_timeout` (504).
- **J2.** The options page asks for the port (default **8771**) and the token shown once by BearPlans. **Test connection** calls `GET /api/extension/status`. The person must type the port of the app they actually started.
- **check.py.** The new steps are appended after backend tests. If another worker also edits `tools/check.py`, keep both additions.
- **Scope left out.** No auto-submit, no Workday adapter, no file-upload automation, no cloud calls, no Geist font (the panel uses the system font). Demographic and self-identification questions are left blank with the note "Answer yourself".
- **Host access.** `host_permissions` are `http://127.0.0.1/*`, `https://boards.greenhouse.io/*`, `https://job-boards.greenhouse.io/*`, and `https://jobs.lever.co/*`. Other sites are readable only after a toolbar click (`activeTab`). Scripts are injected on demand into all frames, not listed in the manifest.
- **Panel detail.** Select, radio, and checkbox values are edited as text (the option label, or a comma-separated list for a checkbox group). Fill matches option text. A native menu in the panel would be clearer later.
- **Stray file.** An empty `package-lock.json` at the repo root (no `package.json` beside it) was created by a mistaken `npm install` in the repo root. It is not part of this change and was not staged. Delete it if it is still untracked.

## Suggested commit message

```
feat: add Chrome extension for local job-application fill

Manifest V3 side panel reads Greenhouse, Lever, and generic
application fields, plans them with the local BearPlans app, and
writes only the values the person accepts. It never submits.
```

## Shared contract

Copied from the orchestrator agreement, 2026-12-07. Not changed by this worker.

# Job application helper — shared contract (agreed by the orchestrator, 2026-12-07)

User goal: a Chrome extension reads the blanks on a job-application page, sends them to the BearPlans app running locally, BearPlans fills simple fields from the user's saved profile and drafts open-ended answers with the LOCAL Ollama model (qwen3:8b / qwen3:4b at 127.0.0.1:11434, the same one the Assistant uses); a side-panel chat lets the user revise drafts; the user reviews everything and the extension writes approved values into the page. The extension NEVER submits a form or clicks a submit/next button. No cloud models, no network except 127.0.0.1. MVP sites: Greenhouse (boards.greenhouse.io, job-boards.greenhouse.io, embedded Greenhouse iframes) and Lever (jobs.lever.co), plus a best-effort generic fallback. Workday and others are later.

Three builders work in parallel against THIS contract. Do not change it on your own; if something is wrong or missing, implement the closest faithful version and record the proposed change under "Contract changes needed" in your review file.

## Data shapes (JSON)

Profile (all fields optional strings unless noted; empty string = not set):
{
  "revision": int,                       // server-owned, increments on every save
  "full_name", "preferred_name", "first_name", "last_name", "pronouns",
  "email", "phone",
  "address_line", "city", "region", "postal_code", "country",
  "linkedin_url", "github_url", "portfolio_url", "other_urls": [string],
  "work_authorization": string,          // free text, e.g. "US citizen"
  "requires_sponsorship": bool | null,
  "willing_to_relocate": bool | null,
  "earliest_start_date": string,         // YYYY-MM-DD or ""
  "education": [{"school","degree","major","gpa","start_date","end_date"}],
  "experience": [{"company","title","location","start_date","end_date","summary"}],
  "skills": [string],
  "resume_text": string,                 // plain text, max 50 000 chars
  "updated_at": string | null            // ISO 8601 UTC
}

SavedAnswer: {"id": string, "question": string, "answer": string, "created_at": string, "updated_at": string}
(question max 1 000 chars, answer max 10 000 chars)

PageField (sent by the extension):
{"field_id": string (extension-generated, unique per page), "label": string, "type": "text"|"textarea"|"email"|"tel"|"url"|"number"|"date"|"select"|"radio"|"checkbox"|"file",
 "required": bool, "options": [string] (select/radio/checkbox-group only), "name": string?, "autocomplete": string?, "placeholder": string?, "max_length": int?}

PageInfo: {"url": string, "title": string, "host": string, "site": "greenhouse"|"lever"|"generic"}

## Routes for the BearPlans web UI (normal same-origin rules, unchanged)
- GET  /api/profile                         -> Profile (empty profile with revision 0 if never saved)
- PUT  /api/profile   body: Profile fields + "revision" (the revision the edit started from)
                                            -> Profile; 409 {"error":{"code":"revision_conflict",...}} if stale; 422 on validation
- GET  /api/answers                         -> {"answers": [SavedAnswer]} newest first
- POST /api/answers   {"question","answer"} -> SavedAnswer (201)
- PATCH /api/answers/{id} {"question"?,"answer"?} -> SavedAnswer; 404 answer_not_found
- DELETE /api/answers/{id}                  -> 204
- GET  /api/extension/pairing               -> {"paired": bool, "token_hint": string|null (last 4 chars), "paired_at": string|null}
- POST /api/extension/pairing               -> {"token": string, "token_hint": string, "paired_at": string}   // creates or ROTATES the token; full token is returned ONLY here, once
- DELETE /api/extension/pairing             -> 204 (unpair; old token stops working immediately)

## Routes for the Chrome extension
Called from the extension's background service worker with host permission http://127.0.0.1/* (extension service workers with host permissions are not subject to CORS — the server must NOT add any CORS headers, AGENTS.md "No CORS" stays true).
Every request must carry header  X-BearPlans-Token: <token>.
- GET  /api/extension/status      -> {"ok": true, "app": "BearPlans", "ai_available": bool, "model": string|null, "profile_filled": bool}
- GET  /api/extension/profile     -> Profile
- POST /api/extension/fill-plan   body: {"page": PageInfo, "job_description": string (max 20 000), "fields": [PageField] (max 200)}
      -> {"fields": [{"field_id", "value": string|bool|[string]|null, "source": "profile"|"saved_answer"|"none", "matched_key": string|null, "needs_ai": bool, "note": string|null}]}
      Deterministic and fast (no model call). Maps labels/name/autocomplete/type to profile keys (name, email, phone, links, location, school, degree, major, GPA, graduation date, work authorization, sponsorship yes/no, relocate, start date...), picks the matching option for select/radio (case-insensitive, e.g. sponsorship false -> "No"), reuses a SavedAnswer whose question closely matches the label, never guesses demographic/EEO/self-identification answers (value null, note "Answer yourself"), type "file" -> value null, note "Attach manually". needs_ai = true for open-ended textarea/text questions with no profile or saved match.
- POST /api/extension/draft       body: {"page": PageInfo, "job_description": string, "field": PageField, "instruction": string? (max 2 000), "history": [{"role":"user"|"assistant","content": string}] (max 10)}
      -> {"text": string, "model": string}
      Uses local Ollama only, grounded in Profile + saved answers + job description; respects field.max_length; never invents employers, degrees, dates or facts not in the profile (say what is missing instead). Never runs inside a write transaction. Errors: 503 {"error":{"code":"ai_unavailable"}} when Ollama is down; 504 "ai_timeout" after 90 s.
- POST /api/extension/answers     {"question","answer"} -> SavedAnswer (201)   // save an edited answer for reuse

Errors always use the existing structured shape {"error": {"code", "message"}}.
Extension auth errors: missing/invalid token -> 401 "extension_unpaired"; Origin not chrome-extension://... -> 403 "cross_origin".

## Security rules (non-negotiable)
- Keep the loopback Host check for every request. Keep the same-origin mutation check for every route EXCEPT /api/extension/status, /profile, /fill-plan, /draft, /answers, which instead require: Origin header starting with "chrome-extension://" AND a valid X-BearPlans-Token (constant-time compare). A request from any web page origin to these routes is rejected 403 even with a token. /api/extension/pairing stays UI-only (same-origin) — an extension or web page can never create, read or rotate the token.
- The token is 32+ random bytes (secrets.token_urlsafe), stored only in the owner-only secrets folder via backend/platform/secrets.py conventions (e.g. a key in bearplans.secrets.env or a sibling file there), never in the database, never logged, never returned except by POST /api/extension/pairing.
- Extension routes can only read the profile/saved answers and create saved answers. They cannot touch tasks, plans, timers, connections or settings.
- Request size limits as above (reject 413/422 when exceeded).
- The extension stores the token in chrome.storage.local, injects scripts only on demand (activeTab + scripting, or the listed MVP hosts), and never sends page content anywhere except http://127.0.0.1:<port>.
