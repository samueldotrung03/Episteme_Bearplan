# Job application helper — integration (2026-12-07)

Integration of the three job-helper lanes on the combined Dec 5 branch. Workspace `ao/dev/task-integrate-and/root`, starting commit `f51ea69` (same as `origin/main`). No commit, push, or pull request. `docs/PROGRESS.md`, `docs/COMPLETED.md`, `docs/GATES.md`, and `AGENTS.md` were not edited. The combine patch had already staged those three records; this session left them as staged.

**Verdict: Pass with follow-ups.** The profile page, the Chrome extension, and the local draft service ran together on port 8851 against one disposable database. Scan, fill, save-for-reuse, unpair, and the security probes matched the contract. One glue fix lets a stale profile save retry from the revision in the 409 body. Open items are below and are not redesigned here.

Environment: macOS 26.6.2, Python 3.13.15 in this worktree's `.venv`, Node v24.21.0. The app was `python3 launch.py --port 8851 --no-browser` with `BEARPLANS_DATA_DIR` set to a fresh directory under `/tmp`. This is not Mac sleep/wake evidence and not an M2 hardware acceptance. No real bCourses or Google calls.

## Stack

Applied, in order, with `git apply --3way --index`. Each apply exited 0. `git diff --check` was clean after the combine patch. The backend patch printed one whitespace warning inside the patch; the applied files were left as the patch wrote them.

| Order | Patch | What it adds | Review |
| --- | --- | --- | --- |
| 1 | `/tmp/bp-dec5-patches/COMBO-26.patch` | Feed, Week, dark palette, gilt accent | [combine review](2026-12-07-combine-dec5-gilt.md) |
| 2 | `/tmp/bp-dec5-patches/J1-27.patch` | Schema 27, profile, saved answers, pairing, fill-plan, Ollama drafts | [backend review](2026-12-07-job-helper-backend.md) |
| 3 | `/tmp/bp-dec5-patches/J2-28.patch` | Settings > Profile | [UI review](2026-12-07-job-helper-ui.md) |
| 4 | `/tmp/bp-dec5-patches/J3-29.patch` | Chrome extension in `extension/` | [extension review](2026-12-07-job-helper-extension.md) |

The shared contract amendments used here are the backend review's [Contract changes](2026-12-07-job-helper-backend.md#contract-changes): a 409 `revision_conflict` carries `revision` and the full `profile`; extension routes accept `chrome-extension://` or a missing Origin, both only with a valid token, and any other Origin is 403 before the token check; field limits are label 1000, option 500, 80 options, 200 fields (422, not 413).

## What works end to end

Disposable profile for Mina Chen (`mina.chen@example.edu`), a UC Berkeley computer science student, one current lab role, TypeScript and Python, and a short resume. No real personal data.

**Profile page.** Save, reload, and the reloaded form matched the typed profile, including education, the current job (blank end date), skills, and resume text (150 / 50,000). Light and dark screenshots are in the evidence folder. They were taken before the conflict test, so the city is still Berkeley.

**Two-tab conflict.** Tab A changed City to Oakland and did not save. Tab B changed Phone to `510-555-0199` and saved. Tab A's save returned 409 `revision_conflict` with `revision: 2` and the full profile. The page kept Oakland and the original phone `510-555-0142`. The retry saved. A reload showed Oakland. That first click-through used the page's extra GET. After the glue fix, a second live pass (preferred name changed in this tab, pronouns changed in the other tab) kept this tab's preferred name, left the other tab's pronouns unsaved on this tab, and issued no further `GET /api/profile` between the 409 and the successful retry. The initial load still reads the profile; only the conflict retry changed.

**Saved answers.** Add, edit, and delete from the Saved answers tab. The course-languages answer used for that check was deleted before the extension work, so the later "Why do you want to work at Acme?" answer was the only saved answer.

**Pairing.** Pair, Replace token, Unpair, and Pair again. The full token was shown once on each create. The active token's last four characters were recorded only as a hint in the click-through log. The extension options page, pointed at port 8851, reported: "Connected to BearPlans. A profile is saved. Local AI is ready (qwen3:8b)."

