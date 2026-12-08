# Job application helper — backend (2026-12-07)

Worker J1, backend lane. Branch `ao/dev/task-worker-j1/root`, starting commit `f51ea69` (same as `origin/main` at the start of this work). No commit, push, or pull request. `docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md`, and `AGENTS.md` were not edited.

**Verdict: Pass with follow-ups.** The routes, schema 27 upgrade, pairing rules, Greenhouse/Lever mapping, and local draft behave as the contract requires. This lane has no interface, so there is no light/dark click-through here. The full `python3 tools/check.py` result is in [Checks](#checks). J2 (BearPlans page) and J3 (Chrome extension) still have to build against this contract.

The user explicitly authorized this feature on 2026-12-07 (local Chrome extension and local AI, no cloud). That is the one-build override for the gate limit. Six user-owned blocking gates were already open (trial G-14, G-16, G-18; alpha G-04, G-05, G-06). This slice changes the schema, so it is not a restyle-only screen. A proposed gate, with no id, is at the end. It was not added to `docs/GATES.md`.

Environment: macOS, Python in this worktree's `.venv`, Node used by `tools/check.py`. This is not Mac sleep/wake evidence and not an M2 hardware acceptance.

## What I built

- Schema 27 adds one `applicant_profile` row and `saved_answers`. Tasks, plans, timers, and closed weeks are untouched. The pairing token is not in the database.
- Profile get/save is a full replace with a revision check. Saved answers have create, update, and delete. Writes go through `Database.write()`.
- Pairing token: 32 random bytes from `secrets.token_urlsafe`, stored as `extension_pairing_token` in the owner-only secrets file. `paired_at` is in that folder's `status.json`. The full token is returned only by `POST /api/extension/pairing`. Rotate and delete take effect on the next request.
- Extension routes accept `Origin: chrome-extension://...` or a missing Origin, and require `X-BearPlans-Token` in both cases. Any http, https, or other non-extension Origin is 403 even with a valid token. A missing or wrong token is 401. Pairing stays same-origin for every method, including GET. No CORS headers are added. The loopback Host check still runs first.
- Fill-plan is a pure function. It maps Greenhouse and Lever labels to profile facts, picks select/radio options, reuses a close saved answer, refuses EEO questions, and tells the extension to attach files manually.
- Drafts use the existing `OllamaProvider` (`complete()`, same loopback client, `think: false`, 90 second timeout). The prompt is grounded in the profile, relevant saved answers, and the job description. Tests use a fake model. One real draft against local `qwen3:8b` is in the transcript.

## Files changed

- `backend/storage/migrations/0027_job_application_helper.sql`
- `backend/domain/errors.py`
- `backend/domain/profile.py`
- `backend/domain/saved_answers.py`
- `backend/domain/extension_pairing.py`
- `backend/domain/job_fields.py`
- `backend/domain/job_draft.py`
- `backend/platform/ollama.py` (`OllamaProvider.complete` only; `chat()` is unchanged)
- `backend/routes/profile.py`
- `backend/routes/extension.py`
- `backend/app.py` (middleware, error handlers, routers, Google-sync nudge exclusion)
- `tests/test_job_profile.py`
- `tests/test_job_fields.py`
- `tests/test_job_extension.py`
- `tests/test_job_draft.py`
- `docs/reviews/2026-12-07-job-helper-backend.md`
- `docs/reviews/evidence/2026-12-07-job-helper-backend/curl-8821.txt`
- `docs/reviews/evidence/2026-12-07-job-helper-backend/server-8821.txt`
- `docs/reviews/evidence/2026-12-07-job-helper-backend/check-py.txt`
- `docs/reviews/evidence/2026-12-07-job-helper-backend/check-py-409.txt`
- `docs/reviews/evidence/2026-12-07-job-helper-backend/check-py-origin.txt`

Nothing under `frontend/` or `extension/` was edited.

## How to try it

Use a disposable data folder and port 8821. Do not use port 8771, and do not point this at `~/Library/Application Support/BearPlans`.

```sh
D=$(mktemp -d)
BEARPLANS_DATA_DIR="$D" .venv/bin/python -m backend --no-browser --port 8821
```

That is the process `launch.py` starts after the venv and frontend build exist. The manual run used this command so it would not rebuild the frontend while `tools/check.py` was building it. The app's normal port is 8765 (`BEARPLANS_PORT`).

Then, from another shell:

1. `GET /api/profile` returns revision 0.
2. `PUT /api/profile` with every profile key and `"revision": 0`.
3. `POST /api/answers` with a question and answer.
4. `POST /api/extension/pairing` once. Keep the token. Later responses must not contain it.
5. Call extension routes with `X-BearPlans-Token`. `Origin: chrome-extension://testid` works, and so does a request that omits Origin. An http or https Origin is rejected.
6. `POST /api/extension/fill-plan` with a Greenhouse-style field list.
7. `POST /api/extension/draft` for one open question. Ollama must be running at `127.0.0.1:11434` with `qwen3:8b` or `qwen3:4b`.
8. `DELETE /api/extension/pairing`. The old token then returns 401.

The redacted transcript of that sequence is [evidence/2026-12-07-job-helper-backend/curl-8821.txt](evidence/2026-12-07-job-helper-backend/curl-8821.txt) and is pasted below.

## Checks

Focused tests, this worktree, `.venv`:

```text
.venv/bin/python -m pytest tests/test_job_fields.py tests/test_job_profile.py tests/test_job_extension.py tests/test_job_draft.py -q
32 passed in 3.73s
```

That includes the schema-26 upgrade with existing tasks and placements, a failed migration rolled back and retried, a real process restart, revision conflicts, the origin/token matrix, no CORS headers, every other mutating route rejecting `chrome-extension://` even with a token, Greenhouse/Lever labels, and drafts against a fake model with `Database.write` asserted unused.

Manual service, disposable data, port 8821, 2026-12-07 6:03 PM Pacific (2026-12-08 02:03 UTC):

- Health reported schema 27.
- Fill-plan mapped First Name, Legal last name, email, phone, LinkedIn, Website, work authorization Yes, sponsorship No, School, Degree Bachelor of Science, Discipline, GPA 3.85, Current company, and the saved "Why this company?" answer.
- Graduation date (education still in progress) was "Not in your profile". Gender and veteran status were "Answer yourself". Resume file was "Attach manually". The open role question had `needs_ai: true`.
- Real draft, model `qwen3:8b`: "I’m excited to build local software that helps people plan offline. Python and careful data handling align with my skills and experience."
- After unpair, the secrets file had no pairing key, `status.json` was `{}`, and the sqlite file and server log did not contain the token hint.

`python3 tools/check.py` (full, including browser tests) was run from this worktree. Output tail:

```text
BearPlans checks (full); disposable data: disposable temp folder
PASS            frontend typecheck       0.8s
PASS            frontend tests          11.2s — 362 passed | 1 skipped (363)
PASS            frontend build           1.1s
PASS            backend tests          353.5s — 1245 passed, 1 skipped in 352.66s (0:05:52)
check: all 4 steps passed in 366.6s
```

The known browser flake `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry` did not fail. No test was deleted, skipped, or weakened. The one skipped test is the existing frontend skip, not one of these.

After the 409 amendment, `python3 tools/check.py` passed again: frontend typecheck 0.4s, frontend tests 10.1s (362 passed, 1 skipped), frontend build 0.6s, backend tests 325.2s (1246 passed, 1 skipped). All 4 steps passed in 336.2s.

After the J3 origin and field-limit clarifications, `python3 tools/check.py` passed again. The log is [evidence/2026-12-07-job-helper-backend/check-py-origin.txt](evidence/2026-12-07-job-helper-backend/check-py-origin.txt).

```text
BearPlans checks (full); disposable data: disposable temp folder
PASS            frontend typecheck       0.4s
PASS            frontend tests           9.9s — 362 passed | 1 skipped (363)
PASS            frontend build           0.6s
PASS            backend tests          333.8s — 1248 passed, 1 skipped in 333.29s (0:05:33)
check: all 4 steps passed in 344.7s
```

The compact-week flake did not fail. The two new backend tests are the origin matrix and the field limits. No test was deleted, skipped, or weakened.

## Contract

Copied unchanged from the orchestrator, 2026-12-07.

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

## Contract clarifications

These are the choices this backend implements. They do not change the contract.

- `PUT /api/profile` is a full replace. Every profile key is required (empty string allowed). `updated_at` may be omitted and is ignored; the server sets it. A partial body is 422 so a client cannot wipe fields by leaving them out.
- 413 `payload_too_large` is used for resume 50 000, question 1 000, answer 10 000, job description 20 000, instruction 2 000, 10 history turns, and a raw body over 1 048 576 bytes on these routes. 422 `invalid_input` is used for format, extra fields, bad dates, and the field-list caps in [Contract changes](#contract-changes) (label, option text, option count, and field count), plus other structural caps (name lengths, education/experience/skill counts).
- Error objects may also include `field`, matching the rest of BearPlans.
- Notes beyond the contract's two phrases: "Not in your profile" and "No matching choice".
- `matched_key` is the profile key (`education.school`, `education.degree`, `education.major`, `education.gpa`, `education.end_date`, `experience.company`, `experience.title`, `experience.location`, `other_urls`, and the plain keys) or the saved-answer id.
- A profile match wins over a saved answer. A recognized but empty fact does not set `needs_ai` (the model must not invent a name). `needs_ai` is true only for `text` or `textarea` with no identified key and no saved match.
- EEO is decided before saved answers and is never filled. `file` is decided first. Consent checkboxes ("I agree", "I certify", "I acknowledge") are not auto-checked.
- Saved-answer match threshold is 0.9 after normalizing words. A length ratio under 0.72 scores 0, so "School" does not match a long question and "Why this company?" does not match "Why this industry?".
- Essay labels (why, how, describe, explain, tell, interest, cover letter) do not copy company, school, title, degree, major, skills, or location into the essay.
- Work-authorization text maps to Yes/No only for clear phrases (citizen, permanent resident, green card, authorized, eligible, or a plain yes/no). "H-1B" does not become Yes. Sponsorship uses `requires_sponsorship` only.
- Website uses `portfolio_url`, then `other_urls[0]`. First and last names are derived from `full_name` when those parts are empty. The in-progress education entry (blank end date) is the one used for school, degree, major, and GPA. The current job is the experience entry with a blank end date.
- A school form's "School start date" is not the applicant's earliest start date, and it is left blank.
- Checkbox with no options returns a bool. Checkbox with options returns a list of one option string. Select and radio return the page's original option string.
- `job_description` is size-checked on fill-plan and not used for the deterministic map.
- Status `model` is `qwen3:8b` if installed, else `qwen3:4b`, else null. `ai_available` is true when Ollama lists models, even if neither preferred model is installed. Draft then returns 503.
- Draft calls `provider.check_model`, so a remote model or a model without tool capability is `ai_unavailable`, the same gate the Assistant uses. `complete()` always sends `think: false` and returns only the answer text.
- The token hint is the last 4 characters, computed on read. Pairing does not pin an extension id. A stored token shorter than 32 characters never matches.
- Profile, answer, and extension mutations do not wake Google sync. Other mutations still do.
- Loopback GET of the ordinary UI routes, including `GET /api/profile` and `GET /api/answers`, stays open without a token. That is the existing local-read behavior. The extension must call `/api/extension/profile` and the other extension routes, which require the token. Pairing GET is the exception: a cross-origin GET is 403.

## Contract changes

Approved by the orchestrator, from the UI worker. `PUT /api/profile` still returns 409 `revision_conflict` when `revision` is stale, and the saved row is unchanged. The body now includes the current revision and the current profile so the page can merge the user's edits and retry without a second read:

```json
{"error": {"code": "revision_conflict", "message": "...", "revision": 1, "profile": {}}}
```

`revision` is the integer on the saved profile. `profile` is the full current Profile, including that same revision. When nothing has been saved, both are revision 0 and `profile` is the empty profile. The response still includes `field: "revision"`, as other BearPlans errors do. Covered by `test_stale_revision_returns_the_current_profile_for_retry` and `test_conflict_before_first_save_returns_an_empty_profile`.

Approved by the orchestrator, from the extension worker (J3).

1. Origin on `/api/extension/status`, `/profile`, `/fill-plan`, `/draft`, and `/answers` only. A request is accepted when Origin starts with `chrome-extension://`, or when the Origin header is missing. Both cases still require a valid `X-BearPlans-Token`. Chromium may omit Origin on a service-worker fetch to loopback. A blank Origin is treated as missing. Any other Origin, including `http://127.0.0.1:8765`, `https://...`, and the string `null`, is 403 `cross_origin` even with a valid token. That check happens before the token check, so a web page with a wrong token is still 403, not 401. A missing Origin with a missing or wrong token is 401 `extension_unpaired`. Pairing stays same-origin for every method: the BearPlans page may call it, and `chrome-extension://` or another site may not. A missing Origin on pairing is still allowed, the same as local curl, because the page and the tests omit Origin. Covered by `test_extension_accepts_extension_or_missing_origin_and_rejects_web` and the updated matrix in `test_extension_routes_require_extension_origin_and_token`. The earlier curl transcript does not include a missing-Origin extension call; it was recorded before this change.

2. The extension sends `options` as an array (`[]` when there are none) and `name`, `autocomplete`, and `placeholder` as strings (`""` when absent). `max_length` is omitted when unknown. The server accepts that shape. `null` for those three strings is 422. The same limits the extension enforces are checked here, and one past any of them is 422 `invalid_input`: label 1 000 characters, each option 500 characters, 80 options, 200 fields. More than 200 fields was previously 413; it is now 422. Job description, instruction, history, and a raw body over 1 MiB stay 413. Covered by `test_extension_field_limits_match_the_client`.

3. The extension's draft client times out at 95 seconds. The server stays at 90 seconds and returns 504 `ai_timeout`. No timeout change was made. `DRAFT_TIMEOUT_SECONDS` is 90, and the draft tests still expect that.

## Contract changes needed

None required for J2 or J3 to build. Two follow-ups if we want the contract tighter later:

- Say explicitly that ordinary loopback GETs of `/api/profile` and `/api/answers` do not require the pairing token, and that the extension must not use those URLs.
- Say that a draft request for an EEO field is refused without calling the model. Today fill-plan refuses those fields, and the draft prompt tells the model not to answer them, but the draft route still calls Ollama if the extension asks.

## Handoff

### J2 — BearPlans page

- Build the profile page, saved answers, and pairing panel against the routes above. Do not change them.
- Load the profile, edit it, and PUT the whole object with the revision you loaded. On 409, keep the user's edits, take `error.revision` and `error.profile`, and PUT again. No second GET is required. Keep their typing available on 422 and 413.
- `requires_sponsorship` and `willing_to_relocate` are JSON `true`, `false`, or `null`. The strings `"true"` and `"false"` are rejected.
- Answers are newest first. DELETE returns an empty 204, not JSON `null`.
- Pairing: GET shows paired, the last 4 characters, and `paired_at`. POST returns the full token once; the page must show it for the user to copy and then drop it. DELETE unpairs. Do not log the token or put it in localStorage on the web page.
- There is no UI in this lane. Light and dark review of the page belongs to J2.

### J3 — Chrome extension

- Send `X-BearPlans-Token` on every extension route. `Origin: chrome-extension://<id>` is accepted, and so is a missing Origin, which Chromium may omit on a service-worker fetch to loopback. Any http or https Origin is 403 even with a valid token, including the BearPlans page at `http://127.0.0.1:<port>`. Do not expect CORS headers. Call from the service worker with host permission `http://127.0.0.1/*`.
- Send `options` (an empty array when there are none) and `name`, `autocomplete`, and `placeholder` as strings, using `""` when the page has none. Omit `max_length` when it is unknown. Keep each label to 1 000 characters, each option to 500, each field to 80 options, and each request to 200 fields. One past those limits is 422.
- The draft client timeout is 95 seconds. The server stops at 90 seconds and returns 504 `ai_timeout`. Treat that 504 as the timeout.
- The app's normal port is 8765. This review used 8821. Do not assume 8771.
- Store the token in `chrome.storage.local`. Never send page content anywhere except `http://127.0.0.1:<port>`.
- Fill-plan values are a string, a bool, a list of strings, or null. Use `needs_ai` to decide when to call draft. Show `note` when it is "Answer yourself", "Attach manually", "Not in your profile", or "No matching choice".
- Do not write a file input, an EEO answer, or a null value into the page. Never click submit or next.
- Draft `history` is at most 10 turns of `user` or `assistant`. 503 `ai_unavailable` and 504 `ai_timeout` leave the page unchanged. Saving an edited answer is `POST /api/extension/answers`, not the UI answers route (that route rejects the extension origin).

## Proposed gate (no id)

Do not treat this as opened. The merge onto `main` should add it to `docs/GATES.md` if the user still wants a hands-on check.

| Id | Check | Owner | What to do | Blocks | Evidence | Opened |
| --- | --- | --- | --- | --- | --- | --- |
| (none yet) | Save a profile, pair the extension from the BearPlans page, and on a Greenhouse or Lever application confirm simple fields fill, gender/veteran/disability stay blank, a file says to attach it yourself, and one drafted answer uses only saved facts. The extension must not submit the form. | User | About 15 minutes, after the page and the extension exist. Use a disposable data folder if you are not ready to save a real profile. | Calling the job-application helper done | Agent curl transcript in this review is not the user's check | 2026-12-07 |

## Suggested commit message

```text
feat: add local job-application profile, pairing, and drafts

Store one applicant profile and reusable answers in schema 27, pair a
Chrome extension with a secrets-file token, and map Greenhouse and Lever
fields without a model. Open answers draft through the existing Ollama
client.
```

## Manual transcript

Token redacted. Same text as `docs/reviews/evidence/2026-12-07-job-helper-backend/curl-8821.txt`.

```text
## GET /api/health
status: 200
cors headers: none
headers: {"content-length": "35", "content-type": "application/json"}
{
  "status": "ok",
  "schema_version": 27
}

## GET /api/profile (empty)
status: 200
cors headers: none
headers: {"content-length": "437", "content-type": "application/json"}
{
  "revision": 0,
  "full_name": "",
  "preferred_name": "",
  "first_name": "",
  "last_name": "",
  "pronouns": "",
  "email": "",
  "phone": "",
  "address_line": "",
  "city": "",
  "region": "",
  "postal_code": "",
  "country": "",
  "linkedin_url": "",
  "github_url": "",
  "portfolio_url": "",
  "other_urls": [],
  "work_authorization": "",
  "requires_sponsorship": null,
  "willing_to_relocate": null,
  "earliest_start_date": "",
  "education": [],
  "experience": [],
  "skills": [],
  "resume_text": "",
  "updated_at": null
}

## PUT /api/profile
status: 200
cors headers: none
headers: {"content-length": "983", "content-type": "application/json"}
{
  "revision": 1,
  "full_name": "Ada Lovelace",
  "preferred_name": "Ada",
  "first_name": "",
  "last_name": "",
  "pronouns": "she/her",
  "email": "ada@example.com",
  "phone": "510-555-0100",
  "address_line": "1 Analytical Engine Way",
  "city": "Berkeley",
  "region": "CA",
  "postal_code": "94704",
  "country": "United States",
  "linkedin_url": "https://www.linkedin.com/in/ada",
  "github_url": "https://github.com/ada",
  "portfolio_url": "",
  "other_urls": [
    "https://ada.example"
  ],
  "work_authorization": "US citizen",
  "requires_sponsorship": false,
  "willing_to_relocate": false,
  "earliest_start_date": "2026-06-01",
  "education": [
    {
      "school": "University of California, Berkeley",
      "degree": "B.S.",
      "major": "Computer Science",
      "gpa": "3.85",
      "start_date": "2023-08-01",
      "end_date": ""
    }
  ],
  "experience": [
    {
      "company": "Bear Plans",
      "title": "Engineer",
      "location": "Berkeley",
      "start_date": "2024-01-01",
      "end_date": "",
      "summary": "Local planning."
    }
  ],
  "skills": [
    "Python",
    "C++"
  ],
  "resume_text": "Ada Lovelace builds local software.",
  "updated_at": "2026-12-08T02:03:38.989251Z"
}

## PUT /api/profile stale revision
status: 409
cors headers: none
headers: {"content-length": "146", "content-type": "application/json"}
{
  "error": {
    "code": "revision_conflict",
    "field": "revision",
    "message": "This profile changed after you opened it. Reload the profile and save again."
  }
}

## POST /api/answers
status: 201
cors headers: none
headers: {"content-length": "202", "content-type": "application/json"}
{
  "id": "804f3a95-9f17-475f-8893-6fedb3050b47",
  "question": "Why this company?",
  "answer": "I want to build local tools.",
  "created_at": "2026-12-08T02:03:39.004779Z",
  "updated_at": "2026-12-08T02:03:39.004779Z"
}

## GET /api/answers
status: 200
cors headers: none
headers: {"content-length": "216", "content-type": "application/json"}
{
  "answers": [
    {
      "id": "804f3a95-9f17-475f-8893-6fedb3050b47",
      "question": "Why this company?",
      "answer": "I want to build local tools.",
      "created_at": "2026-12-08T02:03:39.004779Z",
      "updated_at": "2026-12-08T02:03:39.004779Z"
    }
  ]
}

## PATCH /api/answers/{id}
status: 200
cors headers: none
headers: {"content-length": "217", "content-type": "application/json"}
{
  "id": "804f3a95-9f17-475f-8893-6fedb3050b47",
  "question": "Why this company?",
  "answer": "I want to build local tools for one person.",
  "created_at": "2026-12-08T02:03:39.004779Z",
  "updated_at": "2026-12-08T02:03:39.024731Z"
}

## GET /api/extension/pairing (before)
status: 200
cors headers: none
headers: {"content-length": "51", "content-type": "application/json"}
{
  "paired": false,
  "token_hint": null,
  "paired_at": null
}

## POST /api/extension/pairing (token redacted)
full token removed from this transcript
status: 200
cors headers: none
headers: {"content-length": "117", "content-type": "application/json"}
{
  "token": "[REDACTED]",
  "token_hint": "x_uU",
  "paired_at": "2026-12-08T02:03:39.032504Z"
}

## GET /api/extension/pairing (hint only)
status: 200
cors headers: none
headers: {"content-length": "77", "content-type": "application/json"}
{
  "paired": true,
  "token_hint": "x_uU",
  "paired_at": "2026-12-08T02:03:39.032504Z"
}

## GET /api/extension/status web origin with token
status: 403
cors headers: none
headers: {"content-length": "83", "content-type": "application/json"}
{
  "error": {
    "code": "cross_origin",
    "message": "Cross-origin changes are not allowed."
  }
}

## GET /api/extension/profile extension origin, no token
status: 401
cors headers: none
headers: {"content-length": "121", "content-type": "application/json"}
{
  "error": {
    "code": "extension_unpaired",
    "message": "This extension is not paired. Pair it from BearPlans, then try again."
  }
}

## GET /api/extension/profile wrong token
status: 401
cors headers: none
headers: {"content-length": "121", "content-type": "application/json"}
{
  "error": {
    "code": "extension_unpaired",
    "message": "This extension is not paired. Pair it from BearPlans, then try again."
  }
}

## GET /api/extension/status bad host
status: 400
cors headers: none
headers: {"content-length": "82", "content-type": "application/json"}
{
  "error": {
    "code": "invalid_host",
    "message": "Requests must address this computer."
  }
}

## POST /api/extension/pairing from extension origin
status: 403
cors headers: none
headers: {"content-length": "83", "content-type": "application/json"}
{
  "error": {
    "code": "cross_origin",
    "message": "Cross-origin changes are not allowed."
  }
}

## OPTIONS /api/extension/draft from a web page
status: 403
cors headers: none
headers: {"content-length": "83", "content-type": "application/json"}
{
  "error": {
    "code": "cross_origin",
    "message": "Cross-origin changes are not allowed."
  }
}

## POST /api/tasks from extension origin with token
status: 403
cors headers: none
headers: {"content-length": "83", "content-type": "application/json"}
{
  "error": {
    "code": "cross_origin",
    "message": "Cross-origin changes are not allowed."
  }
}

## GET /api/extension/status paired
status: 200
cors headers: none
headers: {"content-length": "90", "content-type": "application/json"}
{
  "ok": true,
  "app": "BearPlans",
  "ai_available": true,
  "model": "qwen3:8b",
  "profile_filled": true
}

## GET /api/extension/profile paired
status: 200
cors headers: none
headers: {"content-length": "983", "content-type": "application/json"}
{
  "revision": 1,
  "full_name": "Ada Lovelace",
  "preferred_name": "Ada",
  "first_name": "",
  "last_name": "",
  "pronouns": "she/her",
  "email": "ada@example.com",
  "phone": "510-555-0100",
  "address_line": "1 Analytical Engine Way",
  "city": "Berkeley",
  "region": "CA",
  "postal_code": "94704",
  "country": "United States",
  "linkedin_url": "https://www.linkedin.com/in/ada",
  "github_url": "https://github.com/ada",
  "portfolio_url": "",
  "other_urls": [
    "https://ada.example"
  ],
  "work_authorization": "US citizen",
  "requires_sponsorship": false,
  "willing_to_relocate": false,
  "earliest_start_date": "2026-06-01",
  "education": [
    {
      "school": "University of California, Berkeley",
      "degree": "B.S.",
      "major": "Computer Science",
      "gpa": "3.85",
      "start_date": "2023-08-01",
      "end_date": ""
    }
  ],
  "experience": [
    {
      "company": "Bear Plans",
      "title": "Engineer",
      "location": "Berkeley",
      "start_date": "2024-01-01",
      "end_date": "",
      "summary": "Local planning."
    }
  ],
  "skills": [
    "Python",
    "C++"
  ],
  "resume_text": "Ada Lovelace builds local software.",
  "updated_at": "2026-12-08T02:03:38.989251Z"
}

## POST /api/extension/fill-plan greenhouse-style
status: 200
cors headers: none
headers: {"content-length": "2366", "content-type": "application/json"}
{
  "fields": [
    {
      "field_id": "first",
      "value": "Ada",
      "source": "profile",
      "matched_key": "first_name",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "last",
      "value": "Lovelace",
      "source": "profile",
      "matched_key": "last_name",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "email",
      "value": "ada@example.com",
      "source": "profile",
      "matched_key": "email",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "phone",
      "value": "510-555-0100",
      "source": "profile",
      "matched_key": "phone",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "linkedin",
      "value": "https://www.linkedin.com/in/ada",
      "source": "profile",
      "matched_key": "linkedin_url",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "website",
      "value": "https://ada.example",
      "source": "profile",
      "matched_key": "other_urls",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "auth",
      "value": "Yes",
      "source": "profile",
      "matched_key": "work_authorization",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "sponsor",
      "value": "No",
      "source": "profile",
      "matched_key": "requires_sponsorship",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "school",
      "value": "University of California, Berkeley",
      "source": "profile",
      "matched_key": "education.school",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "degree",
      "value": "Bachelor of Science",
      "source": "profile",
      "matched_key": "education.degree",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "major",
      "value": "Computer Science",
      "source": "profile",
      "matched_key": "education.major",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "gpa",
      "value": "3.85",
      "source": "profile",
      "matched_key": "education.gpa",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "grad",
      "value": null,
      "source": "none",
      "matched_key": "education.end_date",
      "needs_ai": false,
      "note": "Not in your profile"
    },
    {
      "field_id": "company",
      "value": "Bear Plans",
      "source": "profile",
      "matched_key": "experience.company",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "gender",
      "value": null,
      "source": "none",
      "matched_key": null,
      "needs_ai": false,
      "note": "Answer yourself"
    },
    {
      "field_id": "veteran",
      "value": null,
      "source": "none",
      "matched_key": null,
      "needs_ai": false,
      "note": "Answer yourself"
    },
    {
      "field_id": "resume",
      "value": null,
      "source": "none",
      "matched_key": null,
      "needs_ai": false,
      "note": "Attach manually"
    },
    {
      "field_id": "why",
      "value": "I want to build local tools for one person.",
      "source": "saved_answer",
      "matched_key": "804f3a95-9f17-475f-8893-6fedb3050b47",
      "needs_ai": false,
      "note": null
    },
    {
      "field_id": "cover",
      "value": null,
      "source": "none",
      "matched_key": null,
      "needs_ai": true,
      "note": null
    }
  ]
}

## POST /api/extension/draft (local Ollama)
status: 200
cors headers: none
headers: {"content-length": "169", "content-type": "application/json"}
{
  "text": "I’m excited to build local software that helps people plan offline. Python and careful data handling align with my skills and experience.",
  "model": "qwen3:8b"
}

## POST /api/extension/answers
status: 201
cors headers: none
headers: {"content-length": "260", "content-type": "application/json"}
{
  "id": "fbf1de9f-a1da-403e-a629-d260da068bf5",
  "question": "Why are you interested in this role?",
  "answer": "I want to build a local planner and keep the data on this computer.",
  "created_at": "2026-12-08T02:03:43.843175Z",
  "updated_at": "2026-12-08T02:03:43.843175Z"
}

## DELETE /api/answers/{id}
status: 204
cors headers: none

## DELETE /api/extension/pairing
status: 204
cors headers: none

## GET /api/extension/profile after unpair
status: 401
cors headers: none
headers: {"content-length": "121", "content-type": "application/json"}
{
  "error": {
    "code": "extension_unpaired",
    "message": "This extension is not paired. Pair it from BearPlans, then try again."
  }
}
```

