# Job-application helper — web UI

December 7, 2026. Worker J2, frontend lane. Branch `ao/dev/task-worker-j2/root` at `f51ea69` (same commit as `origin/main` when this work started). This change is not committed. No push and no pull request.

Environment: macOS 26.6.2, Python 3.13.15, Node v24.21.0, Chrome through Playwright. Click-through used a disposable data folder `/tmp/bearplans-j2.T0huJZ` and `BEARPLANS_SECRETS_FILE` pointing at a missing file in that folder. The app was `python3 launch.py --port 8822 --no-browser`. No bCourses, Google, or other network calls.

## What this builds

Settings gains a Profile pane for the job-application helper. It edits every profile field in the shared contract, keeps a list of reusable answers, and pairs the BearPlans browser extension. The service routes are not in this workspace. The client calls them as specified, and the tests fulfill the responses themselves. Opening the pane against this workspace shows the real 404 (`{"error":{"code":"not_found","message":"Not Found"}}` from `GET /api/profile` on port 8822) and a retry. The click-through below intercepted those routes in the browser test only. No mock lives in the app.

### Where Profile sits

Profile is a Settings section, `#settings/profile`, between bCourses and Assistant. It is not a sixth item in the main navigation.

The main bar is already the five work destinations (Feed, Plan, Track, Stats, Assistant) plus Settings. The design notes keep that bar to a short set of places you go to do work. A job profile is identity you set once and then leave alone, the same kind of thing as connections and appearance. Putting it in Settings changes no existing screen and keeps the top bar as it is. The pane uses the same settings navigation, back button, and focus move as the other sections.

Inside the pane, three tabs (a `tablist` named "Profile sections") split the work: Your details, Saved answers, and Extension. Arrow keys, Home, and End move between them. The selected tab is ink. The accent stays on the one primary action in the section (Save profile, Save answer, Pair extension).

### Your details

Every contract field is editable, in groups: Basics, Contact & links, Work eligibility, Education, Experience, Skills, and Resume text. Education and experience are repeatable rows. Skills and other links are lists with a remove control on each row. Sponsorship and relocation are Not set / Yes / No. Education and experience dates are free text, so an end date can be "Present". Earliest start date is a date field. Resume text is limited to 50,000 characters, with a count.

The purpose line is always at the top of the pane: "Used to fill job applications from the BearPlans browser extension. Stays on this computer." Empty education, experience, and skills say there is nothing yet.

Save is explicit. The button sits at the end of the form in normal flow, so it does not cover fields. The request sends the revision the edit started from and omits `updated_at`. Blank education and experience rows, and blank skill or link strings, are dropped only in that request. What you typed stays on screen.

- **409 `revision_conflict`.** The message is: "This profile was saved again on this computer after you started editing. Your edits are still here. Save again to keep them." The typed fields stay. The client then reads `GET /api/profile` and copies only the new revision onto the draft, so the next Save can succeed. "Discard edits and reload" replaces the form with the saved profile. If that follow-up read fails, the message adds: "The latest revision could not be read. Reload the saved profile, then save again."
- **422.** The service message is shown in a summary and next to the field named by `error.field`. The typed value stays, and the field is `aria-invalid`. Dotted paths (`education.0.gpa`) and bracket paths (`education[0].gpa`) both map onto the field.
- **Other save failures.** The message stays on the form and the edits stay.
- **Leaving.** A clean profile navigates immediately, so the rest of Settings is unchanged. A dirty profile asks "Leave without saving?" before a settings section change, Back to work, a main-navigation click, or a hash change. Stay keeps the edits. Leave throws them away and then goes. Closing or reloading the tab also warns while the form is dirty. Switching the three Profile tabs does not discard edits; the details form stays mounted.

### Saved answers

The list is newest first. You can add, edit, and delete. Delete asks first. An empty list says: "No saved answers yet. Save a question and the reply you want to reuse." A 422 keeps the text you typed and shows the message on the field. A 404 drops the missing card and says it is no longer saved. Question and answer are limited to 1,000 and 10,000 characters.

### Extension pairing

The panel shows paired or not paired, the last four characters of the token, and the paired date. "Pair extension" and "Replace token" both `POST /api/extension/pairing`. The full token is shown once, in a paragraph you can select, with Copy and the line "Open the BearPlans extension and paste this token. It is shown only once." Done clears it. Leaving the panel clears it. It is not written to `localStorage` or `sessionStorage`, and it is not an input. Replace and Unpair ask first and say the current token stops immediately. Unpair is `DELETE /api/extension/pairing`.

## Decisions

- Labels sit above the fields, in ink. Hints use the existing muted ink token. Errors use the existing error color. Light and dark both use the theme tokens. No network font.
- The form uses `noValidate`. Optional partial emails and URLs are the service's to accept or reject.
- A plain click on a main-navigation link is intercepted so an unsaved profile can ask first. A modified click (command, control, shift, alt, or another button) is left to the browser, so opening a link in a new tab does not also change this tab. Previously a modified click still changed the screen.

## Files