**Extension, Playwright Chromium `--headless=new`, unpacked `extension/dist`.** Extension id `ihbemibjclafgjagokbacglghobaphid`. Fixture pages were served on `127.0.0.1:8852` from `extension/tests/fixtures`. The BearPlans tab was closed before each scan so the side panel's active http tab was the fixture.

| Page | Scan | Fill | Left alone |
| --- | --- | --- | --- |
| Greenhouse | First, last, email, phone, work authorization, sponsorship No from the profile. Gender "Answer yourself". Resume/CV "Attach manually". Why-question "Needs AI" until it was saved. | Filled 6 of 6. "Resume/CV still need a file from you." | Gender, the file input, and the why-question until it was a saved answer. `dataset.submitted` stayed unset. |
| Embedded Greenhouse iframe | 3 fields, job text stayed on this Mac. | Filled 3 of 3. | Nothing submitted. |
| Lever | Full name, email, phone, LinkedIn, location "Oakland, CA", relocate Yes. The why-question stayed empty. | Filled 6 of 6. | The why-question. Nothing submitted. |
| Generic React form | Email, city "Oakland", GitHub URL, relocate Yes. The languages checkbox stayed "Answer yourself". Hidden note and csrf were not listed. | Filled 4 of 4. `#react-mirror` updated to the email. | The checkbox. Nothing submitted. |

Oakland is the city saved by the conflict test, which ran before these scans. The location key is "City, Region", so Lever's "Where are you based?" is "Oakland, CA".

**Drafts.** Local Ollama at `127.0.0.1:11434` listed `qwen3:8b` (used), `qwen3:4b`, `gemma3:4b`, and `gemma3:12b`. Status line: "Local AI is ready (qwen3:8b)." The `ai_unavailable` path was not needed.

**Unpair.** After Unpair in BearPlans, the extension's next status call showed: "This extension is not paired. In BearPlans, open the job helper and copy a new token into the extension options."

Click-through log: [e2e-log.txt](evidence/2026-12-07-job-helper-integration/e2e-log.txt). Fourteen checks passed.

## Fixes

Two glue fixes.

The 409 body already carried `revision` and `profile`. The page ignored both and called `GET /api/profile` before the retry. A failed follow-up read appended "The latest revision could not be read" and left the next save on the stale revision.

