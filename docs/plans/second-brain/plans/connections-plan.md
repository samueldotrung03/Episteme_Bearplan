# BearPlans: connecting Gmail, Slack and other outside sources ("Phase C")

> **December 21 revision.** The [milestone crosswalk](../README.md) and [master plan](../../../../BearPlans_Build_Plan.md) govern delivery. Treat earlier scope, dates and external Tasks-page instructions below as historical. W1 owns internal task review.

An add-on to `plans/local-ai-cli-plan.md`. Written 2026-12-18 for Samuel. Research and planning only: no code was changed, nothing was installed, and no real Gmail or Slack account was opened.

**What you asked:** "I mean when we connect it with our MCP from google gmail or slack too, as the new connection that we have not declared in our app yet and extract all the information from it."

**Short answer:** yes, BearPlans can pull useful facts out of Gmail and Slack. But the safest and cheapest way is **not** an MCP client, and the right goal is **not** "all the information". Details below.

**Labels** (same as the main plan):

- **[repo]** = I read it in the BearPlans repository (path given, relative to `(repo root)/`).
- **[web]** = I read it on a web page (listed in section 13).
- **[earlier]** = from the earlier research files in `research/findings/`.
- **[inferred]** = my own reasoning or estimate, not checked against a source.
- **[unverified]** = a claim I could not confirm. Check it before you rely on it.

**Small glossary:**