| File | Change |
| --- | --- |
| `frontend/src/api.ts` | Profile, saved-answer, and pairing types and calls |
| `frontend/src/api.test.ts` | Paths, the save body, 409, and pairing |
| `frontend/src/profileForm.ts` | Empty profile, normalize, save body, field ids |
| `frontend/src/profileForm.test.ts` | Normalize and the save body |
| `frontend/src/profileLeave.ts` | Dirty flag and the leave guard |
| `frontend/src/ProfileEditor.tsx` | The profile form, save, conflict, validation, leave |
| `frontend/src/ProfileEditor.test.tsx` | Those flows |
| `frontend/src/SavedAnswers.tsx` | List, add, edit, delete |
| `frontend/src/SavedAnswers.test.tsx` | Those flows |
| `frontend/src/ExtensionPairing.tsx` | Pair, show once, replace, unpair |
| `frontend/src/ExtensionPairing.test.tsx` | Those flows, including clipboard failure |
| `frontend/src/JobProfile.tsx` | The pane, purpose line, and tabs |
| `frontend/src/JobProfile.test.tsx` | Purpose line, unsaved status, tab switch keeps edits |
| `frontend/src/atelier-profile.css` | Pane layout. Selected tab is ink. Delete is danger, not accent |
| `frontend/src/assets/atelier/profile.svg` | Settings icon |
| `frontend/src/Settings.tsx` | Profile section and the leave guard on section changes and Back |
| `frontend/src/SettingsRows.tsx` | `profile` icon name |
| `frontend/src/Settings.test.tsx` | Profile link, and leaving unsaved edits |
| `frontend/src/App.tsx` | Leave guard on the main navigation and on hash changes |
| `tests/test_job_profile_browser.py` | Playwright route mocks, light and dark |
| `docs/reviews/evidence/2026-12-07-job-helper-ui/` | Screenshots from the port 8822 click-through |

Not changed: `backend/`, `extension/`, Assistant, Feed, `docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md`, `AGENTS.md`.

## How to try it

```sh
D=$(mktemp -d)
BEARPLANS_DATA_DIR="$D" BEARPLANS_SECRETS_FILE="$D/missing.secrets.env" \
  python3 launch.py --port 8822 --no-browser
```

Open `http://127.0.0.1:8822/#settings/profile`. Until the service routes exist, the details tab reports that the profile could not be read, and Retry tries again. Saved answers and Extension fail the same way. That is the real service in this workspace.

The browser test fills the routes in the page and walks both themes:

```sh
BEARPLANS_EVIDENCE_DIR=docs/reviews/evidence/2026-12-07-job-helper-ui \
  .venv/bin/python -m pytest tests/test_job_profile_browser.py -q
```

The screenshots in the evidence folder are from that walk against the running app on port 8822 (Playwright `page.route`, not a mock inside the app). The token in those shots is the synthetic test value `bearplans-test-token-value`.

Light and dark, for each state: empty details, saved details, revision conflict, email validation, empty answers, a saved answer, delete confirmation, not paired, the one-time token, paired, unpair confirmation, and the leave dialog. Also 1440 and 1024 widths with no horizontal overflow.

## Checks

`python3 tools/check.py` on the second full run:

```
PASS            frontend typecheck       0.4s
PASS            frontend tests           9.4s — 385 passed | 1 skipped (386)
PASS            frontend build           0.6s
PASS            backend tests          337.6s — 1215 passed, 1 skipped in 336.98s (0:05:36)
check: all 4 steps passed in 348.0s
```

The first full run failed on one browser test, `tests/test_compact_project_tasks_browser.py::test_reopen_compact_task_by_keyboard[640-light]` (the checkbox was not focused after Space). The other two widths of that test passed in the same run, and 1214 other tests passed. Rerun alone: `3 passed in 4.28s`. The named flake `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry` did not fail. The skipped test is the existing Windows timer-clock skip. No test was deleted, skipped, or weakened.

The port 8822 click-through printed `CLICKTHROUGH OK` for light and dark, with no page errors. `GET /api/profile` on that process, before any browser intercept, returned 404 `not_found`.

## Handoff

- **J1 (backend).** Implement the routes in the contract below. This client already calls them. `GET /api/profile` on an empty database should return an empty profile with `revision` 0, not 404, or the pane stays on the load error. `PUT` must reject a stale revision with 409 `revision_conflict` and a validation problem with 422 and `error.field`. `POST /api/extension/pairing` is the only response that includes the full token. Do not add CORS. Pairing stays same-origin for the web UI. Extension routes are a separate allow-list and are not called by this page.
- **J3 (extension).** Paste the token this page shows once. This page never stores it. After Done, Replace, or Unpair, the full token is gone from the page.
- **409 body.** The client has to read the profile again to learn the current revision. Proposed contract change, not implemented: include the current revision on 409 `revision_conflict` so a failed follow-up read cannot trap the next Save.
- **422 field names.** This UI assumes the existing dotted `error.field` (`email`, `education.0.gpa`). Bracket form is also accepted.
- **Gates.** This slice does not change the schema or saved data. The persistence work, and any blocking gate for it, belongs with the backend routes. `docs/GATES.md` was not edited.
- **Stray cache.** A `node_modules/` directory at the repository root contains only `.vite` and `.vitest-cache` from a vitest command that was started in the wrong directory. It is not part of this change and is not staged. Delete it locally. `frontend/node_modules` and `.venv` are the real installs for this worktree.

## Suggested commit

```
feat(profile): add the job-application profile in Settings

Edit the local profile, reusable answers, and a one-time extension
token from Settings. The client matches the shared route contract and
the tests mock those responses until the service exists.
```

## Contract

Copied from the orchestrator agreement of 2026-12-07. Not changed here.

```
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
```

## Contract changes needed

1. `409 revision_conflict` should include the current `revision` (and may include the saved profile). This client refetches `GET /api/profile` and keeps the person's edits, copying only that revision. A failed refetch leaves Save unable to succeed until the person reloads.

Nothing else in the contract was missing for this page.