The extension Playwright script always wrote screenshots and `e2e-log.txt` into `docs/reviews/evidence/2026-12-07-job-helper-extension/`. The full check rewrote seven of those files after they were staged (the log's extension id, and six page screenshots whose bytes shifted). Those copies are the extension worker's evidence, so the worktree was restored to the staged originals. `tools/check.py` now sets `BEARPLANS_EXTENSION_EVIDENCE` to its temporary folder, and `extension/tests/e2e/run.mjs` writes there when that variable is set. A manual `npm --prefix extension run test:e2e` still writes the review folder, which is how that evidence was captured.

| File | Why |
| --- | --- |
| `frontend/src/api.ts` | `ApiError` now keeps an integer `revision` and a `profile` when the error body has them. A body without them still parses as before. |
| `frontend/src/ProfileEditor.tsx` | On `revision_conflict`, a numeric `error.revision` is copied onto the draft and the last saved copy. Typed fields stay. `GET /api/profile` runs only when the body has no revision. Discard-and-reload still reads the profile. |
| `frontend/src/api.test.ts` | A 409 that includes `revision` and `profile` must surface both on the thrown error. The older test, which has neither, still passes. |
| `frontend/src/ProfileEditor.test.tsx` | A conflict that includes revision 4 does not call `getProfile` again, and the next save sends revision 4 with the typed name. The older test, which has no revision and expects the extra GET, still passes. |
| `extension/tests/e2e/run.mjs` | Screenshots and the e2e log go to `BEARPLANS_EXTENSION_EVIDENCE` when it is set. |
| `tools/check.py` | The full check sets that variable inside its temporary directory, which is removed at the end. |

Focused run before the full check: `npm --prefix frontend test -- src/api.test.ts src/ProfileEditor.test.tsx` — 2 files, 21 tests, passed. After the production rebuild, a live two-tab save on port 8851 confirmed the page did not GET the profile again between the 409 and the successful retry. After the evidence-path change, `BEARPLANS_EXTENSION_EVIDENCE` pointed at a temporary directory and `npm --prefix extension run test:e2e` passed 9 checks. The files under `docs/reviews/evidence/2026-12-07-job-helper-extension/` were unchanged.

## Ollama draft samples

Model `qwen3:8b`. Full text is also in [drafts.txt](evidence/2026-12-07-job-helper-integration/drafts.txt).

First draft, 1323 ms, 348 characters. Instruction on the field: "mention my robotics project".

> I want to work at Acme because I admire your focus on building tools for careful people and your commitment to clear, precise software. As a computer science student at UC Berkeley, I value collaboration and attention to detail, which align with your team’s approach. I’m excited to contribute to the editor and help ship small, meaningful changes.

Revise once, 1319 ms, 284 characters. Instruction: "Rewrite as one sentence and mention the line-following rover."

> I want to work at Acme because I admire your focus on building tools for careful people and your commitment to clear, precise software, and I’m excited to contribute to the editor and help ship small, meaningful changes, just as I did with the line-following rover in my robotics lab.

That revised text was saved for the question "Why do you want to work at Acme?". The next Greenhouse scan proposed it with the badge "Saved answer".

Direct `POST /api/extension/draft` with `max_length` 80, `Origin: chrome-extension://…` and the pairing token: 200 in 383 ms, model `qwen3:8b`, exactly 80 characters.

> I want to contribute to Acme's tools for careful people and collaborate with the

No draft named a banned employer, school, degree, or date that is absent from the profile (Google, Meta, Amazon, Microsoft, Stanford, MIT, a PhD, a master's, an internship, or an extra year). The first draft does add the trait "collaboration and attention to detail", which is not in the profile. See open issues.

## Security probes

`curl` against `127.0.0.1:8851`. Status lines are in [security-probes.txt](evidence/2026-12-07-job-helper-integration/security-probes.txt). Every response, including both OPTIONS calls, had no `Access-Control-*` header.

| Probe | Result |
| --- | --- |
| `GET /api/extension/status` with `Origin: http://evil.example` and a valid token | 403 |
| Same route, no token | 401 |
| `GET /api/extension/pairing` with `Origin: chrome-extension://testid` | 403 |
| `POST /api/extension/pairing` with that Origin | 403 |
| `OPTIONS /api/extension/draft` | 403, no CORS headers |
| `OPTIONS /api/profile` | 405, no CORS headers |
| `GET /api/extension/status` with `Origin: chrome-extension://…` and a valid token | 200 |
| Same route, valid token, Origin omitted | 200 |
| `GET /api/profile` | 200, no CORS headers |

Token scan of the app log and the disposable data folder: "no token outside the secrets file. secrets files present: 2. scanned 6 files." ([token-scan.txt](evidence/2026-12-07-job-helper-integration/token-scan.txt)). The full token is not copied into this review.

Chromium's service worker did not send an Origin the backend rejected. Scans, fills, and drafts returned 200. The string `"null"` stays 403; this run did not need to relax that rule.

## Screenshots

Light and dark, both themes. Profile shots are the Settings pane before the conflict, so the city is Berkeley. Side-panel shots are a Greenhouse scan before the draft, so the why-question is still empty and badged "Needs AI". The sticky Fill button covers the work-authorization heading in the full-page capture; the value "US citizen" is visible under the button, and the click-through confirmed the Profile badge and the fill.

- [profile-light.png](evidence/2026-12-07-job-helper-integration/profile-light.png)
- [profile-dark.png](evidence/2026-12-07-job-helper-integration/profile-dark.png)
- [sidepanel-greenhouse-light.png](evidence/2026-12-07-job-helper-integration/sidepanel-greenhouse-light.png)
- [sidepanel-greenhouse-dark.png](evidence/2026-12-07-job-helper-integration/sidepanel-greenhouse-dark.png)

## Checks

One full `python3 tools/check.py` (frontend typecheck, frontend tests, frontend build, backend tests including browser tests, extension unit, extension e2e). Disposable data and a missing secrets file, as the checker sets them. The known flake `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry` did not fail on this run.

```
BearPlans checks (full); disposable data: /var/folders/wk/.../bearplans-check-sg_g3a5s/data
PASS            frontend typecheck       0.4s
PASS            frontend tests          10.8s — 404 passed | 1 skipped (405)
PASS            frontend build           0.6s
PASS            backend tests          343.0s — 1257 passed, 1 skipped in 342.49s (0:05:42)
PASS            extension unit           2.5s — 15 passed (15)
PASS            extension e2e           10.8s — 9 passed
check: all 6 steps passed in 368.1s
```

Exit 0. One run. The single frontend skip and the single backend skip were already in the suite; no test was deleted, skipped, or weakened to pass.

The transcript is also [check-py.txt](evidence/2026-12-07-job-helper-integration/check-py.txt).

## Open issues

Recorded, not redesigned.

1. **Draft history length.** The server rejects a history turn whose content is longer than 8,000 characters (`HISTORY_CONTENT_MAX` in `backend/routes/extension.py`, 413). The extension clamps each turn to 10,000 (`clampHistory` in `extension/src/api.ts`). A revise of a draft between those two lengths would 413 on the next draft. This run's drafts were 348 and 284 characters, so the mismatch was not hit. Repro: draft an answer longer than 8,000 characters, then send one chat turn. Aligning the two caps is a one-line contract choice (8,000 or 10,000) plus a test; it was left open because the happy path never reached it.

2. **The model adds a trait that is not in the profile.** The first Acme draft says "I value collaboration and attention to detail". The profile says she is a computer science student who built a line-following rover and has not worked anywhere else. The prompt already tells the model not to invent employers, titles, degrees, schools, dates, or GPAs. This is model wording, not a mapping bug. The revise did use the rover, which is in the profile.

3. **`max_length` is a raw slice.** An 80-character cap returned 80 characters ending mid-word ("collaborate with the") and named no profile fact. `cleaned[:limit]` does that. No invented employer. Worth a word-boundary trim later, not a glue fix.

4. **A skills checkbox is not filled from the skills list.** On the generic fixture, "Which languages do you use?" stayed "Answer yourself" and was not checked. The label does not match the skills rule, so this matches the current fill-plan. Mentioned so a later pass can decide whether a skills checkbox should map.

## How to try it

Use a disposable data folder. The extension options page defaults to port 8771; point it at the port you launched.

```sh
D=$(mktemp -d)
BEARPLANS_DATA_DIR="$D" python3 launch.py --port 8851 --no-browser
```

Open `http://127.0.0.1:8851/#settings/profile`. Save a profile. On Extension, pair and copy the token once. Load `extension/dist` as an unpacked extension, set the port and token on its options page, open a Greenhouse or Lever application, and use Scan, then Fill selected. Gender, veteran, and disability questions stay for you. A file field says to attach it yourself. Draft stays on this Mac and uses Ollama at `127.0.0.1:11434`.

## Handoff

- The user decides what goes into `docs/PROGRESS.md`, `docs/COMPLETED.md`, and `docs/GATES.md`. This review does not edit them. The combine patch already staged updates to those three files for the Dec 5 Feed, Week, and palette work.
- The gilt/theme commit and the job-helper commit can be split. Suggested messages are below. Everything is staged together; this session does not commit.
- The history-length cap in open issue 1 is the only contract mismatch found between the extension and the backend. It needs a one-line decision before anyone changes either side.
- Real Chrome on the user's machine is still the acceptance check. Playwright Chromium is the evidence here.
- No root `package-lock.json` or `node_modules` was created. `extension/node_modules` and `extension/dist` stay untracked.

## Suggested commit message

For the job helper, including the 409 retry glue. The Dec 5 combine already has its own message in the [combine review](2026-12-07-combine-dec5-gilt.md#suggested-commit-message).

```
feat: add the local job-application helper

Save a profile and reusable answers, pair a Chrome extension, and fill
Greenhouse, Lever, and generic forms from this Mac. Drafts use local
Ollama. A stale profile save retries from the revision in the 409 body.
```

## Proposed gate

Not added to `docs/GATES.md`. No id assigned.

| What must be checked | Owner | What to do, roughly how long | Blocks | Evidence | Opened |
| --- | --- | --- | --- | --- | --- |
| The job helper works in the user's real Chrome | User | On disposable data if you do not want a real profile: save a profile, pair from the BearPlans page, and on a Greenhouse or Lever application confirm that simple fields fill, gender/veteran/disability stay blank, a file says to attach it yourself, one drafted answer uses only saved facts, and the extension does not submit. About 15 minutes. | Calling the job helper done | This review. Agent evidence is not this check. | 2026-12-07 |

## Fixes after verification

Independent verification on 2026-12-07 asked for four fixes before commit. The record is `verification-2026-12-07-job-helper.md` in the verifier's artifacts. This section is the follow-up. Shared records were not edited.

### What changed

| File | Why |
| --- | --- |
| `frontend/src/profileForm.ts` | `rebaseProfile` keeps fields only this tab changed, takes the server value for fields this tab did not touch, and lists a field both sides changed. |
| `frontend/src/ProfileEditor.tsx` | On 409, rebase onto the profile in the response (or one GET when the body has no profile). A clean merge is saved again immediately. A same-field clash shows both values and waits for Keep my value or Use the saved value. Saving before that choice does nothing. |
| `frontend/src/ProfileEditor.test.tsx`, `frontend/src/profileForm.test.ts` | Address plus the other tab's phone are both kept. A phone clash shows both numbers, and a second save before a choice is not sent. |
| `tests/test_job_profile_browser.py` | A 409 that does not overlap a field is saved without a second click. A same-field 409 shows both values, and Save writes nothing until a choice. |
| `frontend/src/atelier-profile.css` | Spacing for the choice block. |
| `extension/src/api.ts`, `extension/src/types.ts` | History turns are clamped to 8,000 characters, the server `HISTORY_CONTENT_MAX`. |
| `extension/tests/unit/history.test.ts` | A 9,000-character turn is 8,000 characters in the request body. The request is not a 413. |
| `tests/test_job_draft.py` | 8,000-character history is accepted. 8,001 and 9,000 are 413 `payload_too_large` on `history`. |
| `backend/domain/job_draft.py` | The prompt now says a self-description must come from the known facts, a saved answer, or the applicant's own words, and that the job description is about the employer. `fit_length` cuts `max_length` on the last space inside the limit, strips a trailing punctuation fragment, and, when that cut left a dangling connector (`and`, `or`, `but`, `the`, `a`, `an`, `to`, `of`, `with`), drops that word and a trailing comma. A string with no space is still cut at the limit. Text already within the limit is unchanged. |
| `tests/test_job_draft.py` | Prompt sentences and the word-boundary examples. The old 40-character assertion expected the raw slice `…California,`; it now expects `I study at the University of California`. A longer form of the 80-character sample, cut through the word after `and`, now ends at `codebase`. |
| `backend/platform/ollama.py` | Unchanged. `complete()` already sends `temperature: 0` and `think: false`. A test locks that. |
| `extension/src/sidepanel.ts` | The draft chat says: "Review this draft before filling. It can only use your profile, saved answers, and what you type here." |
| `extension/tests/e2e/run.mjs` | The fixture run checks that sentence is visible before Draft. |

### Click-through

Disposable data, `python3 launch.py --port 8853 --no-browser`. Port 8771 was not used.

Two tabs, after a saved profile for Mina Chen. Tab A changed the address to "2 Telegraph Avenue" and did not save. Tab B changed the phone to `510-555-0199` and saved. Tab A's one Save stored both: address "2 Telegraph Avenue", phone `510-555-0199`. The API read those same values.

Then both tabs edited the phone (`510-555-0100` and `510-555-0188`). Tab A's Save showed both numbers, "Keep my Phone", and "Use the saved Phone", and did not write. The API still had `510-555-0188`. Choosing "Use the saved Phone" and saving kept `510-555-0188` and the address. Screenshot: [conflict-choice-light.png](evidence/2026-12-07-job-helper-integration/conflict-choice-light.png).

### Live drafts

Five calls to local `qwen3:8b` after the prompt change. Profile resume text: "Computer science student at the University of California, Berkeley. Built a line-following rover. Has not held a job." Skills: TypeScript, Python. Education: University of California, Berkeley, B.S., Computer Science. Job text: "Acme builds local developer tools. The role is a software internship in Berkeley." The company draft also had the instruction "mention the rover". Full text is in [drafts-after-verification.txt](evidence/2026-12-07-job-helper-integration/drafts-after-verification.txt).

This is not fully solved. The model still adds claims that are not in the profile.

**Why do you want to work here?** 200, 4921 ms, 200 characters.

> I am interested in working at Acme because the company builds local developer tools, which aligns with my academic focus in computer science and my interest in practical software development projects.

Unsupported: "interested", "academic focus", "my interest in practical software development projects". Acme and local developer tools are in the job text. Computer science is in the profile. The rover was left out.

**Tell us about a project you are proud of.** 200, 1345 ms, 131 characters.

> I built a line-following rover as a project during my time as a computer science student at the University of California, Berkeley.

Supported by the resume and the school. "As a project" and "during my time" are framing, not a new employer or date.

**Describe your relevant experience.** 200, 1737 ms, 179 characters.

> I am a computer science student at the University of California, Berkeley, and I have built a line-following rover. I have not held a job. My skills include TypeScript and Python.

Supported. No extra claim stood out.

**Why this company?** Instruction: "mention the rover". 200, 1481 ms, 133 characters.

> I am interested in Acme because I have worked on a rover project, which aligns with my passion for robotics and software development.

The rover is in the profile, and the instruction asked for it. Unsupported: "interested", "passion for robotics and software development".

**How would you contribute in your first month?** `max_length` 80. 200, 1423 ms, 74 characters. The cut ends on a whole word.

> I will contribute by completing assigned tasks, learning the codebase, and

Unsupported: assigned tasks, learning the codebase. None of that is in the profile. This recorded reply is 74 characters, under the limit of 80, so it is the model's own ending and `fit_length` did not change it. A cut that used to stop on that same `, and` now drops the dangling `and` and the comma, and the unit test checks that.

### Checks

Command: `python3 tools/check.py`. Each run used a new disposable data directory and a secrets file that does not exist. The suite picked its own ports. Port 8771 was not used.

**Run 1, failed.** Stopped at backend tests after 421.1s. Frontend typecheck passed in 0.5s. Frontend tests passed in 13.9s (407 passed, 1 skipped). Frontend build passed in 0.8s. Backend tests ran 405.8s: 2 failed, 1258 passed, 1 skipped. The failures were `tests/test_job_profile_browser.py::test_job_profile_light` and `test_job_profile_dark`. Both still expected the old sentence "Your edits are still here." after a 409 that did not include a profile. The editor now saves that case immediately, because the other save did not touch the field this tab changed. The browser test was updated for that merge, and it now also checks that a same-field clash shows both values and that Save writes nothing until a choice. A targeted rerun of `tests/test_job_profile_browser.py` then passed: 2 passed in 8.30s. Extension steps did not run.

**Run 2, failed.** Stopped at backend tests after 413.5s. The only failure was the known flake `tests/test_compact_week_tasks_browser.py::test_compact_week_reopen_failure_retry[1440-dark]` (the week checkbox was not focused within 5 seconds). Frontend typecheck passed in 0.5s. Frontend tests passed in 14.1s (407 passed, 1 skipped). Frontend build passed in 0.8s. Backend tests ran 398.1s: 1 failed, 1259 passed, 1 skipped. The isolated rerun of that test was cancelled before it finished. Extension steps did not run.

**Run 3, clean.** Exit 0. All 6 steps passed in 436.1s. The known flake did not fail. Disposable data: `/var/folders/wk/3yfnwgrx2qdbvr75y1kcqrx00000gn/T/bearplans-check-o5nejhw1/data`.

| Step | Result |
| --- | --- |
| frontend typecheck | PASS, 0.5s |
| frontend tests | PASS, 13.6s — 407 passed, 1 skipped (408) |
| frontend build | PASS, 0.8s |
| backend tests | PASS, 406.4s — 1261 passed, 1 skipped |
| extension unit | PASS, 2.0s — 16 passed (16) |
| extension e2e | PASS, 12.7s — 9 passed |

### Still open

Left as notes, not changed:

- A languages checkbox such as "Which languages do you use?" stays "Answer yourself". A field labeled Skills does map. Whether a languages checkbox should map is a product choice.
- A saved answer at the maximum length is shown in full on the Settings page, so a 10,000-character answer becomes a long block.
- `GET /api/tasks` from a `chrome-extension://` origin returns 200 because safe methods skip the same-origin check. `POST /api/tasks` from that origin is 403. No CORS headers are added. The extension calls `/api/extension/` only.

Invented self-description in drafts remains open, as the five samples show.