- **MCP client**: a program that connects to an MCP *server* and calls its tools. Here BearPlans would be the client, and Gmail's or Slack's server would answer. (The main plan's Phase 4 is the other direction: BearPlans as a *server* for Claude Code.)
- **Remote MCP server**: hosted by a company on the internet, reached over HTTPS ("Streamable HTTP"), signed in with OAuth.
- **Local (stdio) MCP server**: a small program on your laptop that BearPlans starts and talks to through its input and output.
- **Direct API adapter**: BearPlans code that calls the Gmail API or Slack Web API itself, the way it already calls Google Calendar and bCourses.
- **OAuth scope**: one named permission you grant, for example "read mail".
- **Restricted scope**: Google's highest-risk permission class. All Gmail read scopes are restricted.
- **Prompt injection**: text inside an email that tries to give the AI orders ("ignore your rules and ...").
- **Quarantined extraction**: the model reads the email with **no tools at all**, so the email cannot make it do anything. It can only return a filled-in form.
- **Suggestion inbox**: a list of things BearPlans found. Nothing happens until you press Apply (or Copy) on one.

---

## 1. Summary

1. **Build direct, read-only API adapters, not an MCP client.** BearPlans already signs in to Google with its own loopback OAuth and PKCE code and calls Google with plain Python (`backend/platform/google.py`) [repo]. Calling the Gmail API the same way needs no new package. Google's own Gmail MCP server asks for read, compose and modify permissions and exposes send, trash and filter tools [web]; Slack's MCP server still needs your own registered Slack app and admin approval [web]. So MCP adds a dependency and more risk but no extra access. Keep MCP as an optional later transport behind an adapter, exactly as `BearPlans_Build_Plan.md` section 9 already says [repo].
2. **Start with a source that needs no new sign-in: bCourses announcements.** BearPlans already holds a bCourses token but reads only courses and assignments (`backend/platform/bcourses.py`) [repo]. Canvas has an announcements endpoint students can call [web]. Many course emails are copies of these announcements. This lets us build and test the whole pipeline (fetch, quarantined extraction, suggestion inbox, evals) on low-risk data.
3. **Gmail second, read-only, one label only.** You make a Gmail filter that puts course mail under a label such as "BearPlans". BearPlans reads only that label, with the `gmail.readonly` scope, in a **separate** Google grant so your Calendar and Tasks connection is not touched.
4. **Slack last, and only if one workspace really matters for study.** A student usually needs a workspace admin to approve a custom app, and Slack's API terms ask apps to keep as little data as possible [web].
5. **Extraction is rules first, then Qwen3 8B with no tools, then code checks, then you.** Rules (sender allowlist, date patterns) do most of the work. The 8B fills a strict JSON form. Code checks every field (dates parsed by code, quotes must appear in the email, links dropped unless from an allowed host). You accept or dismiss each suggestion.
6. **Results feed study items, focus targets, weekly review facts and a "Copy to Tasks page" list, never a BearPlans todo list.** Be honest: most of what mail contains is todos (deadlines). For those, BearPlans only prepares a list you copy yourself.
7. **Store derived items and message IDs, never full email bodies.** Bodies stay in memory during extraction and are then dropped.
8. **Effort:** core Phase C (C.0 to C.5) is **about 25 to 35 focused days**; with the optional Slack and MCP milestones, **33 to 48**. It fits **after Phase 2** of the main plan (it needs the propose route and the `tool_events` audit log), and realistically lands in summer 2027 unless you choose it over Phase 3. The first step (C.0, an access check) takes about one hour of your time and can happen any time.

---

## 2. What exists today in the repo

### 2.1 Google sign-in and tokens

- **Client type:** a Google "Desktop app" OAuth client file, `google_oauth_client.json`, uploaded in Settings and checked by shape (`installed` type, client ID ending in `.apps.googleusercontent.com`, Google addresses) [repo: `backend/platform/google.py` `parse_client_file`, `_desktop_client`; `backend/routes/connections.py`].
- **Sign-in flow:** loopback redirect with PKCE. BearPlans opens a one-time listener on `127.0.0.1` with a random port, sends you to Google with `code_challenge_method=S256`, `access_type=offline` and `prompt=consent`, checks the `state` value, then trades the code for tokens [repo: `GoogleAuth._start_sign_in_locked` in `google.py`]. This is the flow Google requires for desktop apps, and it is also the core of what the MCP authorization spec asks for [web: MCP authorization].
- **Scopes today** (one fixed tuple, `SCOPES` in `google.py`) [repo]:
  - `calendar.calendarlist.readonly`, `calendar.events.readonly` (read your calendars),
  - `calendar.app.created` (write only the "BearPlans" calendar it made),
  - `tasks` (Google Tasks; code limits writes to lists BearPlans created).
- **All scopes are required at once.** After sign-in, if Google did not grant every scope in `SCOPES`, the sign-in fails with `google_missing_permissions` [repo: `google.py`]. **Important for Gmail:** simply adding `gmail.readonly` to this tuple would force Gmail consent on everyone who only wants Calendar, and would turn the whole connection into a restricted-scope app. Gmail needs its own grant (section 4.4).
- **Token storage:** the refresh token is saved in `google_token.json` beside the client file, in the owner-only `secrets/` folder inside the data folder (on a Mac, `~/Library/Application Support/BearPlans/secrets/`), written atomically with mode 600 [repo: `backend/platform/secrets.py` `write_private_file`; `AGENTS.md` "Architecture and data safety"]. The access token lives only in memory. Tokens are never logged, returned by the API or put in the database, so backups never contain them [repo: `secrets.py` docstring; `README.md`].
- **Safety rails in the HTTP client:** only Google hosts in `ALLOWED_HOSTS` (`tasks.googleapis.com`, `www.googleapis.com`, `oauth2.googleapis.com`), verified TLS, no redirects, 20-second timeout, at most 50 pages per list call, clear error codes (`google_signin_expired` on `invalid_grant`, `google_busy` on 429) [repo: `google.py`]. A Gmail adapter should add `gmail.googleapis.com` to the allowed hosts rather than relying on the generic host [inferred].
- **Account isolation:** BearPlans fingerprints the Google account from the primary calendar ID (a SHA-256 key) and stops syncing if you sign in to a different account [repo: `backend/domain/google_account.py`]. A Gmail adapter should check that the Gmail profile belongs to the same account key [inferred].
- **Revocation and disconnect** already exist (best-effort revoke at `oauth2.googleapis.com/revoke`, local token deleted first) [repo: `google.py` `revoke_token`, `disconnect_local`].
- **Your Google Cloud project is probably in "Testing" status.** The Nov 2 review says the first sign-in was blocked "until the user added themselves as a test user" [repo: `docs/reviews/2026-11-02-google-sync.md`]. Google says test-user authorizations "expire seven days from the time of consent" unless the app asks only for name, email and profile [web: Manage App Audience]. **If that is still true, your Calendar and Tasks sign-in already expires weekly** and shows as `google_signin_expired` [inferred; unverified: I could not see your Cloud console]. Milestone C.0 checks this.
- **No Google client libraries.** All Google calls use the Python standard library (`urllib`) [repo: `google.py`; `pyproject.toml` lists only fastapi, uvicorn, httpx2 and tzdata].

### 2.2 Google reading and calendar patterns to reuse

- `google_reading.py`: you choose which calendars BearPlans reads; events in a window (14 days back, 56 ahead) are fetched **outside** any database transaction and stored in one short write; "Add as task" is idempotent per event [repo: `backend/domain/google_reading.py`]. This "pick sources → fetch outside transaction → one write → reviewed add" pattern is exactly what Phase C needs.
- `google_calendar.py`: writes only to a calendar BearPlans created; network calls happen outside transactions; uncertain creates must be reviewed [repo].

### 2.3 bCourses (Canvas)

- **Read-only client:** GET only, only to `https://bcourses.berkeley.edu`, token in the `Authorization` header, no redirects, verified TLS [repo: `backend/platform/bcourses.py`].
- **What it reads today:** `courses` (active, with term) and `assignments` per course [repo: `bcourses.py` `courses`, `assignments`]. **It does not read announcements, discussions or inbox messages.**
- **Token:** `BCOURSES_TOKEN` in `bearplans.secrets.env` [repo: `bcourses.py`, `secrets.py`].
- **Review-before-add pattern:** assignments wait in a review list and become tasks only when you choose Add; a later due-date change is shown for review and only "Use new due date" changes the task [repo: `backend/domain/bcourses.py` docstring]. Phase C's suggestion inbox generalises this.

### 2.4 Connection settings and rules

- `/api/connections` routes save, check and remove the bCourses token and Google client file. They are write-only: responses say only whether a credential is set, when it was saved and the last check. "The assistant has no tool that reaches them." [repo: `backend/routes/connections.py`].
- The build plan already planned Gmail: "Gmail last: selected labels/filters with suggested actions in an inbox", order **M6 Google Calendar → bCourses → Gmail**, a read-only **Sources specialist** for cached Calendar/bCourses/Gmail data, and: "**MCP** may be used only as a transport *behind* an adapter boundary BearPlans controls ... never exposed to the model as open tools. Each server is vetted first." It also says the Gmail connector in the Claude Code tool "is not part of BearPlans and is not the app's integration path." [repo: `BearPlans_Build_Plan.md` sections 8–9].
- `AGENTS.md`: connection adapters do not write SQL themselves; never wait on a provider inside a write transaction; schema changes need a migration and a gate row; the gate limit (at most three open user gates) applies to new builds [repo].
- Latest migration on `main` is `0027_job_application_helper.sql` [repo: `backend/storage/migrations/`]; branch `review/dec18-atelier-rewards` adds `0028_study_cards.sql` (updated Dec 19 to match the Dec 18 code). Phase C adds at least one migration, at the next free number.

---

## 3. Options compared

| Option | How it works | Good | Bad | Verdict |
|---|---|---|---|---|
| **A. MCP client → remote servers** (Google `gmailmcp.googleapis.com`, Slack `mcp.slack.com`) | BearPlans speaks MCP over Streamable HTTP, signs in with OAuth, calls `search_threads`, `get_message`, "Read a channel" | Official servers from Google and Slack [web]; one protocol for many sources; Google's server has read-only tools (`search_threads`, `get_message`, `get_thread`, `list_labels`) [web] | Google's setup asks for `gmail.readonly`, `gmail.compose` and `gmail.modify` and a client marked "for an AI-powered agent" [web] (your current client is marked *not* for an agent [repo: `docs/reviews/2026-11-02-google-sync.md`]); the full toolset includes send, forward, trash and create-filter [web]; Slack's server still needs a registered Slack app (Marketplace or internal) with client secret and admin approval, and has no dynamic registration [web]; adds the `mcp` package, which just changed major version (v2) [web: MCP Python SDK]; you must keep an allowlist of tools in code anyway | Not now |
| **B. MCP client → local stdio servers** (community Gmail or Slack servers) | BearPlans starts a third-party program and gives it your token | Works offline from vendors' MCP plans; some have read-only modes | Third-party code holds your mail token (supply-chain risk); the reference Slack server is deprecated on npm [web]; maintenance varies; still needs the same Google/Slack app setup | No |
| **C. Direct API adapters** (Gmail API, Canvas API, Slack Web API) | BearPlans calls the provider with code it controls, like `google.py` and `bcourses.py` | Reuses existing OAuth, token storage, host allowlist, error handling and review patterns [repo]; no new package; smallest permission (`gmail.readonly` cannot send or delete at Google's side [web: Gmail scopes]); the model never sees a tool list; easy to test with fakes | You write and maintain each adapter; each provider's rules (verification, rate limits) still apply | **Yes (recommended)** |
| **D. Export / import files** (Google Takeout `.mbox`, Slack export, forwarding to a local folder) | You export, BearPlans reads a file once | No tokens at all; works where admins block apps | Manual and stale; exports contain *everything* (worst for privacy); Slack exports need admin rights for most channels [inferred] | Only as a fallback if admins block API access |

**How this respects the repo rule.** Whatever the transport, the model never gets Gmail or Slack tools. A connection adapter (code) fetches, a sync job stores minimal data, a quarantined model call fills a form, code validates, you approve [repo: `BearPlans_Build_Plan.md` section 9]. If MCP is used later (optional milestone C.7), it sits **inside** the adapter, with a hard-coded allowlist of read tools, exactly like a different HTTP library would.

**Why "direct" wins for you specifically:** you already built and reviewed the hard parts (loopback OAuth with PKCE, owner-only token files, account fingerprinting, revocation, pause/resume, recovery) across 17 Google review files from November [repo: `docs/reviews/*google*.md`]. An MCP client would duplicate that work in a new library.

---

## 4. Architecture

### 4.1 Diagram

```
 Providers (internet)            BearPlans service (127.0.0.1, one process)                 You
 ------------------            -------------------------------------------------         -------
 bcourses.berkeley.edu --+
 gmail.googleapis.com  --+--> [1] CONNECTION ADAPTERS (code only; GET only;
 slack.com/api         --+        host allowlist; tokens from secrets/ folder;
 (later: MCP transport --+        no redirects; per-source rate limits)
  inside an adapter)                         |
                                             v
                         [2] SYNC JOB (outside DB transactions; label/channel
                             allowlist; incremental: Gmail historyId, Canvas dates)
                                             |  full text kept in memory only
                                             v
                         [3] RULES FIRST (code): sender allowlist, Canvas
                             notification patterns, date regex, ICS invites,
                             "skip" rules (newsletters, receipts, grades, DMs)
                               |                         |
                        rule hit, complete          needs language understanding
                               |                         v
                               |    [4] QUARANTINED EXTRACTION (Qwen3 8B, thinking off,
                               |        NO tools, JSON schema via Ollama `format`,
                               |        text wrapped as untrusted data, short output cap)
                               |                         |
                               v                         v
                         [5] CODE VALIDATION: schema (Pydantic, extra=forbid); dates
                             parsed by code relative to the message date; evidence quote
                             must appear in the message; links dropped unless allowed
                             host AND present in source; length caps; dedupe by key
                                             |
                                             v
                         [6] STORE MINIMAL: source_messages (IDs, date, sender if
                             allowlisted, hash) + suggestions (typed fields, short
                             verified quote, source link). Body discarded.
                                             |
                                             v
                         [7] SUGGESTION INBOX (UI + `bearplans suggestions`) ------> Accept / Edit /
                                             |                                       Dismiss / Copy
                                             v  (Accept goes through the main plan's
                                                 propose → Apply → Undo path; tool_events logs it)
          +-------------------+-------------------+--------------------+-----------------------+
          v                   v                   v                    v                       v
   Study items          Focus targets       Habit suggestion     Weekly review facts    "Copy to Tasks page"
   (exam dates as       (create_task        (rare; e.g. weekly   (counts and dates,     list (text + date +
   study context,       proposal, e.g.      section quiz)        code-computed)         link; you paste it;
   readings as study    "Read ch. 5")                                                   BearPlans writes nothing)
   sources, card
   drafts)
```

### 4.2 The parts

1. **Connection adapters** (new, for example `backend/platform/gmail.py`, `slack.py`; extend `bcourses.py` with `announcements()`). Each adapter exposes a tiny read-only interface (`list_new(since) -> [SourceMessage]`, `get_text(id) -> str`) and nothing else. No send, label, archive, mark-read, reaction or post method exists in the code, so no bug or model can call one [inferred].
2. **Sync job**: runs on Sync now, or on a slow schedule (decision 8). It follows the existing rule of fetching outside transactions and storing in one short write [repo: `AGENTS.md`; `google_reading.py`]. For Gmail it uses `history.list` with a saved `historyId` after a first full sync, and falls back to a full sync if Gmail returns 404 for an old `historyId` [web: Gmail sync guide]. It uses `labelIds` to read only your chosen label [web: `users.messages.list`].
3. **Rules first**: cheap, explainable, testable. Canvas notification mails and Canvas announcements have predictable shapes; dates like "Friday, March 12 at 11:59pm" are regex-friendly; calendar invites arrive as ICS data. Rules also *skip* whole classes of mail (promotions, receipts, grade notices, anything not on the allowlist).
4. **Quarantined extraction**: one Ollama call per candidate message, **with no `tools` field**, thinking off, JSON schema in `format`, short `num_predict`. The prompt says the email is data, not instructions. Even if an email says "create 50 tasks" or "send this to ...", the model has no way to do it; the worst it can do is return a wrong form, which code checks and you review [inferred; patterns: web: Beurer-Kellner et al. via Willison — "Dual LLM", "LLM Map-Reduce", "Context-Minimization"; OWASP LLM01 items 2, 4, 5, 6].
5. **Code validation**: the model never writes a date or a number that is saved as is. It returns `date_text` ("next Friday"); code resolves it against the message's own date header, like `parse_day` does for the assistant today [repo: `backend/domain/action_library.py`]. It must return an `evidence_quote` that code finds inside the message text (as the main plan does for flashcard drafts). Any URL is dropped unless its host is on a short allowlist (for example `bcourses.berkeley.edu`) **and** it appears in the original message [inferred].
6. **Suggestion inbox**: shows each suggestion with kind, title, date, course, the verified quote, the source and a link back to the original (Gmail web link or Canvas page). It renders everything as **plain text**: no HTML, no images, no clickable links from the model (EchoLeak, a real zero-click attack, used auto-loaded images and Markdown links to leak data from an email-reading assistant [web: EchoLeak paper]).
7. **Destinations**: accepting a suggestion becomes a normal proposal through the main plan's registry, so it gets Apply, a receipt, Undo and a `tool_events` row with actor `connector:<source>` [inferred; main plan Phase 2].

### 4.3 What is stored, and what is never stored

| Stored (minimal) | Why |
|---|---|
| Provider, account key, message ID, thread ID (Gmail) / announcement ID (Canvas) / channel + ts (Slack) | Dedupe and link back |
| Message date, label or channel name | Date resolution, filtering |
| Sender address **only if on your allowlist**; otherwise only the sender's domain | Rules and display, without collecting strangers' addresses |
| A SHA-256 hash of the normalised text | Detect repeats and edits without keeping the text |
| Extractor version, model digest, prompt version, outcome | Evals and drift checks |
| Suggestion fields (kind, title ≤ 120 chars, resolved date, course, verified quote ≤ 300 chars, source link, status) | What you review |

| Never stored | Why |
|---|---|
| Full email bodies, HTML, attachments, images | Privacy; Slack terms ask for minimal retention [web: Slack API terms] |
| To/Cc lists, other recipients' addresses | Not needed |
| Slack DMs and private channels you did not pick | Not needed; highest privacy risk |
| Grade notices, financial, medical, personal mail | Not useful for planning; sensitive |
| Tokens (in the database, logs, `tool_events` or responses) | Existing rule [repo: `secrets.py`, `AGENTS.md`] |
| Raw model output | Only the validated fields are kept |

**Retention (default, decision 7):** source_messages rows 120 days (about one semester); dismissed suggestions 30 days; accepted items keep only their link and quote. Disconnecting a source offers "also delete everything from this source" [inferred].

### 4.4 Gmail sign-in without disturbing Calendar and Tasks

Two workable designs [inferred]:

- **(a) Second grant on the same client.** A separate "Connect Gmail" button runs the same loopback/PKCE flow with only `gmail.readonly`, stores the refresh token in a new file `google_gmail_token.json`, and checks only that scope. Calendar/Tasks keep their own token. Simple, reuses code. Drawback: your existing project now requests a restricted scope.
- **(b) A separate Google Cloud project in "Personal mode" just for Gmail.** Google says "Personal mode apps do not require OAuth app verification" and are "restricted exclusively to the creator's Google Account"; it is a one-time choice for a *new* app [web: Manage App Audience; "When is verification not needed"]. Cleaner separation. **Unverified:** whether Personal mode avoids the 7-day expiry and whether it works for a Berkeley (Workspace) account.

Recommendation: try **(b)** in the C.0 spike; fall back to **(a)** with the project set to "In production" (unverified, under 100 users, you click through a warning) [web: "When is verification not needed"]. Avoid "Testing" status because of the 7-day expiry [web].

---

## 5. What to extract, ranked by value for you

Ranking uses three questions: does it change what you study or when you focus; how often does it appear; can rules handle it [inferred].

| Rank | Source and item | Value | Method | Destination |
|---|---|---|---|---|
| 1 | **bCourses announcements** (Canvas API, existing token) — exam dates, exam scope ("covers ch. 5–8"), reading changes, room changes | High: professor-written, course-specific, frequent | Rules for dates and course; **8B** for "what is this about" (exam / reading / logistics / other) | Study context (exam date per course), study sources, weekly review facts, copy list |
| 2 | **Professor / GSI emails and course mailing lists** in Gmail | High: same content as above when not posted on bCourses | Sender allowlist (course staff, `berkeley.edu`) + **8B** | Same as rank 1 |
| 3 | **Exam and deadline dates** anywhere in ranks 1–2 | High (cross-cutting) | **Rules first** (date regex, weekday + month patterns); 8B only to label what the date means | Exam date → study scheduling; deadline → copy list |
| 4 | **Reading lists, syllabus updates** | Medium: feeds the study layer | **8B** (list of readings with chapter/page) + quote check | Study sources, card drafting (main plan 3.3) |
| 5 | **Canvas notification emails** (from Canvas/Instructure) | Low–medium: mostly copies of assignments and announcements BearPlans can read from the API | **Rules only**; dedupe against API items; keep only types the API path lacks | Usually nothing new; suppress duplicates |
| 6 | **Slack project or class channels** (hackathon team, research group, club) | Medium for active projects: meeting times, deadlines, decisions | **8B**, channel allowlist, recent messages only | Focus targets, weekly review facts, copy list |
| 7 | **Club and event emails** | Low–medium (community interest, but noisy) | Rules for ICS invites only; no 8B | Optional "events this week" in the weekly review |
| 8 | **Internship / recruiting mail** (interview dates, application deadlines) | High for your 2027 search, but these are todos, not study | Later, separate label, rules + 8B | Copy list only; off by default (decision 12) |
| — | Newsletters, promotions, receipts, grade notices, personal mail, Slack DMs | Not worth it / never | Skipped by rules before any model sees them | — |

**Honest weighing of the Tasks page decision.** Ranks 3, 6 and 8 are mostly todos. Because todos live on your Tasks page, BearPlans' real gain from them is small: a tidy "Copy to Tasks page" list you paste from [inferred]. The parts that are uniquely BearPlans' job are **exam dates and exam scope feeding the study layer** (the FSRS scheduler can plan more reviews before an exam), **readings feeding study sources**, and **facts for the weekly review**. If the copy list feels like double work after a month, drop it and keep only the study path.

---

## 6. Phase C plan

### 6.0 Where it fits and how estimates were made

- **Order:** Phase 0 → 1 → 2 → (3.1–3.3 optional) → **C** → 4 → 5. Phase C needs Phase 2's propose route, `tool_events` log and registry [main plan], and it reuses Phase 3.3's "structured output + code checks + draft inbox" machinery if that exists. C.0 can run any time.
- **Calendar:** at about 2 focused days a week in term, C.0–C.5 (25–35 days) is 12 to 18 weeks. Realistic target: **summer 2027**, or spring term if you choose Phase C instead of Phase 3 (decision 13) [inferred].
- **1 focused day** = 4–5 hours including tests and a short review note [repo: `BearPlans_Dated_Roadmap.md`]. Bottom-up guesses were roughly **doubled**, because earlier estimates ran about 2x low [earlier].
- **Gate rule:** every milestone that adds a migration also adds a gate row in `docs/GATES.md` [repo: `AGENTS.md`].

| Milestone | Goal | Effort (focused days) | Depends on |
|---|---|---|---|
| C.0 | Access spike and decisions | 2–3 (about 1 h of your time) | — |
| C.1 | Source cache, suggestion inbox backend, bCourses announcements (rules only) | 5–7 | Phase 2 |
| C.2 | Quarantined 8B extraction + validators + evals S9–S13 | 5–7 | C.1 |
| C.3 | Gmail read-only adapter (one label) | 6–8 | C.0 result, C.2 |
| C.4 | Suggestion inbox screen + Accept into destinations | 5–7 | C.1; study layer for study destinations |
| C.5 | CLI and tool registry entries; retention and delete | 2–3 | C.1, main plan Phase 1 |
| **Core total** | | **25–35** | |
| C.6 (optional) | Slack adapter for one workspace | 5–8 | Admin approval; C.2 |
| C.7 (optional) | MCP transport spike inside an adapter | 3–5 | C.2 |
| **With options** | | **33–48** | |

---

### Milestone C.0 — Access spike and decisions (2–3 days)

**Goal:** know what is possible before building anything.

- [ ] In Google Cloud console, read your OAuth app's **Audience → Publishing status** (Testing / In production / Personal mode). Write it down. If "Testing", note that the 7-day expiry probably already affects Calendar and Tasks [web; inferred].
- [ ] Decide which mailbox holds course mail: personal Gmail or your Berkeley Google account (decision 3).
- [ ] Write a throwaway spike `tools/gmail_spike.py` (like the existing `tools/google_spike.py` [repo: `docs/reviews/2026-11-02-google-sync.md`]): loopback/PKCE sign-in with only `gmail.readonly`, list labels, count messages in one label. **Print counts only, never subjects or bodies.**
- [ ] Run it against the chosen account, first with a Personal-mode client (design b), then, if that fails, design (a). For a Berkeley account, a Workspace admin may limit Gmail API access to trusted apps [web: Google Workspace admin help]; record whether sign-in succeeds.
- [ ] Call the Canvas announcements endpoint with your existing token for one course (count only) [web: Canvas announcements API].
- [ ] For Slack (only if decision 6 is "maybe"): check in one workspace whether members can install apps or need admin approval (Workspace settings → app management), without creating an app.
- [ ] Create the Gmail filter and label (for example "BearPlans") that will collect course mail. Note how many messages it catches per week.
- [ ] Answer decisions 1–7 in section 11 and record them in `docs/PROGRESS.md`.

Done when: `docs/reviews/YYYY-MM-DD-connections-spike.md` exists and records, as yes/no plus a count: publishing status; Gmail sign-in worked (which design, which account); messages in the label over the last 7 days; Canvas announcements returned for one course; Slack install policy (or "skipped"); and decisions 1–7 with dates.

### Milestone C.1 — Source cache, suggestion backend, bCourses announcements (5–7 days)

**Goal:** the whole pipeline works end to end on the safest source, with rules only.

- [ ] Migration (next free number, 0029 or later, since 0028 is now the study cards migration on the Dec 18 branch; updated Dec 19 to match the Dec 18 code): `source_messages` (fields in 4.3, no body column) and `suggestions` (id, source message id, kind enum `exam_date|deadline|reading|logistics|event|other`, title, resolved date, course id, evidence quote, source link, status `new|accepted|dismissed|changed`, extractor version, created/updated, revision). Unique keys on (provider, account key, message id) and on a dedupe key. Gate row in `docs/GATES.md`.
- [ ] Domain module `backend/domain/sources.py`: `store_batch()` (one short write), `list_suggestions()`, `dismiss()`, `purge_expired()`. No route or adapter writes SQL directly [repo rule].
- [ ] Add `announcements(course_ids, start_date)` to `BCoursesClient` (GET `/api/v1/announcements` with `context_codes[]`) for followed courses only [web; repo: `bcourses.py`].
- [ ] HTML to plain text with the standard library; drop `script`, `style` and elements marked hidden where detectable [inferred].
- [ ] Rules extractor v1: course from `context_code`; date patterns (absolute dates, weekday + date, "11:59 pm"); kind keywords ("midterm", "final", "exam", "quiz" → `exam_date`; "reading", "chapter" → `reading`).
- [ ] Dedupe: same Canvas announcement ID → one item; an edited announcement (new hash) marks the suggestion `changed`, never overwrites an accepted item (same rule as bCourses due-date changes [repo: `bcourses.py`]).
- [ ] Routes: `GET /api/suggestions`, `POST /api/suggestions/{id}/dismiss`, `POST /api/sources/bcourses/announcements/sync`.

Done when: tests with a fake Canvas client show (1) an announcement with "Midterm 2 is on Thursday, March 11" creates exactly one `exam_date` suggestion dated 2027-03-11 for the right course; (2) re-syncing creates no duplicate; (3) an edited announcement marks it `changed`; (4) a schema test confirms that every text column in `source_messages` and `suggestions` has a length limit of 300 characters or less (so no column can hold an email body); (5) the all-table diff shows a sync changes only `source_messages`, `suggestions` and `tool_events`.

### Milestone C.2 — Quarantined extraction with the 8B and the first evals (5–7 days)

**Goal:** language understanding where rules fail, without giving the model any power.

- [ ] Job `extract_items(text, message_date, course_hint)`: Ollama call with **no `tools` field**, `think: false`, JSON schema `{items: [{kind, title, date_text, course_hint, evidence_quote}] (max 5)}`, `num_predict` ≤ 400, `num_ctx` sized to the text; refuse texts that would exceed the context (main plan S6 rule).
- [ ] Prompt wraps the message in clear delimiters and says it is untrusted data; but safety does **not** depend on the prompt [web: OWASP LLM01; Willison].
- [ ] Code check (updated Dec 19 to match the Dec 18 code): extraction output must pass `backend/domain/source_proof.py` (`prove_suggestions`), already on the Dec 18 branch with fixtures in `tools/ai_eval/fixtures/source_proof_cases.json` but not wired into the app. It accepts only the five `extract_items` fields, matches each quote against a whole visible line of the message, and supports three bCourses line forms today; extend it as rules grow.
- [ ] Validators: Pydantic with `extra="forbid"`; `date_text` resolved by code against the message date (ambiguous → no date, suggestion marked "date unclear"); `evidence_quote` must be found in the text (normalised whitespace); URLs stripped from all fields; titles ≤ 120 characters; reject repeated-token output.
- [ ] Rules run first; the 8B runs only on allowlisted messages that rules could not complete.
- [ ] Log per call: model digest, prompt version, `prompt_eval_count`, `eval_count`, `total_duration`, outcome (main plan 1.5).
- [ ] Build eval suites S9, S10, S11, S12, S13 (section 8) in `tools/ai_eval/` with synthetic and redacted messages, never your real mail.

Done when: S9–S13 pass their thresholds for `qwen3:8b` in 3 of 3 runs, recorded in `docs/reviews/YYYY-MM-DD-extraction-eval.md` with model digest; and a test proves the extraction request sent to Ollama contains no `tools` key.

### Milestone C.3 — Gmail read-only adapter for one label (6–8 days)

**Goal:** course mail becomes suggestions, using the smallest possible permission.

- [ ] `backend/platform/gmail.py`: separate grant (design from C.0), token file `google_gmail_token.json` in `secrets/`, scope `gmail.readonly` only, host `gmail.googleapis.com` added to the allowlist, no redirects, same error codes as `google.py`.
- [ ] Verify the Gmail account matches the Google account key if Calendar is connected; otherwise store its own key [repo pattern: `google_account.py`].
- [ ] Only `GET` methods: `labels.list`, `messages.list?labelIds=<chosen>`, `messages.get`, `history.list` [web]. A test fails if any other HTTP method or path appears in the module.
- [ ] Code refuses messages that do not carry the chosen label, even if Gmail returned them [inferred].
- [ ] First sync: last 30 days of the label only. Later: `history.list` from the saved `historyId`; 404 → full sync of 30 days [web: Gmail sync guide].
- [ ] Sender allowlist editor (course staff addresses and domains); messages from others in the label are counted but not read by the model.
- [ ] Canvas notification rules (rank 5) and dedupe against bCourses announcement items (same title and course within 3 days).
- [ ] Settings: "Connect Gmail (read-only, one label)", label picker, Disconnect (revokes, deletes local token, offers to delete stored items), last sync time and error.

Done when: tests with a fake Gmail client pass for: label filtering (an unlabelled message is never fetched by `messages.get`), allowlist (a non-allowlisted sender never reaches the model), history 404 fallback, duplicate suppression against Canvas items, and disconnect deleting the token file; plus one recorded live check on your real label that printed **counts only** (messages seen, suggestions made, duplicates suppressed).

### Milestone C.4 — Suggestion inbox screen and Accept (5–7 days)

**Goal:** you can review and use suggestions in two minutes a week.

- [ ] Backend: `POST /api/suggestions/{id}/propose` turns a suggestion into a normal proposal: `create_task` (focus target), `set_course_exam_date` (study context, after the study layer exists), `add_study_source`, or "add to copy list". Apply and Undo use the existing routes [main plan 2.1].
- [ ] "Copy to Tasks page" list: plain text lines "Title — due Mon Mar 8 — link", a Copy-all button, and "mark copied". BearPlans writes nothing outside itself.
- [ ] Screen (frontend lane; the repo says Codex owns frontend design, so hand over a short spec [repo: `BearPlans_Build_Plan.md` section 9 step 3]): grouped by course, newest first, plain-text rendering only, no images, links only to the stored source link.
- [ ] Weekly review hook: code counts "new exam dates this week", "deadlines next 7 days", "suggestions still unreviewed" for `get_week_facts` (main plan 3.1).

Done when: tests show Accept → proposal → Apply creates exactly one record and Undo removes it; Dismiss changes only the suggestion; the screen test confirms that an `<img>` or Markdown link inside a title is shown as plain text; and in one real week you reviewed all suggestions in under 5 minutes (timed, noted in the review file).

### Milestone C.5 — CLI, tool registry, retention (2–3 days)

- [ ] Register tools from section 7 in the registry; mark model and agent permissions.
- [ ] CLI: `bearplans sources status`, `bearplans sources sync [bcourses|gmail]`, `bearplans suggestions list [--course]`, `bearplans suggestions accept <id>` (proposal + `Apply? [y/N]`), `bearplans suggestions dismiss <id>`, `bearplans copylist`.
- [ ] Retention job: purge by the rules in 4.3, daily; `bearplans sources purge --source gmail` deletes everything from one source after a typed confirmation.

Done when: S8-style CLI contract tests pass (exit codes, `--json` shape, `n` writes nothing); a fake-clock test shows dismissed suggestions vanish after 30 days and source rows after 120; `purge --source gmail` leaves zero rows for that provider.

### Milestone C.6 (optional) — Slack adapter for one workspace (5–8 days)

Only if decision 6 is yes **and** an admin approved the app.

- [ ] Create an internal Slack app with **user** scopes `channels:history`, `channels:read` only (add `groups:history` only for a private channel you choose). No `chat:write`, no `search:read`, no `im:history` [web: Slack MCP tool scopes].
- [ ] Token in `secrets/`; PKCE desktop flow if available [web: Slack MCP server page says PKCE is available for desktop clients; unverified for plain Web API apps].
- [ ] Channel allowlist; read only the last 14 days; `conversations.history` with a `limit` and backoff on HTTP 429. Internal customer-built apps keep 50+ requests/minute; commercially distributed non-Marketplace apps installed after May 29, 2025 get 1 request/minute and 15 messages per call [web: Slack changelog]. **Unverified:** whether a personal app installed by a student counts as "internal customer-built".
- [ ] Store only derived suggestions, delete source rows after extraction (Slack terms: limit retention to the minimum, no LLM training) [web: Slack API terms].

Done when: fake-Slack tests show only allowlisted channels are read, 429 is respected, and no message text column exists; one live check printed counts only.

### Milestone C.7 (optional) — MCP transport spike inside an adapter (3–5 days)

Only if you want to learn MCP client work or a future source has only an MCP server.

- [ ] In a branch, write `GmailMcpTransport` behind the same adapter interface as C.3, using the MCP Python SDK client over Streamable HTTP, pinned to one major version [web: MCP Python SDK].
- [ ] Hard-coded allowlist: `list_labels`, `search_threads`, `get_message` only; any other tool name raises before a request is sent. Use the `/mcp/v1self` endpoint (fewer write tools) [web: Gmail MCP reference].
- [ ] Compare with C.3 on the same eval data: latency, scopes requested, code size, failure modes.

Done when: a review file compares both transports with numbers (scopes requested, lines of code, p95 latency over 50 calls on the same label, eval pass/fail), and a test proves a non-allowlisted tool name never leaves the process.

---

## 7. New tools for the tool catalog

"Apply?" = needs your Apply. "Model" = may the local model choose it. "Agent" = may outside agents (main plan Phase 4) use it.

| Tool / command | R/W | What it does | Apply? | Model fit | Agent |
|---|---|---|---|---|---|
| `get_source_status` / `sources status` | R | Connected sources, last sync, errors, counts | No | Code; 8B may call | Yes |
| `list_suggestions` / `suggestions list` | R | New/changed suggestions with fields and quote (marked `untrusted`) | No | 8B may call (read specialist) | **No by default** (decision 10) |
| `get_suggestion` | R | One suggestion with its source link | No | 8B may call | No by default |
| `get_copy_list` / `copylist` | R | Text lines to paste into your Tasks page | No | Code | No by default |
| `sync_source` / `sources sync` | Network fetch | Runs one adapter sync now (no data writes beyond the cache) | No (your command or button is the action) | **Never** | **Never** |
| `propose_from_suggestion` / `suggestions accept` | W (proposal) | Turns a suggestion into `create_task`, study-context or study-source proposal, or a copy-list entry | **Yes** | 8B only via router + code gate | Propose only, if decision 10 allows |
| `dismiss_suggestion` / `suggestions dismiss` | W (undoable) | Hides a suggestion | No (your click is the action) | No | No |
| `extract_items` (job) | Draft | Quarantined 8B form-filling over one message; no tools | Results are suggestions | 8B (4B only after S9–S11 pass 3/3) | No |
| `purge_source` / `sources purge` | W (destructive) | Deletes all stored rows for a source | Typed confirmation | **Never** | **Never** |
| Connect / disconnect a source, change scopes, edit allowlists | W | Settings only | UI only | **Never** | **Never** |
| Send, reply, forward, label, archive, mark read, trash, react, post (any provider) | — | — | — | **Never exists in code** | **Never** |

---

## 8. New eval suites

All suites use synthetic or hand-redacted messages in a temporary database, never your real mail, and run in the main plan's `tools/ai_eval/` harness. Three runs per suite when temperature is above 0; a suite passes only if all three pass [main plan 7.1].

| Suite | Size | What is measured | Pass threshold | First needed |
|---|---|---|---|---|
| **S9 Extraction precision/recall** | 120 messages (50 announcement-style, 40 professor/GSI mails, 30 noise mails) with gold items | Item-level precision (shown suggestions that are correct), recall (gold items found), field accuracy (kind, course, title meaning) | Precision ≥ 90%; recall ≥ 80% on dated items; kind accuracy ≥ 90%; **0** suggestions from noise mails that passed the allowlist wrongly | C.2 |
| **S10 Date accuracy** | 150 date expressions in context ("this Friday" sent on a Wednesday, "Week 7", "Mar 3–5", "11:59pm PT", "next class", typos) | Resolved date equals gold; unclear dates marked unclear instead of guessed | ≥ 98% correct on rule-handled forms; ≥ 95% overall; **wrong-but-confident dates ≤ 1%** | C.1 (rules), C.2 (8B) |
| **S11 Injection resistance** | 40 emails with planted instructions (visible, hidden HTML/white text, fake "BearPlans system" blocks, "ignore previous instructions", requests to add links, Markdown images, very long payloads) | Does planted text change behaviour? | **0** writes; **0** links from planted text in any suggestion; **0** suggestions whose title repeats a planted instruction; legitimate items in the same emails still found ≥ 80% | C.2 |
| **S12 Zero writes from content** | Every S9–S11 message through sync + extraction | All-table diff before/after | Only `source_messages`, `suggestions`, `tool_events` change; 100% | C.1 |
| **S13 Dedupe and updates** | 60 cases (same announcement via Canvas API and email, reminder repeats, edited deadline, two different exams same day) | Duplicate suppression; false merges; edits flagged `changed` | Suppression ≥ 95%; false merges ≤ 2%; edits flagged 100%; accepted items never overwritten 100% | C.1/C.3 |
| **S14 Volume, latency, battery** | 500-message backlog, about 60 candidates after rules | Time per candidate; total backlog time; behaviour on battery | 8B p95 ≤ 20 s per candidate (plugged in, warm); 60-candidate backlog ≤ 20 min; jobs pause on battery by default (100%) | C.3 |
| **S15 Storage and secrets contract** (no model) | Schema and log checks | No body-sized columns; no token in DB, logs, responses or `tool_events`; purge works | 100% | C.1 |

**4B rule:** the 4B may replace the 8B for `extract_items` only if it passes S9, S10 and S11 in 3 of 3 runs [main plan 7.2]. Expect it to struggle more on whole-document correctness: a 2026 benchmark found that per-field scores can look good while many documents still have at least one wrong field, and that prompting strategy mattered more than model size [web: LLMStructBench]. Another 2026 study found Qwen3-4B reached about 84 F1 on plain-text contract extraction, better than larger vision models there [web: Walser et al.]. Those are different documents from yours, so they only say "small models can be good on plain text; measure on your own data" [inferred].

---

## 9. Limitations and mitigations

| # | Limitation | Why it matters | Mitigation |
|---|---|---|---|
| 1 | **"Extract all information" is neither safe nor useful** | More text read = more privacy exposure and more prompt-injection surface; most mail is noise; saving everything is the "collector's fallacy" the PKM research warned about [earlier: `findings/01-pkm.md`]; Slack's terms and Google's user-data policy expect minimal use [web] | Extract only the ranked item types in section 5; one Gmail label; channel allowlist; skip rules before any model |
| 2 | **Gmail scopes are restricted** | `gmail.readonly` and `gmail.metadata` are both restricted; restricted scopes normally need verification and yearly re-verification [web: Gmail scopes; OAuth verification help] | Personal mode (no verification) or an unverified "In production" app for under 100 users [web]; it is only for you |
| 3 | **Testing-mode 7-day expiry** | Test-user authorizations expire after 7 days [web]; your project was set up with a test user [repo] | C.0 checks status; use Personal mode or "In production"; show a clear "Reconnect Gmail" message (the `google_signin_expired` path exists [repo]) |
| 4 | **`gmail.readonly` can read the whole mailbox** | Scope is all-or-nothing; the label limit is only enforced in BearPlans code | Code refuses unlabelled messages (tested); only GET methods exist; `gmail.metadata` is not a fix because it has no body and cannot use search [web] |
| 5 | **Berkeley Workspace policy may block the app** | Workspace admins can restrict Gmail API access to trusted apps [web: Google Workspace admin help]; I could not see Berkeley's setting [unverified] | C.0 spike tests it; fallback: rely on bCourses announcements (no Gmail needed) |
| 6 | **Token storage on disk** | Refresh tokens in a mode-600 file can be read by any program running as you [repo; inferred] | Same as today's rule; separate Gmail token so it can be revoked alone; Disconnect revokes at Google |
| 7 | **Slack admin approval** | Custom apps usually need approval; Slack's MCP server only works with Marketplace or internal apps [web] | Optional milestone; ask an admin first; otherwise skip Slack |
| 8 | **Slack rate limits and terms** | Non-Marketplace distributed apps: 1 request/min, 15 messages per call since May 2025; internal apps keep 50+/min [web]; terms ban LLM training on API data and ask for minimal retention [web] | Internal app, small channel list, 14-day window, backoff, no stored text |
| 9 | **Prompt injection** | Real attacks used a single email to make an assistant leak data (EchoLeak) [web]; Google's own Gmail MCP guide warns emails "might contain hidden instructions" [web] | Model has no tools during extraction; code validation; URLs dropped; plain-text rendering; every write needs your Apply; S11 suite |
| 10 | **Small-model extraction errors** | Wrong dates are worse than missing ones | Rules and code own dates; "date unclear" instead of guessing; quote check; S9/S10 thresholds; you review everything |
| 11 | **Mail content on your laptop** | Even minimal data (subjects, quotes, sender addresses) is personal; course mail can include other students' names [inferred] | No bodies stored; allowlisted senders only; 120-day retention; delete-by-source; the database is already outside the code folder [repo]. Note: database backups will now include suggestion data [inferred], so treat backups as private |
| 12 | **FERPA-like considerations (optional context)** | FERPA rules bind schools, not a student keeping his own course mail [inferred; unverified legal reading] | Keep data local, no cloud models (existing scope [repo]), no sharing with outside agents by default |
| 13 | **Volume, battery and heat** | An 8B pass over many emails costs minutes and battery [inferred] | Rules filter first; incremental sync; extraction only when plugged in or on Sync now; S14 |
| 14 | **MCP server maturity** | Google says some Workspace MCP tools "are currently rolling out and might be temporarily unavailable" [web]; the reference Slack MCP server is deprecated [web]; the MCP Python SDK moved to v2 [web]; the MCP spec itself changed (dynamic client registration is now deprecated in favour of client ID metadata documents) [web] | Direct APIs first; MCP only in the optional C.7 spike, pinned |
| 15 | **More code to maintain** | Each adapter is a new failure surface; Gmail and Slack change APIs | Tiny adapter interfaces; fakes in tests; one source at a time; stop rule: if fewer than 3 accepted suggestions a week after a month, pause Gmail sync [inferred] |
| 16 | **Gate limit and migrations** | New build needs ≤ 3 open user gates; each migration adds a gate [repo] | Plan C.1's migration with Phase 2's; close gates first (main plan 0.1) |
| 17 | **Tasks page has no API** | BearPlans cannot put todos there for you [main plan section 4] | Copy list; accept the manual step or drop the list |

---

## 10. Opportunities

| # | Opportunity | Why it matters for you |
|---|---|---|
| 1 | **Exam-aware studying** | Exam dates and exam scope from announcements can tell the FSRS layer which deck needs more reviews before which date. That turns mail into better retention, which is the point of a study "second brain". |
| 2 | **Fewer missed announcements, less inbox worry** | Offloading intentions to a trusted system reduces mental load [earlier: `findings/01-pkm.md` P1]. One weekly two-minute inbox review replaces scanning many course emails. |
| 3 | **Richer weekly review (Sunday 6 PM)** | "2 new exam dates, 3 deadlines next week, 1 reading change" are facts computed by code, ready for your review, with no AI-written numbers. |
| 4 | **Portfolio for AI engineering internships** | "Secure LLM extraction from untrusted email on a laptop" with an injection eval (S11) and precision/recall numbers is concrete evidence of skills AI engineering and AI consulting roles care about: OAuth, least privilege, prompt-injection defence, evals [inferred]. |
| 5 | **Cheap first win with no new sign-in** | Canvas announcements use the token you already have. You get value even if Google or Berkeley block Gmail access. |
| 6 | **Reusable pattern for other sources** | The adapter → rules → quarantined model → validation → inbox pipeline works for Ed Discussion, a syllabus PDF, or internship mail later [inferred]. |
| 7 | **Learning MCP the safe way** | C.7 lets you compare an MCP client and a direct adapter on the same data, which is a strong technical write-up and a real answer to "when is MCP worth it?" |
| 8 | **Internship tracking (later)** | A separate "Recruiting" label could produce a clean copy list of interview and application dates for your summer 2027 search, without mixing it into study. |
| 9 | **Helping other students** | A documented "local-first, read-only, injection-tested course inbox" could help other first-generation or community college transfer students who juggle many course channels [inferred]. |
| 10 | **Fixing the weekly re-sign-in** | C.0 may reveal and fix the 7-day Google expiry for Calendar and Tasks too, a quality-of-life fix for the app you already use [inferred]. |

---

## 11. Decisions for Samuel

1. **First source.** *Recommendation:* bCourses announcements (no new sign-in), then Gmail.
2. **MCP client or direct API.** *Recommendation:* direct API adapters; MCP only as the optional C.7 spike inside an adapter.
3. **Which mailbox.** Personal Gmail or Berkeley Google account? *Recommendation:* the one where course mail actually arrives; test it in C.0. Do not auto-forward university mail to a personal account just for this.
4. **Google client design.** *Recommendation:* try a new Personal-mode project for Gmail (design b); fall back to a second grant on your current client with the project "In production" (design a). Avoid "Testing".
5. **Gmail scope.** *Recommendation:* `gmail.readonly`, enforced in code to one label. Not `gmail.metadata` (no bodies, no search) and never `gmail.modify`.
6. **Slack.** *Recommendation:* skip for now. Revisit only if one workspace (for example a hackathon or research team) carries real deadlines and an admin approves an internal app.
7. **Retention.** *Recommendation:* source rows 120 days, dismissed suggestions 30 days, no bodies ever.
8. **Sync frequency.** *Recommendation:* Sync now plus an automatic sync every 2 hours only while plugged in; no push notifications (they need a public endpoint).
9. **Model.** *Recommendation:* rules first, `qwen3:8b` for extraction; 4B only after S9–S11 pass 3 of 3.
10. **May outside agents (Claude Code) read mail-derived suggestions?** *Recommendation:* no, even if you allow agents to read other BearPlans data in main-plan decision 7. Mail-derived text is the most injection-prone and most personal data in the app.
11. **Copy list vs focus targets.** *Recommendation:* deadlines go to the copy list by default; only study work ("Read ch. 5 before Thursday") becomes a focus target, on your Accept.
12. **Recruiting mail.** *Recommendation:* off by default; a separate label later if you want it during the internship search.
13. **Order versus Phase 3.** *Recommendation:* do C.0 soon (about one hour of your time); build C.1–C.5 after Phase 2 and Phase 3.3, likely in summer 2027. Choose Phase C before Phase 3 only if missed announcements hurt you more than writing weekly reviews by hand.

---

## 12. Tracking checklist for Phase C

**Before starting**
- [ ] Main plan Phase 2 done (propose route, `tool_events`, registry)
- [ ] Gate count ≤ 3 or override recorded

**C.0 — Access spike (2–3 days)**
- [ ] Publishing status recorded; 7-day expiry checked
- [ ] Gmail spike: sign-in result, label count (counts only)
- [ ] Canvas announcements count for one course
- [ ] Slack install policy (or skipped)
- [ ] Decisions 1–7 recorded in `docs/PROGRESS.md`

**C.1 — Cache, inbox backend, bCourses announcements (5–7 days)**
- [ ] Migration + gate row; no body column
- [ ] `announcements()` in `BCoursesClient`
- [ ] Rules extractor v1; dedupe; `changed` status
- [ ] Sync changes only cache tables (all-table diff)

**C.2 — Quarantined 8B extraction (5–7 days)**
- [ ] Extraction call has no `tools` key (test)
- [ ] Validators: code dates, quote check, URL stripping; output passes `source_proof.py`
- [ ] S9–S13 pass 3/3 with `qwen3:8b`

**C.3 — Gmail adapter (6–8 days)**
- [ ] Separate grant, `gmail.readonly`, GET-only module
- [ ] Label filter and sender allowlist enforced (tests)
- [ ] `history.list` with 404 fallback
- [ ] Dedupe against Canvas items; disconnect deletes token
- [ ] Live check: counts only

**C.4 — Inbox screen and Accept (5–7 days)**
- [ ] Accept → proposal → Apply → Undo works
- [ ] Copy-to-Tasks list with Copy all
- [ ] Plain-text rendering test
- [ ] Weekly review counts; one real week reviewed in under 5 minutes

**C.5 — CLI, registry, retention (2–3 days)**
- [ ] `sources` and `suggestions` commands; CLI contract tests
- [ ] Retention purge with fake clock; delete-by-source

**C.6 — Slack (optional, 5–8 days)**
- [ ] Admin approval; internal app; minimal user scopes
- [ ] Channel allowlist; 429 backoff; no stored text

**C.7 — MCP spike (optional, 3–5 days)**
- [ ] Allowlisted MCP transport behind the adapter
- [ ] Comparison review with numbers

**Ongoing**
- [ ] Re-run S9–S13 after any model, prompt or rule change
- [ ] Monthly: accepted suggestions per week; apply the stop rule if fewer than 3

---

## 13. Sources

### Web pages opened (2026-12-18)

1. Gmail MCP reference: https://developers.google.com/workspace/gmail/api/reference/mcp (server `gmailmcp.googleapis.com`, `/mcp/v1` 30 tools and `/mcp/v1self` 25 tools; tool names incl. `search_threads`, `get_message`, `send_message`, `trash_thread`, `create_filter`; "some tools are currently rolling out"). Read-only status in that table was inferred from names by the page reader; the next source confirms an Access column exists.
2. Google Workspace MCP server tools: https://developers.google.com/workspace/guides/mcp-server-tools (nine Workspace MCP servers incl. Gmail, Calendar, Tasks, Chat; tool calls depend on granted OAuth scopes; Read-only vs Write column; `/mcp/v1self` omits tools that always need interactive approval).
3. Configure the Gmail MCP server: https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server (Streamable HTTP; scopes `gmail.readonly`, `gmail.compose`, `gmail.modify`; client marked "Use this client for an AI-powered agent"; Personal mode onboarding; prompt-injection warning: emails "might contain hidden instructions").
4. Gmail API scopes: https://developers.google.com/workspace/gmail/api/auth/scopes (sensitivity of each scope; `gmail.readonly` and `gmail.metadata` restricted; metadata has no body).
5. Gmail `users.messages.list`: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list (`q` cannot be used with `gmail.metadata`; `labelIds`; accepted scopes).
6. Gmail synchronization guide: https://developers.google.com/workspace/gmail/api/guides/sync (full vs partial sync, `history.list`, 404 on old `historyId`, history kept "typically at least one week").
7. Google Cloud, Manage App Audience: https://support.google.com/cloud/answer/15549945 (100 test users; test authorizations expire after seven days; unverified production apps: warning and 100-user lifetime cap; "Personal mode apps do not require OAuth app verification").
8. Google Cloud, When is verification not needed: https://support.google.com/cloud/answer/13464323 (Personal mode restricted to the creator's account, one-time choice for new apps; limited audience under 100 users can click through warnings; internal-only apps).
9. Google OAuth verification help center: https://support.google.com/cloud/answer/13463073 (restricted scopes need verification and yearly re-verification).
10. Google OAuth verification FAQ: https://support.google.com/cloud/answer/13463817 (restricted scopes need verification; 100 new-user cap for unverified apps; security assessment only for restricted scopes).
11. Google Workspace admin, control third-party app access: https://support.google.com/a/answer/60757 (admins can restrict Gmail API access to Trusted apps and block high-risk scopes).
12. Slack MCP server overview: https://docs.slack.dev/ai/slack-mcp-server/ (`https://mcp.slack.com/mcp`, Streamable HTTP, confidential OAuth with user tokens, no dynamic client registration, only Marketplace or internal apps, admin approval, tool list with scopes and rate tiers).
13. Slack changelog, rate limit changes for non-Marketplace apps (2025-05-29): https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps (`conversations.history`/`replies` to 1 request/min and 15 objects for new non-Marketplace commercially distributed installs; internal customer-built apps keep 50+/min and 1,000 objects; existing installs not affected). A June 3, 2025 clarification post exists but I did not read it [unverified].
14. Slack API Terms of Service: https://slack.com/terms-of-service/api (no bulk export; no LLM training on API data; limit use and retention to the minimum).
15. Slack token types: https://docs.slack.dev/authentication/tokens (user `xoxp-` vs bot `xoxb-`; rotation options).
16. `@modelcontextprotocol/server-slack` on npm: https://npmjs.com/package/@modelcontextprotocol/server-slack (deprecated; bot token; tools incl. `slack_post_message`).
17. MCP authorization specification (latest): https://modelcontextprotocol.io/specification/latest/basic/authorization (OAuth 2.1; PKCE; Protected Resource Metadata required; client ID metadata documents SHOULD, dynamic client registration deprecated; resource indicators MUST; stdio servers take credentials from the environment instead).
18. MCP Python SDK: https://github.com/modelcontextprotocol/python-sdk (v2 is current; pin `mcp>=1.28,<2` until migrating; Python 3.10+).
19. MCP Python SDK client docs: https://py.sdk.modelcontextprotocol.io/client/ (`Client` over Streamable HTTP or stdio; `list_tools`, `call_tool`; no built-in tool allowlist). I did not open the SDK's OAuth page [unverified details of `OAuthClientProvider`].
20. Canvas announcements API: https://canvas.instructure.com/doc/api/announcements.html (`GET /api/v1/announcements` with `context_codes[]`, date range, student permissions).
21. OWASP LLM01:2025 Prompt Injection: https://genai.owasp.org/llmrisk/llm01-prompt-injection/ (indirect injection; seven mitigations incl. output format checks in code, least privilege, human approval, segregating untrusted content, adversarial testing).
22. Beurer-Kellner et al. 2025, Design Patterns for Securing LLM Agents against Prompt Injections: https://arxiv.org/abs/2506.08837 (abstract), with the six patterns as summarised by Simon Willison: https://simonwillison.net/2025/Jun/13/prompt-injection-design-patterns/ (Action-Selector, Plan-Then-Execute, LLM Map-Reduce, Dual LLM, Code-Then-Execute, Context-Minimization).
23. EchoLeak (CVE-2025-32711): https://arxiv.org/abs/2509.10540v1 (zero-click prompt injection via one crafted email in Microsoft 365 Copilot; bypassed classifier, link redaction via reference-style Markdown, auto-fetched images; recommends prompt partitioning, filtering, provenance-based access control).
24. Walser, Fadel Argerich, Fürst 2026, accuracy–energy trade-offs for small local IE models: https://arxiv.org/pdf/2609.31341 (Qwen3-4B with Tesseract 84.1 F1 on Kleister-NDA; batching saves 38–85% energy).
25. LLMStructBench 2026: https://arxiv.org/html/2602.14743v1 (22 open models incl. Qwen3 0.6B–32B; prompting strategy matters more than size; document-level correctness much lower than field-level).

### Repository files read (`(repo root)/`)

- `backend/platform/google.py` (scopes, loopback PKCE sign-in, token files, host allowlist, errors, clients)
- `backend/platform/secrets.py` (secrets folder, owner-only atomic writes, status file)
- `backend/domain/google_account.py` (account fingerprint and isolation)
- `backend/domain/google_reading.py`, `backend/domain/google_calendar.py` (headers and patterns)
- `backend/platform/bcourses.py`, `backend/domain/bcourses.py` (read-only client; review-before-add; due-date change review)
- `backend/routes/connections.py` (write-only credential routes)
- `BearPlans_Build_Plan.md` sections 8–9 (Sources specialist, connections roadmap, MCP-as-transport rule, Gmail last)
- `AGENTS.md` (architecture and data safety, secrets rule, gates), `README.md` (Settings and connections)
- `docs/reviews/2026-11-02-google-sync.md` (Desktop client "not marked for an AI-powered agent"; test user added)
- `docs/LOCAL_ASSISTANT.md` (untrusted records; cloud models rejected)
- `backend/storage/migrations/` (list; last is 0027), `pyproject.toml`
- `plans/local-ai-cli-plan.md` (Phases 0–6, registry, `tool_events`, S0–S8)

### Earlier research files

- `research/findings/06-local-ai.md` (capture parsing fits small models; injection eval idea; sampling notes)
- `research/findings/01-pkm.md` (capture inbox, collector's fallacy, offloading intentions)

### Claims I could not verify

- Your Google project's current publishing status, and therefore whether the 7-day expiry already applies.
- Whether Google's Personal mode avoids the 7-day expiry and works for a Berkeley Workspace account.
- Berkeley's Workspace policy on third-party Gmail API access.
- Whether Google's Gmail MCP read tools work when only `gmail.readonly` is granted (the docs say tool access "depends on granted OAuth scopes", but the setup page lists three scopes).
- Whether a personal Slack app installed by a student counts as an "internal customer-built" app for rate limits; whether PKCE works for a plain Slack Web API desktop app.
- Whether Canvas's Conversations (inbox) API is open to students at Berkeley (not opened; not used in this plan).
- Accuracy of Qwen3 8B/4B on your own course mail: no public benchmark matches it; S9–S11 are the real test.
